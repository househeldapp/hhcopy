"""CRUD endpoints for AnonymousSession + signup-and-claim.

The CRUD endpoints (AnonymousSessionViewSet) back the pre-signup setup
screens — anonymous by design, AllowAny.

The signup-and-claim endpoint (SignupAndClaimView) is the bridge: it
takes a populated anonymous session + email/password + dual COPPA
consent, atomically creates a User + Household + Profiles + Chores +
Rewards + AllowanceConfig from session.data, marks the session
claimed, and returns JWT tokens. It deliberately does NOT create a
HouseholdSubscription — that lands via the Stripe webhook after the
$1 trial payment clears. Until the subscription exists, the new
household will 402 on any admin-gated endpoint via the existing
IsHouseholdEntitled gate; that's the trial-pending state.
"""

from __future__ import annotations

import json
import logging
from datetime import date, time, timedelta

from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.files.storage import default_storage
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from apps.allowance.models import AllowanceConfig
from apps.chores.models import ChecklistItem, Chore, ChoreAssignment
from apps.chores.photo_storage import validate_image_signature
from apps.chores.services import generate_instances_for_chore
from apps.rewards.image_storage import (
    build_reward_image_key,
    build_setup_image_key,
    is_session_setup_image_key,
)
from apps.rewards.models import Reward
from apps.users.models import Household, Profile, User
from apps.users.serializers import UserSerializer

from .models import AnonymousSession
from .serializers import AnonymousSessionSerializer, SignupAndClaimSerializer

logger = logging.getLogger(__name__)


