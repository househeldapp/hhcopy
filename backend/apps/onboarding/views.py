"""CRUD endpoints for AnonymousSession + the signup / commit-setup pair.

The CRUD endpoints (AnonymousSessionViewSet) back the pre-signup setup
screens — anonymous by design, AllowAny.

The live signup flow is two-step and consent-ordered:

  1. SignupLiteView — creates User + Household ONLY. No child data, no
     consent stamp; the dual-consent checkboxes are audited as the
     parent's *attestation*.
  2. the $1 Stripe charge, whose invoice.paid webhook stamps
     ``coppa_consent_at`` (the *verification*).
  3. CommitSetupView — writes the child data, refusing with 409
     ``consent_pending`` until that stamp exists.

Neither step creates a HouseholdSubscription — that lands via the Stripe
webhook after the $1 trial payment clears. Until the subscription exists
the new household will 402 on any admin-gated endpoint via the existing
IsHouseholdEntitled gate; that's the trial-pending state.

R3 #2b: the legacy ``SignupAndClaimView`` (POST /api/auth/signup-and-claim/)
was removed. It created the whole household — child profiles included — in one
AllowAny transaction and stamped ``coppa_consent_at`` optimistically, *before*
the $1 charge. It had already been dead in the app since R2 flipped onboarding
to the two-step flow above; deleting it makes "child data cannot exist before
verified parental consent" hold at the API level, not just by client convention.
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
from apps.users.models import Household, User
from apps.users.serializers import UserSerializer

from .models import AnonymousSession
from .serializers import (
    AnonymousSessionSerializer,
    CommitSetupSerializer,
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
