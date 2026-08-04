"""The signup / commit-setup pair.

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

R3 §6: ``AnonymousSessionViewSet`` (CRUD over /api/anonymous-session/) and
``SetupImageUploadView`` (POST /api/anonymous-session/upload-image/) were
removed for the same reason. Both were AllowAny WRITE surfaces — the first
minted rows and merged attacker-supplied free-form JSON into them, the second
wrote objects into the prod S3 bucket on possession of a UUID the caller could
mint itself. R2 moved the whole setup payload client-side (COPPA
data-minimisation), leaving them with no caller in the app and no prod traffic
since 2026-07-01, while /api/docs/ advertised them unauthenticated. The model
and table are retained (inert without a route); the dead serializer, storage
helpers and ``commit_setup(session=…)`` plumbing are a post-launch cleanup.
"""

from __future__ import annotations

import logging

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from apps.compliance.models import ConsentAuditEntry
from apps.compliance.services import log_audit
from apps.compliance.views import _ip, _ua
from apps.users.admin_token import issue_admin_token
from apps.users.models import Household, User
from apps.users.serializers import UserSerializer

from .serializers import (
    CommitSetupSerializer,
    SignupLiteSerializer,
)
from .services import commit_setup

logger = logging.getLogger(__name__)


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