class AnonymousSessionViewSet(viewsets.ModelViewSet):
    """POST create, GET retrieve, PATCH update (shallow merge), DELETE."""

    queryset = AnonymousSession.objects.all()
    serializer_class = AnonymousSessionSerializer
    permission_classes = [AllowAny]
    http_method_names = ["post", "get", "patch", "delete", "head", "options"]

    def get_object(self) -> AnonymousSession:
        session: AnonymousSession = super().get_object()
        # Expired or already-claimed sessions are functionally gone —
        # the client should clear its UUID and bounce back to /welcome.
        if session.is_expired or session.is_claimed:
            raise NotFound("Session no longer available.")
        return session

    def create(self, request, *args, **kwargs):
        # Ignore any client-supplied data on POST — fresh sessions
        # always start empty so the setup screens see a known baseline.
        # Subsequent PATCHes add the real state.
        session = AnonymousSession.objects.create()
        serializer = self.get_serializer(session)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        session = self.get_object()
        new_data = request.data.get("data")
        if not isinstance(new_data, dict):
            return Response(
                {"data": "Must be a JSON object."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Shallow merge: top-level keys from the request overwrite
        # existing keys; untouched keys persist. List-valued keys are
        # replaced wholesale by the request (which is what setup
        # screens want — e.g. removing a member means the screen
        # PATCHes the full new members list).
        merged = {**(session.data or {}), **new_data}
        # S1b #14: cap the stored payload — this is unauthenticated free-form
        # JSON, so an attacker mustn't be able to stash arbitrarily large blobs.
        serialized_size = len(json.dumps(merged, separators=(",", ":")).encode("utf-8"))
        if serialized_size > settings.ANON_SESSION_MAX_DATA_BYTES:
            return Response(
                {"data": "Payload too large."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        session.data = merged
        session.save(update_fields=["data", "updated_at"])
        serializer = self.get_serializer(session)
        return Response(serializer.data)


class SetupImageUploadView(APIView):
    """Anonymous reward-image upload during setup (QA-7 PR-C, Surface 2).

    POST multipart `image` + `anonymous_session_id` → stores under a
    temporary per-session S3 key `setup/{session_id}/...`, returns
    {key, url}. The setup editor persists the KEY in the reward draft's
    image_key; _claim() migrates it to a permanent rewards/{household_id}/
    key at signup (and deletes the temp object).

    Auth: AllowAny (no user exists yet) — gated on a live, unclaimed
    session and rate-limited per-IP (setup_image_upload scope) since the
    only credential is possession of the session UUID. Reuses the
    chore-photo size/type caps.
    """

    permission_classes = [AllowAny]
    parser_classes = [MultiPartParser, FormParser]
    # Opt into the scoped rate (30/hour/IP) via DEFAULT_THROTTLE_CLASSES,
    # matching the auth views. Not hardcoded as throttle_classes so test
    # settings (which empty DEFAULT_THROTTLE_CLASSES) disable it cleanly.
    throttle_scope = "setup_image_upload"

    def post(self, request: Request) -> Response:
        session_id = request.data.get("anonymous_session_id")
        if not session_id:
            raise ValidationError({"anonymous_session_id": "This field is required."})
        session = AnonymousSession.objects.filter(pk=session_id).first()
        if session is None or session.is_expired or session.is_claimed:
            # Same opaque response as the session viewset — a stale/invalid
            # UUID shouldn't be able to upload.
            raise ValidationError({"anonymous_session_id": "Session no longer available."})

        upload = request.FILES.get("image")
        if upload is None:
            raise ValidationError({"image": "No image file provided."})
        content_type = (getattr(upload, "content_type", "") or "").lower()
        if content_type not in settings.CHORE_PHOTO_ALLOWED_TYPES:
            raise ValidationError({"image": f"Unsupported file type '{content_type}'. Allowed: images only."})
        if upload.size > settings.CHORE_PHOTO_MAX_BYTES:
            max_mb = settings.CHORE_PHOTO_MAX_BYTES // (1024 * 1024)
            raise ValidationError({"image": f"File too large (max {max_mb} MB)."})
        # Vuln #3: don't trust the client Content-Type — sniff the real bytes.
        validate_image_signature(upload, field="image")

        key = build_setup_image_key(session.id)
        saved_key = default_storage.save(key, upload)
        return Response(
            {"key": saved_key, "url": default_storage.url(saved_key)},
            status=status.HTTP_201_CREATED,
        )


# Minimum setup state required to claim a session. Shape is enforced
# here (at the boundary between anonymous setup and authenticated
# household) rather than at PATCH time so the setup screens can write
# partial state freely.
REQUIRED_SESSION_KEYS = ("household_name", "master_pin", "members")


def _format_django_validation_error(exc: DjangoValidationError) -> dict[str, list[str] | str]:
    """Convert a django.core.exceptions.ValidationError into a DRF-shaped
    error dict so the client receives a 400 with a useful detail rather
    than a 500 traceback. Tries to extract a leading field name from the
    message ("date_of_birth value has an invalid date format") for the
    common case where a model field's to_python() raises.
    """
    messages = list(exc.messages) if hasattr(exc, "messages") else [str(exc)]
    # Common shape from DateField.to_python:
    #   "'20041806' value has an invalid date format. ..."
    # We can't reliably extract the field name from the message itself, but
    # the most common failure is the kid date_of_birth path, so default to
    # pointing the client at the members list.
    joined = " ".join(messages)
    if "date format" in joined.lower():
        return {"members": ["One or more dates of birth are malformed (expected YYYY-MM-DD)."]}
    return {"detail": messages}


class SignupAndClaimView(APIView):
    """POST /api/auth/signup-and-claim/ — turn a populated AnonymousSession
    into a User + Household + Profiles + Chores + Rewards + Allowance.

    Atomicity: every model creation runs inside one transaction. If any
    step fails (e.g. an invalid date_of_birth on a kid profile), the
    entire payload rolls back and the session stays unclaimed so the
    visitor can fix the offending field and retry.

    The endpoint does NOT create a HouseholdSubscription — that's the
    Stripe webhook's job after the $1 trial payment clears. Until then,
    the new household is "trial-pending" and IsHouseholdEntitled will
    return 402 on every admin mutation.
    """

    permission_classes = [AllowAny]
    # S1b #15: per-IP scoped throttle (opt-in via DEFAULT_THROTTLE_CLASSES so
    # test settings disable it cleanly) to bound mass account creation.
    throttle_scope = "signup_claim"

    def post(self, request: Request) -> Response:
        serializer = SignupAndClaimSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = serializer.validated_data

        session = get_object_or_404(AnonymousSession, pk=payload["anonymous_session_id"])
        if session.is_expired:
            raise ValidationError({"anonymous_session_id": "Session has expired. Start over."})
        if session.is_claimed:
            raise ValidationError({"anonymous_session_id": "Session was already claimed."})

        data = session.data or {}
        missing = [k for k in REQUIRED_SESSION_KEYS if k not in data]
        if missing:
            raise ValidationError({"anonymous_session_id": f"Setup incomplete — missing: {', '.join(missing)}."})

        members = data.get("members") or []
        if not any(m.get("role") == Profile.Role.ADMIN for m in members):
            raise ValidationError({"anonymous_session_id": "At least one admin profile is required."})

        # Defer to Django's password validators (length, common-password,
        # numeric-only, similarity to email). DRF's min_length=8 already
        # ran in the serializer; this catches the rest.
        try:
            validate_password(payload["password"])
        except DjangoValidationError as exc:
            raise ValidationError({"password": list(exc.messages)}) from exc

        # Defensive: model.save() can raise django ValidationError (e.g. a
        # malformed date_of_birth string slipping past the JSON-shape check),
        # which would otherwise bubble up as a 500. Catch it inside the
        # atomic boundary's wrapper here and re-raise as a DRF 400 with a
        # field-pointed detail so the client gets an actionable message.
        # ValueError covers int()/float() coercion failures on numeric
        # fields like reward_points or per_user_amounts.
        try:
            user, household, _profiles_by_name = self._claim(session, payload, data, members)
        except DjangoValidationError as exc:
            raise ValidationError(_format_django_validation_error(exc)) from exc
        except ValueError as exc:
            raise ValidationError({"members": f"Invalid setup data: {exc}"}) from exc
        tokens = self._tokens_for(user)

        return Response(
            {
                "user": UserSerializer(user).data,
                "tokens": tokens,
                # Intentionally no admin_token + no subscription state —
                # the client will get those when the Stripe webhook fires
                # and the customer.subscription.created event lands.
            },
            status=status.HTTP_201_CREATED,
        )

    @staticmethod
    def _tokens_for(user) -> dict[str, str]:
        refresh = RefreshToken.for_user(user)
        return {"refresh": str(refresh), "access": str(refresh.access_token)}

    @transaction.atomic
    def _claim(self, session, payload, data, members):
        user = User.objects.create_user(email=payload["email"], password=payload["password"])

        household = Household(owner=user, name=data["household_name"])
        household.set_master_pin(data["master_pin"])
        # COPPA: parent's $1 charge (about to happen via Stripe Checkout
        # after this endpoint returns) doubles as verifiable parental
        # consent. We optimistically stamp consent_at + method here; if
        # the charge fails the household is anyway locked out via
        # IsHouseholdEntitled until the subscription clears, so the
        # premature stamp can't be exploited.
        now = timezone.now()
        household.coppa_consent_at = now
        household.coppa_consent_method = Profile.VerificationMethod.STRIPE_CHARGE
        # Setup-first onboarding completes at claim time. No (onboarding)
        # screens to walk through after login — that flow is deleted in
        # the mobile commits.
        household.onboarding_completed_at = now
        household.save()

        profiles_by_name: dict[str, Profile] = {}
        for spec in members:
            spec = dict(spec)
            name = (spec.get("name") or "").strip()
            if not name:
                raise ValidationError({"members": "Every member needs a name."})
            role = spec.get("role") or Profile.Role.MEMBER
            profile = Profile(household=household, name=name, role=role)
            if spec.get("avatar_color"):
                profile.avatar_color = spec["avatar_color"][:9]
            if spec.get("date_of_birth"):
                profile.date_of_birth = spec["date_of_birth"]
            # Per QA Wave 3 Phase 3 Q5: kids inherit consent from the
            # parent's $1 charge — no per-kid ceremony.
            if role == Profile.Role.MEMBER:
                profile.coppa_consent_given = True
                profile.coppa_consent_date = now
                profile.coppa_verification_method = Profile.VerificationMethod.STRIPE_CHARGE
            pin = spec.get("pin")
            if pin:
                profile.set_pin(pin)
            profile.save()
            profiles_by_name[name] = profile

        for spec in data.get("chores") or []:
            spec = dict(spec)
            # QA-7: full in-app field parity. Parse start_date /
            # complete_by_time from their ISO strings to real date/time
            # objects up front — Chore.objects.create() stores a raw string
            # without coercing the in-memory attribute, which would break
            # the date arithmetic in generate_instances_for_chore below.
            # Malformed values fall back to sane defaults rather than 500.
            start_date_val: date | None
            try:
                raw_start = spec.get("start_date")
                start_date_val = date.fromisoformat(raw_start) if raw_start else None
            except (TypeError, ValueError):
                start_date_val = None
            try:
                complete_by_val = time.fromisoformat(spec.get("complete_by_time") or "23:59")
            except (TypeError, ValueError):
                complete_by_val = time(23, 59)

            # recurrence_interval / never_recur / monthly_rules are passed
            # through verbatim. monthly_rules keeps its stored {ordinal,
            # dayOfWeek} shape so the post-signup admin editor renders the
            # custom pattern identically.
            chore = Chore.objects.create(
                household=household,
                name=spec["name"],
                icon=spec.get("icon", "")[:8],
                description=spec.get("description", ""),
                effort_level=int(spec.get("effort_level", 1) or 1),
                reward_points=int(spec.get("reward_points", 0) or 0),
                requires_photo=bool(spec.get("requires_photo", False)),
                requires_approval=bool(spec.get("requires_approval", True)),
                schedule_type=spec.get("schedule_type") or Chore.ScheduleType.RECURRING,
                recurrence_pattern=spec.get("recurrence_pattern", ""),
                recurrence_days=spec.get("recurrence_days") or [],
                monthly_days=spec.get("monthly_days") or [],
                monthly_rules=spec.get("monthly_rules") or [],
                recurrence_interval=int(spec.get("recurrence_interval", 1) or 1),
                reminder_interval=spec.get("reminder_interval") or Chore.ReminderInterval.WEEKLY,
                start_date=start_date_val,
                never_recur=bool(spec.get("never_recur", False)),
                complete_by_time=complete_by_val,
                room=spec.get("room", "General"),
                category=spec.get("category", "General"),
            )

            # Checklist steps → ChecklistItem rows (description capped at the
            # model's 200-char limit; blank steps are dropped client-side but
            # guarded here too).
            for idx, item in enumerate(spec.get("checklist") or []):
                description = (item.get("description") or "").strip()
                if not description:
                    continue
                ChecklistItem.objects.create(
                    chore=chore,
                    description=description[:200],
                    order=int(item.get("order", idx) or 0),
                )

            # Assignees are stored by member NAME pre-signup (no Profile UUID
            # exists yet); resolve to the Profiles created above — same
            # pattern as allowance per_user_amounts below. rotation_order
            # encodes Same (all 0) vs Rotate (ascending).
            for idx, assignment in enumerate(spec.get("assignments") or []):
                member_name = (assignment.get("name") or "").strip()
                assignee_profile = profiles_by_name.get(member_name)
                if assignee_profile is None:
                    continue
                ChoreAssignment.objects.create(
                    chore=chore,
                    profile=assignee_profile,
                    rotation_order=int(assignment.get("rotation_order", idx) or 0),
                )

            # Generate the next 14 days of instances so assigned recurring
            # chores show up immediately post-signup (mirrors
            # ChoreViewSet.perform_create). No-op for on_request / unassigned
            # chores. Best-effort — never block the claim.
            if chore.assignments.exists():
                try:
                    generate_instances_for_chore(
                        chore=chore,
                        start_date=date.today(),
                        end_date=date.today() + timedelta(days=14),
                    )
                except Exception as exc:  # noqa: BLE001 — best-effort
                    logger.error("Setup-claim instance generation failed for %s: %s", chore.id, exc)

        rewards_by_name: dict[str, Reward] = {}
        for spec in data.get("rewards") or []:
            spec = dict(spec)
            price = int(spec.get("price", 0) or 0)
            # QA-7: per-user pricing is stored by member NAME pre-signup
            # (no Profile UUID yet); resolve to Profiles now, same pattern as
            # allowance per_user_amounts. No assigned members ⇒ an All-Users
            # reward priced via the __all__ key (unchanged behaviour).
            assigned_user_names = spec.get("assigned_users") or []
            name_keyed_pricing = spec.get("user_pricing") or {}
            assigned_ids: list[str] = []
            user_pricing: dict[str, int]
            if assigned_user_names:
                user_pricing = {}
                for member_name in assigned_user_names:
                    member_profile = profiles_by_name.get(member_name)
                    if member_profile is None:
                        continue
                    pid = str(member_profile.id)
                    assigned_ids.append(pid)
                    user_pricing[pid] = int(name_keyed_pricing.get(member_name, price) or 0)
            else:
                user_pricing = {"__all__": price}

            # QA-7 PR-C: migrate a setup-session image to a permanent
            # per-household key. The editor uploaded it to setup/{session}/…
            # via the anonymous endpoint; copy it to rewards/{household}/…,
            # store that key in image_url (held as a key, signed on read),
            # and delete the temp object. Best-effort — a failed/missing
            # image must never block the claim (reward just lands imageless).
            image_key = (spec.get("image_key") or "").strip()
            final_image_url = ""
            # Vuln #8: scope the migration to THIS session's own setup segment —
            # a foreign setup/{other}/ key must not be migrated (or stolen).
            # Vuln #9: the legacy http(s):// passthrough is removed, so an
            # arbitrary external URL can never be stored as a reward image — a
            # non-setup-session key simply yields an imageless reward.
            if is_session_setup_image_key(image_key, session.id):
                try:
                    new_key = build_reward_image_key(household.id)
                    with default_storage.open(image_key) as src:
                        default_storage.save(new_key, src)
                    final_image_url = new_key
                    try:
                        default_storage.delete(image_key)
                    except Exception as exc:  # noqa: BLE001 — temp cleanup is best-effort
                        logger.warning("Setup image temp-delete failed (%s): %s", image_key, exc)
                except Exception as exc:  # noqa: BLE001 — never block the claim
                    logger.warning("Setup reward image migration failed (%s): %s", image_key, exc)
                    final_image_url = ""

            reward = Reward.objects.create(
                household=household,
                name=spec["name"],
                icon=spec.get("icon", "")[:16],
                description=spec.get("description", ""),
                image_url=final_image_url,
                assigned_users=assigned_ids,
                user_pricing=user_pricing,
                requires_approval=bool(spec.get("requires_approval", True)),
                requires_scheduling=bool(spec.get("requires_scheduling", False)),
                limit_type=spec.get("limit_type") or Reward.LimitType.PER_USER,
                limit_period=spec.get("limit_period") or Reward.LimitPeriod.UNLIMITED,
                limit_count=int(spec.get("limit_count", 0) or 0),
            )
            rewards_by_name[reward.name] = reward

        allowance = data.get("allowance") or {}
        if allowance:
            per_user_amounts_in = allowance.get("per_user_amounts") or {}
            # The setup screen keys per_user_amounts by member name (the
            # only stable identifier pre-creation). Resolve to Profile
            # IDs now that profiles exist.
            per_user_amounts: dict[str, int] = {}
            for member_name, amount in per_user_amounts_in.items():
                member_profile = profiles_by_name.get(member_name)
                if member_profile is not None:
                    per_user_amounts[str(member_profile.id)] = int(amount or 0)
            AllowanceConfig.objects.update_or_create(
                household=household,
                defaults={
                    "period": allowance.get("period") or AllowanceConfig.Period.DISABLED,
                    "auto_payout": bool(allowance.get("auto_payout", False)),
                    "per_user_amounts": per_user_amounts,
                    "day_of_week": int(allowance.get("day_of_week", 0) or 0),
                    "monthly_days": allowance.get("monthly_days") or [],
                    # QA-8: carry custom-period rules ({ordinal, dayOfWeek})
                    # verbatim. Column already exists → no migration.
                    "custom_rules": allowance.get("custom_rules") or [],
                },
            )

        session.mark_claimed(user)
        return user, household, profiles_by_name
