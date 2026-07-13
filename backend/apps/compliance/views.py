from __future__ import annotations

from django.conf import settings
from django.shortcuts import get_object_or_404
from rest_framework import status, viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.users.models import Profile
from apps.users.permissions import IsAdminProfile

from .models import ConsentAuditEntry
from .serializers import (
    ConsentAuditEntrySerializer,
    DataDeletionRequestSerializer,
    DataExportRequestSerializer,
    VPCCheckoutSerializer,
    VPCConfirmSerializer,
    VPCInitiateSerializer,
)
from .services import (
    VPCError,
    confirm_stripe_vpc,
    delete_account_data,
    delete_profile_data,
    export_profile_data,
    initiate_stripe_checkout_vpc,
    initiate_stripe_vpc,
    log_audit,
)


def _ip(request: Request) -> str | None:
    # Django doesn't strip proxy headers; for local dev this is fine.
    xff = request.META.get("HTTP_X_FORWARDED_FOR", "")
    if xff:
        return xff.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR")


def _ua(request: Request) -> str:
    return request.META.get("HTTP_USER_AGENT", "")[:500]


def _profile_in_household(request, profile_id) -> Profile:
    return get_object_or_404(Profile, pk=profile_id, household__owner=request.user)


# ---------------------------------------------------------------------------
# VPC endpoints
# ---------------------------------------------------------------------------


class VPCInitiateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = VPCInitiateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = _profile_in_household(request, serializer.validated_data["profile_id"])
        try:
            result = initiate_stripe_vpc(
                actor=request.user,
                subject_profile=profile,
                ip=_ip(request),
                user_agent=_ua(request),
            )
        except VPCError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {
                "payment_intent_id": result["payment_intent_id"],
                "client_secret": result["client_secret"],
                "publishable_key": settings.STRIPE_PUBLISHABLE_KEY,
                "amount_cents": settings.COPPA_VPC_CHARGE_CENTS,
                "currency": "usd",
            }
        )


class VPCCheckoutView(APIView):
    """Create a Stripe Checkout session for VPC (used by mobile web).

    On success_url, the browser is redirected back into the app; the
    `payment_intent.succeeded` webhook handles server-side confirmation.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = VPCCheckoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = _profile_in_household(request, serializer.validated_data["profile_id"])

        base = (settings.PAYMENT_WEBSITE_URL or "").rstrip("/")
        default_success = (
            f"{base}/profile-select?vpc=success" if base else "https://househeld.app/profile-select?vpc=success"
        )
        default_cancel = (
            f"{base}/profile-select?vpc=cancel" if base else "https://househeld.app/profile-select?vpc=cancel"
        )

        try:
            result = initiate_stripe_checkout_vpc(
                actor=request.user,
                subject_profile=profile,
                success_url=serializer.validated_data.get("success_url") or default_success,
                cancel_url=serializer.validated_data.get("cancel_url") or default_cancel,
                ip=_ip(request),
                user_agent=_ua(request),
            )
        except VPCError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(result)


class VPCConfirmView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = VPCConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = _profile_in_household(request, serializer.validated_data["profile_id"])
        try:
            updated = confirm_stripe_vpc(
                actor=request.user,
                subject_profile=profile,
                payment_intent_id=serializer.validated_data["payment_intent_id"],
                consent_third_party_disclosure=serializer.validated_data.get("consent_third_party_disclosure", False),
                ip=_ip(request),
                user_agent=_ua(request),
            )
        except VPCError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        from apps.users.serializers import ProfileSerializer

        return Response(ProfileSerializer(updated).data)


# NOTE (PAYMENTS_SWEEP #6): the duplicate Stripe webhook endpoint that lived
# here (/api/compliance/stripe-webhook/) was removed. Stripe issues a distinct
# signing secret per endpoint, so two endpoints sharing the single
# STRIPE_WEBHOOK_SECRET guaranteed one of them failed signature verification.
# VPC payment_intent.succeeded events are handled by the single subscriptions
# webhook (/api/subscriptions/webhook/) via _route_vpc_succeeded, which carries
# the same purpose check and coppa_verification_ref idempotency guard.


# ---------------------------------------------------------------------------
# Parent rights endpoints
# ---------------------------------------------------------------------------


class ProfileDataExportView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, profile_id) -> Response:
        profile = _profile_in_household(request, profile_id)
        try:
            req = export_profile_data(
                actor=request.user,
                subject_profile=profile,
                ip=_ip(request),
                user_agent=_ua(request),
            )
        except VPCError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(DataExportRequestSerializer(req).data)


class ProfileDeletionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, profile_id) -> Response:
        profile = _profile_in_household(request, profile_id)
        try:
            req = delete_profile_data(
                actor=request.user,
                subject_profile=profile,
                ip=_ip(request),
                user_agent=_ua(request),
            )
        except VPCError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(DataDeletionRequestSerializer(req).data)


class ConsentWithdrawalView(APIView):
    """Parent-initiated COPPA consent withdrawal — DELETE semantics.

    The consent email promises "withdrawing consent removes the child's
    profile", so withdrawal IS deletion: this view records the withdrawal
    (the CONSENT_WITHDRAWN audit action finally gets its writer) and then
    delegates to the already-verified ``delete_profile_data`` pipeline —
    ownership + last-admin guards, S3 photo sweep, hard cascade, deletion
    evidence. No second deletion implementation.

    Order inside one transaction: flip ``coppa_consent_given`` False (the
    compliance pre_save signal clears the consent date), write the
    CONSENT_WITHDRAWN audit, then delete. If the deletion service refuses
    (e.g. last-admin guard), the whole transaction rolls back — we never
    record a withdrawal whose promised deletion didn't happen.

    Re-adding the same child later re-grants consent via household
    inheritance (household.coppa_consent_at stays set) — locked product
    decision: the withdrawing and re-adding actor is the same verified
    parent, no fresh VPC required.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request: Request, profile_id) -> Response:
        from django.db import transaction

        profile = _profile_in_household(request, profile_id)
        try:
            with transaction.atomic():
                if profile.coppa_consent_given:
                    profile.coppa_consent_given = False
                    # pre_save signal clears coppa_consent_date; persist both.
                    profile.save(update_fields=["coppa_consent_given", "coppa_consent_date"])
                log_audit(
                    action=ConsentAuditEntry.Action.CONSENT_WITHDRAWN,
                    actor=request.user,
                    subject_profile=profile,
                    scope={
                        "profile_id": str(profile.id),
                        "withdrawal_semantics": "delete",
                    },
                    ip=_ip(request),
                    user_agent=_ua(request),
                )
                req = delete_profile_data(
                    actor=request.user,
                    subject_profile=profile,
                    ip=_ip(request),
                    user_agent=_ua(request),
                )
        except VPCError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(DataDeletionRequestSerializer(req).data)


