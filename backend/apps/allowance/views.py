from __future__ import annotations

from datetime import UTC, datetime

from django.db import transaction
from django.db.models import F
from django.db.models.functions import Greatest
from django.shortcuts import get_object_or_404
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.notifications.models import Notification
from apps.notifications.services import notify
from apps.subscriptions.permissions import IsHouseholdEntitled
from apps.users.models import Household, Profile
from apps.users.permissions import IsAdminProfile

from .models import AllowanceConfig, AllowancePayment, PointAdjustment, PointTransaction
from .serializers import (
    AllowanceConfigSerializer,
    AllowancePaymentSerializer,
    PointAdjustmentSerializer,
    PointTransactionSerializer,
)

# Bryson copy overhaul: maps the household allowance cadence to the phrase
# used in the "Allowance Paid" notification body.
_ALLOWANCE_PERIOD_WORD: dict[str, str] = {
    AllowanceConfig.Period.DAILY: "today",
    AllowanceConfig.Period.WEEKLY: "this week",
    AllowanceConfig.Period.MONTHLY: "this month",
}


def _household(request):
    return get_object_or_404(Household, owner=request.user)


class AllowanceConfigView(APIView):
    # Default to IsAuthenticated for GET (kids can read their household
    # allowance schedule); per-method override below applies IsAdminProfile
    # to PATCH which mutates household-wide config.
    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        if self.request.method == "PATCH":
            return [permission() for permission in (IsAuthenticated, IsAdminProfile, IsHouseholdEntitled)]
        return super().get_permissions()

    def get(self, request: Request) -> Response:
        household = _household(request)
        config, _ = AllowanceConfig.objects.get_or_create(household=household)
        return Response(AllowanceConfigSerializer(config).data)

    def patch(self, request: Request) -> Response:
        household = _household(request)
        config, _ = AllowanceConfig.objects.get_or_create(household=household)
        serializer = AllowanceConfigSerializer(config, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class AllowancePaymentViewSet(viewsets.ModelViewSet):
    serializer_class = AllowancePaymentSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "head", "options"]

    _ADMIN_ACTIONS = {"pay", "decline"}

    def get_permissions(self):
        if self.action in self._ADMIN_ACTIONS:
            return [permission() for permission in (IsAuthenticated, IsAdminProfile, IsHouseholdEntitled)]
        return super().get_permissions()

    def get_queryset(self):
        qs = AllowancePayment.objects.filter(profile__household__owner=self.request.user).select_related("profile")
        if status_f := self.request.query_params.get("status"):
            qs = qs.filter(status=status_f)
        if profile_id := self.request.query_params.get("profile"):
            qs = qs.filter(profile_id=profile_id)
        return qs

    def perform_create(self, serializer):
        # Household isolation (SECURITY_SWEEP #2): the default create trusts the
        # client-supplied `profile` FK, which is unbounded. Reject a profile that
        # isn't in the requester's household — mirrors PointAdjustmentViewSet.create
        # and prevents injecting a pending payment into another family's queue.
        profile = serializer.validated_data["profile"]
        if profile.household.owner_id != self.request.user.id:
            raise ValidationError("Profile not in your household.")
        serializer.save()

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def pay(self, request: Request, pk=None) -> Response:
        # Lock + re-read so the idempotency/status check and the credit are
        # atomic (DATA_INTEGRITY #4). Without the lock two concurrent pays both
        # observe PENDING and both credit: with an idempotency key the second
        # ledger insert trips unique_point_transaction_idempotency_key and 500s,
        # and a keyless pair double-credits outright. The lock serialises them —
        # the loser re-reads the committed row and returns the idempotent state
        # (key match) or a clean 400. Mirrors rewards.create()/fulfill().
        payment = get_object_or_404(self.get_queryset().select_for_update(), pk=pk)
        # Idempotency: client retries on flaky networks send the same key.
        # If the stored key matches, return the current state regardless of
        # status — that's the whole point of idempotency keys.
        idempotency_key = request.data.get("idempotency_key", "") or ""
        if idempotency_key and payment.idempotency_key == idempotency_key:
            return Response(AllowancePaymentSerializer(payment).data)
        if payment.status != AllowancePayment.Status.PENDING:
            raise ValidationError("Only pending payments can be paid.")
        processor_id = request.data.get("processor_profile_id")
        processor = None
        if processor_id:
            processor = get_object_or_404(Profile, id=processor_id, household__owner=request.user)
        now = datetime.now(UTC)
        payment.status = AllowancePayment.Status.PAID
        payment.processed_at = now
        payment.processed_by = processor
        if idempotency_key:
            payment.idempotency_key = idempotency_key
        payment.save()

        # Atomic credit so concurrent allowance pays for the same profile
        # don't lose increments.
        profile = payment.profile
        Profile.objects.filter(pk=profile.pk).update(points_balance=F("points_balance") + payment.amount)
        PointTransaction.objects.create(
            profile=profile,
            type=PointTransaction.Type.ALLOWANCE_PAID,
            description=payment.period_label or "Allowance payout",
            amount=payment.amount,
            reference_id=payment.id,
            idempotency_key=idempotency_key,
        )
        # Bryson copy overhaul: period phrasing keyed off the household's
        # allowance cadence (daily -> today, weekly -> this week, monthly ->
        # this month). Custom/disabled/missing config falls back to no period
        # clause — flagged in PR notes as unspecified by Bryson.
        config = AllowanceConfig.objects.filter(household=profile.household).first()
        period_word = _ALLOWANCE_PERIOD_WORD.get(config.period if config else "", "")
        if period_word:
            paid_body = f"{profile.name} - You received {payment.amount} pts for allowance {period_word}."
        else:
            paid_body = f"{profile.name} - You received {payment.amount} pts for allowance."
        notify(
            profile,
            type=Notification.Type.ALLOWANCE_PAID,
            title="Allowance Paid",
            body=paid_body,
            data={
                "payment_id": str(payment.id),
                "amount_points": payment.amount,
            },
            dedupe_key=f"allowance_payment:{payment.id}:paid",
        )
        return Response(AllowancePaymentSerializer(payment).data)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def decline(self, request: Request, pk=None) -> Response:
        payment = self.get_object()
        if payment.status != AllowancePayment.Status.PENDING:
            raise ValidationError("Only pending payments can be declined.")
        now = datetime.now(UTC)
        payment.status = AllowancePayment.Status.DECLINED
        payment.processed_at = now
        payment.save()
        PointTransaction.objects.create(
            profile=payment.profile,
            type=PointTransaction.Type.ALLOWANCE_DECLINED,
            description=payment.period_label or "Allowance declined",
            amount=0,
            reference_id=payment.id,
        )
        notify(
            payment.profile,
            type=Notification.Type.ALLOWANCE_DECLINED,
            title="Allowance Declined",
            body=f"{payment.profile.name} - Your allowance payment was declined. Contact your parent.",
            data={"payment_id": str(payment.id)},
            dedupe_key=f"allowance_payment:{payment.id}:declined",
        )
        return Response(AllowancePaymentSerializer(payment).data)


