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
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from apps.chores.photo_storage import validate_image_signature
from apps.compliance.models import ConsentAuditEntry
from apps.compliance.services import log_audit
from apps.compliance.views import _ip, _ua
from apps.rewards.image_storage import (
    build_setup_image_key,
)
from apps.users.admin_token import issue_admin_token
from apps.users.models import Household, Profile, User
from apps.users.serializers import UserSerializer

from .models import AnonymousSession
from .serializers import (
    AnonymousSessionSerializer,
    CommitSetupSerializer,
    SignupAndClaimSerializer,
    SignupLiteSerializer,
)
from .services import commit_setup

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

        # R1: profiles/chores/rewards/allowance creation is delegated to the
        # shared commit_setup service (also used by the new commit-setup
        # endpoint). Legacy behaviour unchanged: the household consent is
        # pre-stamped above, so member profiles inherit it exactly as before
        # (ref stays empty on this path). session is passed so setup-session
        # reward images still migrate.
        profiles_by_name = commit_setup(household=household, data=data, session=session, now=now)

        session.mark_claimed(user)
        return user, household, profiles_by_name


class SignupLiteView(APIView):
    """R1: POST /api/auth/signup-lite/ — create User + Household ONLY.

    No child data, no consent stamp. The dual-consent checkboxes are the
    parent's attestation, audited here as CONSENT_GRANTED (precursor) +
    THIRD_PARTY_DISCLOSURE_CONSENT; the real verification + stamp lands on the
    $1 invoice.paid webhook, and commit-setup writes the child data afterwards.
    Mirrors RegisterView (AllowAny, throttled). The new flow's account step.
    """

    permission_classes = [AllowAny]
    throttle_scope = "signup_claim"

    @transaction.atomic
    def post(self, request: Request) -> Response:
        serializer = SignupLiteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = serializer.validated_data
        try:
            validate_password(payload["password"])
        except DjangoValidationError as exc:
            raise ValidationError({"password": list(exc.messages)}) from exc

        user = User.objects.create_user(email=payload["email"], password=payload["password"])
        household = Household(owner=user, name=payload["household_name"])
        household.set_master_pin(payload["master_pin"])
        household.save()

        # Attestation audit (pre-payment). The verification (VPC_VERIFIED) is
        # written by the $1 webhook; disclosure is applied to child rows at
        # commit. No child PII is in this payload (VULN #6).
        log_audit(
            action=ConsentAuditEntry.Action.CONSENT_GRANTED,
            actor=user,
            scope={"stage": "signup_lite_attestation", "verified": False},
            ip=_ip(request),
            user_agent=_ua(request),
        )
        log_audit(
            action=ConsentAuditEntry.Action.THIRD_PARTY_DISCLOSURE_CONSENT,
            actor=user,
            scope={"stage": "signup_lite_attestation"},
            ip=_ip(request),
            user_agent=_ua(request),
        )

        refresh = RefreshToken.for_user(user)
        return Response(
            {
                "user": UserSerializer(user).data,
                "tokens": {"refresh": str(refresh), "access": str(refresh.access_token)},
            },
            status=status.HTTP_201_CREATED,
        )


class CommitSetupView(APIView):
    """R1: POST /api/onboarding/commit-setup/ — commit the full setup post-consent.

    Consent-before-commit: refuses (409 consent_pending) until the household's
    consent is verified (coppa_consent_at set by the $1 webhook). This is the
    write-side consent gate (COPPA #2) and naturally handles the webhook race —
    the client's existing pollUntilEntitled loop retries the 409 until consent
    lands; we never 500 or block a worker spinning on the DB. Idempotent: a
    second commit (crash-recovery replay) is refused (409 already_committed) once
    any Profile exists. Child rows therefore cannot exist pre-consent by
    construction.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        household = get_object_or_404(Household, owner=request.user)
        # Consent gate (write-side). coppa_consent_at is set only by the $1
        # invoice.paid webhook — until it lands this is a retriable race, not an
        # error.
        if household.coppa_consent_at is None:
            return Response(
                {"detail": "Consent not yet verified — retry once payment confirms.", "code": "consent_pending"},
                status=status.HTTP_409_CONFLICT,
            )
        # Idempotency / crash-recovery: never double-create. The replay is
        # treated as success by the client, so it carries the same admin
        # token as the 201 — otherwise a crash between commit and token
        # storage would leave the account in the forced-PIN dead-end the
        # mint exists to prevent.
        if household.profiles.exists():
            admin_token, admin_expires = issue_admin_token(household)
            return Response(
                {
                    "detail": "Setup already committed.",
                    "code": "already_committed",
                    "admin_token": admin_token,
                    "admin_token_expires_at": admin_expires.isoformat(),
                },
                status=status.HTTP_409_CONFLICT,
            )

        serializer = CommitSetupSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        # Apply the disclosure attestation captured at signup-lite (audited there)
        # to the child rows created here.
        disclosure_consent = ConsentAuditEntry.objects.filter(
            actor=request.user,
            action=ConsentAuditEntry.Action.THIRD_PARTY_DISCLOSURE_CONSENT,
        ).exists()

        try:
            commit_setup(household=household, data=data, disclosure_consent=disclosure_consent)
        except DjangoValidationError as exc:
            raise ValidationError(_format_django_validation_error(exc)) from exc
        except ValueError as exc:
            raise ValidationError({"members": f"Invalid setup data: {exc}"}) from exc

        # Forced-PIN fix Part 1: mint the admin context token here so the
        # fresh account can complete mandatory personal-PIN creation (PATCH
        # /profiles/{id}/ is IsAdminProfile-gated) — the signup re-arch
        # dropped the mint RegisterView used to return. The proven credential
        # is the master PIN this same user set on THIS authenticated session
        # at signup-lite; everything is server-derived (owner's JWT scopes the
        # household, issue_admin_token binds owner_id + current atv), no
        # client claim is trusted. Same revocation semantics as every other
        # mint site: a master-PIN change/recovery bumps atv and revokes it.
        admin_token, admin_expires = issue_admin_token(household)
        return Response(
            {
                "committed": True,
                "profiles": household.profiles.count(),
                "admin_token": admin_token,
                "admin_token_expires_at": admin_expires.isoformat(),
            },
            status=status.HTTP_201_CREATED,
        )