class AccountDeletionView(APIView):
    """Parent-initiated full account/household deletion (COPPA sweep #2).

    Behind the master-PIN gate (IsAdminProfile = valid X-Admin-Token, issued
    post-master-PIN). Deletes the owner User and everything that cascades from
    it, after sweeping all household S3 objects, and leaves a durable
    FULL_ACCOUNT deletion record + audit trail (SET_NULL FKs survive the
    cascade). Satisfies Apple 5.1.1(v) in-app account deletion + CCPA/GDPR
    right-to-erasure at the account tier.
    """

    permission_classes = [IsAuthenticated, IsAdminProfile]

    def post(self, request: Request) -> Response:
        try:
            req = delete_account_data(
                actor=request.user,
                ip=_ip(request),
                user_agent=_ua(request),
            )
        except VPCError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(DataDeletionRequestSerializer(req).data)


class ThirdPartyDisclosureConsentView(APIView):
    """Toggle the separate third-party disclosure consent (2025 COPPA amendment)."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request, profile_id) -> Response:
        profile = _profile_in_household(request, profile_id)
        value = bool(request.data.get("consent", False))
        previous = profile.consent_third_party_disclosure
        profile.consent_third_party_disclosure = value
        profile.save(update_fields=["consent_third_party_disclosure"])
        log_audit(
            action=(
                ConsentAuditEntry.Action.THIRD_PARTY_DISCLOSURE_CONSENT
                if value
                else ConsentAuditEntry.Action.THIRD_PARTY_DISCLOSURE_REVOKED
            ),
            actor=request.user,
            subject_profile=profile,
            scope={"previous": previous, "new": value},
            ip=_ip(request),
            user_agent=_ua(request),
        )
        return Response({"consent_third_party_disclosure": value})


# ---------------------------------------------------------------------------
# Audit log viewset (read-only)
# ---------------------------------------------------------------------------


class ConsentAuditEntryViewSet(viewsets.ReadOnlyModelViewSet):
    """Parent can view the immutable audit log for their household's profiles."""

    serializer_class = ConsentAuditEntrySerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        if not self.request.user.is_authenticated:
            return ConsentAuditEntry.objects.none()
        qs = ConsentAuditEntry.objects.filter(
            subject_profile__household__owner=self.request.user
        ) | ConsentAuditEntry.objects.filter(actor=self.request.user)
        profile_id = self.request.query_params.get("profile")
        if profile_id:
            qs = qs.filter(subject_profile_id=profile_id)
        return qs.distinct()