class PointAdjustmentViewSet(viewsets.ModelViewSet):
    serializer_class = PointAdjustmentSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "head", "options"]

    # Admin-only: granting/revoking points is a destructive admin action.
    _ADMIN_ACTIONS = {"create"}

    def get_permissions(self):
        if self.action in self._ADMIN_ACTIONS:
            return [permission() for permission in (IsAuthenticated, IsAdminProfile, IsHouseholdEntitled)]
        return super().get_permissions()

    def get_queryset(self):
        # Serializer reads profile.name per row — select_related the profile FK
        # so the list doesn't fire 1 query per adjustment (N+1).
        qs = PointAdjustment.objects.filter(profile__household__owner=self.request.user).select_related("profile")
        if profile_id := self.request.query_params.get("profile"):
            qs = qs.filter(profile_id=profile_id)
        return qs

    @transaction.atomic
    def create(self, request: Request, *args, **kwargs) -> Response:
        # Idempotency: if the client supplies a key matching a prior
        # adjustment we already booked, return the existing row instead
        # of double-booking points.
        idempotency_key = request.data.get("idempotency_key", "") or ""
        if idempotency_key:
            prior = (
                PointTransaction.objects.filter(
                    idempotency_key=idempotency_key,
                    type=PointTransaction.Type.MANUAL_ADJUSTMENT,
                )
                .order_by("-created_at")
                .first()
            )
            if prior and prior.reference_id:
                existing = PointAdjustment.objects.filter(pk=prior.reference_id).first()
                if existing:
                    return Response(self.get_serializer(existing).data, status=status.HTTP_200_OK)

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = serializer.validated_data["profile"]
        if profile.household.owner_id != request.user.id:
            raise ValidationError("Profile not in your household.")

        amount = serializer.validated_data["amount"]
        # Atomic balance update with floor at 0 (PositiveIntegerField cannot
        # go negative). Greatest(F("points_balance") + amount, 0) is
        # equivalent to the previous max() but evaluated in SQL so concurrent
        # adjustments compose correctly.
        Profile.objects.filter(pk=profile.pk).update(points_balance=Greatest(F("points_balance") + amount, 0))

        adjustment = serializer.save()
        PointTransaction.objects.create(
            profile=profile,
            type=PointTransaction.Type.MANUAL_ADJUSTMENT,
            description=adjustment.reason or "Manual adjustment",
            amount=amount,
            reference_id=adjustment.id,
            idempotency_key=idempotency_key,
        )
        return Response(self.get_serializer(adjustment).data, status=status.HTTP_201_CREATED)


class PointTransactionViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = PointTransactionSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = PointTransaction.objects.filter(profile__household__owner=self.request.user)
        if profile_id := self.request.query_params.get("profile"):
            qs = qs.filter(profile_id=profile_id)
        if type_f := self.request.query_params.get("type"):
            qs = qs.filter(type=type_f)
        return qs
