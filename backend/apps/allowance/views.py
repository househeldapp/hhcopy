from __future__ import annotations

from datetime import UTC, datetime

from django.db import transaction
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
from apps.users.models import Household, Profile

from .models import AllowanceConfig, AllowancePayment, PointAdjustment, PointTransaction
from .serializers import (
    AllowanceConfigSerializer,
    AllowancePaymentSerializer,
    PointAdjustmentSerializer,
    PointTransactionSerializer,
)


def _household(request):
    return get_object_or_404(Household, owner=request.user)


class AllowanceConfigView(APIView):
    permission_classes = [IsAuthenticated]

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

    def get_queryset(self):
        qs = AllowancePayment.objects.filter(profile__household__owner=self.request.user).select_related("profile")
        if status_f := self.request.query_params.get("status"):
            qs = qs.filter(status=status_f)
        if profile_id := self.request.query_params.get("profile"):
            qs = qs.filter(profile_id=profile_id)
        return qs

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def pay(self, request: Request, pk=None) -> Response:
        payment = self.get_object()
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
        payment.save()

        # Add points and log transaction
        profile = payment.profile
        profile.points_balance += payment.amount
        profile.save(update_fields=["points_balance"])
        PointTransaction.objects.create(
            profile=profile,
            type=PointTransaction.Type.ALLOWANCE_PAID,
            description=payment.period_label or "Allowance payout",
            amount=payment.amount,
            reference_id=payment.id,
        )
        period_suffix = f" for {payment.period_label}" if payment.period_label else ""
        notify(
            profile,
            type=Notification.Type.ALLOWANCE_PAID,
            title="Allowance paid!",
            body=f"You received {payment.amount} pts{period_suffix}.",
            data={
                "payment_id": str(payment.id),
                "amount_points": payment.amount,
            },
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
            title="Allowance declined",
            body="Your allowance payment was declined. Contact your parent.",
            data={"payment_id": str(payment.id)},
        )
        return Response(AllowancePaymentSerializer(payment).data)


class PointAdjustmentViewSet(viewsets.ModelViewSet):
    serializer_class = PointAdjustmentSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        qs = PointAdjustment.objects.filter(profile__household__owner=self.request.user)
        if profile_id := self.request.query_params.get("profile"):
            qs = qs.filter(profile_id=profile_id)
        return qs

    @transaction.atomic
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = serializer.validated_data["profile"]
        if profile.household.owner_id != request.user.id:
            raise ValidationError("Profile not in your household.")

        amount = serializer.validated_data["amount"]
        # Apply to balance (clamp at 0)
        profile.points_balance = max(0, profile.points_balance + amount)
        profile.save(update_fields=["points_balance"])

        adjustment = serializer.save()
        PointTransaction.objects.create(
            profile=profile,
            type=PointTransaction.Type.MANUAL_ADJUSTMENT,
            description=adjustment.reason or "Manual adjustment",
            amount=amount,
            reference_id=adjustment.id,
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
