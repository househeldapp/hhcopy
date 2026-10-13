from __future__ import annotations

import hashlib
from datetime import UTC, datetime

from django.db import IntegrityError, transaction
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
from .services import compute_next_payment_date, skip_period_end

# Bryson copy overhaul: maps the household allowance cadence to the phrase
# used in the "Allowance Paid" notification body.
_ALLOWANCE_PERIOD_WORD: dict[str, str] = {
    AllowanceConfig.Period.DAILY: "today",
    AllowanceConfig.Period.WEEKLY: "this week",
    AllowanceConfig.Period.MONTHLY: "this month",
}


def _household(request):
    return get_object_or_404(Household, owner=request.user)


def _credit_allowance_payment(payment: AllowancePayment, idempotency_key: str) -> None:
    """Credit a PAID AllowancePayment: balance + ledger entry + notification.

    Shared by the per-id ``pay`` action and the multi-user ``pay_now`` action so
    the money path is identical — one credit implementation, one set of
    integrity guards (atomic F() balance update + the unique idempotency_key on
    PointTransaction). The caller owns the row/idempotency guard and must have
    set the payment to PAID (and saved it) before calling.
    """
    profile = payment.profile
    # Atomic credit so concurrent allowance pays for the same profile don't lose
    # increments.
    Profile.objects.filter(pk=profile.pk).update(points_balance=F("points_balance") + payment.amount)
    PointTransaction.objects.create(
        profile=profile,
        type=PointTransaction.Type.ALLOWANCE_PAID,
        description=payment.period_label or "Allowance payout",
        amount=payment.amount,
        reference_id=payment.id,
        idempotency_key=idempotency_key,
    )
    # Bryson copy overhaul: period phrasing keyed off the household's allowance
    # cadence (daily -> today, weekly -> this week, monthly -> this month).
    # Custom/disabled/missing config falls back to no period clause.
    config = AllowanceConfig.objects.filter(household=profile.household).first()
    period_word = _ALLOWANCE_PERIOD_WORD.get(config.period if config else "", "")
    if period_word:
        paid_body = f"You received {payment.amount} pts for allowance {period_word}."
    else:
        paid_body = f"You received {payment.amount} pts for allowance."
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

    # create/update/partial_update/destroy: the app never calls them, and they
    # were login-only — a kid session could rewrite a payment (member-authz
    # hotfix audit). Parent-only like the rest.
    _ADMIN_ACTIONS = {"pay", "decline", "pay_now", "create", "update", "partial_update", "destroy"}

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

        _credit_allowance_payment(payment, idempotency_key)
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
            body="Your allowance payment was declined. Contact your parent(s).",
            data={"payment_id": str(payment.id)},
            dedupe_key=f"allowance_payment:{payment.id}:declined",
        )
        return Response(AllowancePaymentSerializer(payment).data)

    @action(detail=False, methods=["post"], url_path="pay-now")
    def pay_now(self, request: Request) -> Response:
        """Ad-hoc early payout to several members at once (Bryson #3).

        There is no allowance scheduler today, so this is the manual payout
        path. Per user it CREATES a PAID AllowancePayment (is_early=True) and
        credits the balance + ledger through the SAME _credit_allowance_payment
        path as the per-id `pay` action — one credit implementation, one set of
        integrity guards.

        Idempotency (D4): the client supplies one `batch_id` per submission; the
        per-user key = sha256(batch_id:profile_id). A double-tap of the same
        submission collides on unique_allowance_payment_idempotency_key and
        credits once; a fresh deliberate submission (new batch_id) is a new
        payout.

        Stamps AllowanceConfig.last_payment_date so a *future* scheduler treats
        the period as already satisfied (forward-compatible; nothing consumes it
        yet — there is no scheduler to double-pay).

        Bryson #7 skip_next: optional bool — pay-early-AND-skip, not
        skip-instead-of-pay. When true, after the normal pay the config's
        skip_next_until is set to the end of the period containing the
        current computed next payment date, so the displayed/next payout
        advances to the following period and the paid-early amounts don't
        double up with the upcoming scheduled one. Validated up front (400
        before any credit moves): requires a WEEKLY/MONTHLY/DAILY period
        with a computable next date — CUSTOM is out of scope this release
        (no clean period boundary; the client hides the checkbox, this is
        the backstop).
        """
        household = _household(request)
        config = AllowanceConfig.objects.filter(household=household).first()
        per_user = (config.per_user_amounts if config else {}) or {}

        batch_id = str(request.data.get("batch_id") or "").strip()
        if not batch_id:
            raise ValidationError("batch_id is required.")
        items = request.data.get("payments")
        if not isinstance(items, list) or not items:
            raise ValidationError("payments must be a non-empty list.")

        # Bryson #7: resolve the skip target BEFORE paying anything — a bad
        # skip request must fail the whole call, never half-pay.
        skip_next = bool(request.data.get("skip_next", False))
        skip_until = None
        if skip_next:
            if config is None or config.period in (
                AllowanceConfig.Period.CUSTOM,
                AllowanceConfig.Period.DISABLED,
            ):
                raise ValidationError("skip_next is not supported for this allowance schedule.")
            upcoming = compute_next_payment_date(config)
            if upcoming is None:
                raise ValidationError("There is no scheduled payment to skip.")
            skip_until = skip_period_end(config, upcoming)

        # Validate the whole batch up front — no partial credit on a bad item.
        parsed: list[tuple[Profile, int]] = []
        for item in items:
            if not isinstance(item, dict):
                raise ValidationError("Each payment must be an object.")
            profile_id = str(item.get("profile_id") or "")
            # D1: only members WITH a configured allowance amount are payable.
            if profile_id not in per_user:
                raise ValidationError("Profile has no configured allowance amount.")
            # Household isolation — the profile must belong to the requester's household.
            profile = get_object_or_404(Profile, id=profile_id, household=household)
            amount = item.get("amount")
            # Reject 0/negative/non-int (bool is an int subclass — exclude it).
            if not isinstance(amount, int) or isinstance(amount, bool) or amount <= 0:
                raise ValidationError("amount must be a positive integer.")
            parsed.append((profile, amount))

        processor_id = request.data.get("processor_profile_id")
        processor = None
        if processor_id:
            processor = get_object_or_404(Profile, id=processor_id, household__owner=request.user)

        now = datetime.now(UTC)
        results: list[AllowancePayment] = []
        for profile, amount in parsed:
            idem = hashlib.sha256(f"{batch_id}:{profile.id}".encode()).hexdigest()
            # Idempotency short-circuit: a prior submit with this exact key
            # already booked the payout — return it instead of double-crediting.
            existing = AllowancePayment.objects.filter(idempotency_key=idem).first()
            if existing:
                results.append(existing)
                continue
            payment: AllowancePayment | None
            try:
                # Per-user transaction so one user's failure doesn't roll back
                # the others' credits.
                with transaction.atomic():
                    payment = AllowancePayment.objects.create(
                        profile=profile,
                        amount=amount,
                        status=AllowancePayment.Status.PAID,
                        is_early=True,
                        period_label="Early allowance payout",
                        processed_by=processor,
                        processed_at=now,
                        idempotency_key=idem,
                    )
                    _credit_allowance_payment(payment, idem)
            except IntegrityError:
                # A concurrent same-batch submit raced us to the unique key; the
                # other request booked it — return that row (credited once).
                payment = AllowancePayment.objects.filter(idempotency_key=idem).first()
            if payment is not None:
                results.append(payment)

        # Advance the period (D3): stamp last_payment_date. No period-cursor —
        # the displayed last/next dates derive from this + the paid records.
        if config and results:
            config.last_payment_date = now
            update_fields = ["last_payment_date"]
            if skip_until is not None:
                # Bryson #7: record the skip only after the pay succeeded —
                # checking the box means "pay now AND skip the upcoming one".
                config.skip_next_until = skip_until
                update_fields.append("skip_next_until")
            config.save(update_fields=update_fields)

        return Response(
            AllowancePaymentSerializer(results, many=True).data,
            status=status.HTTP_201_CREATED,
        )


class PointAdjustmentViewSet(viewsets.ModelViewSet):
    serializer_class = PointAdjustmentSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "head", "options"]

    # Admin-only: granting/revoking points is a destructive admin action.
    # update/partial_update/destroy were login-only (member-authz hotfix audit).
    _ADMIN_ACTIONS = {"create", "update", "partial_update", "destroy"}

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
        # Bryson #8: tell the adjusted profile. Copy is verbatim Bryson —
        # "For: ..." is omitted entirely when the parent gave no reason.
        # notify() owns the push + disabled-notifications gate; the dedupe key
        # keeps replays to one push per adjustment
        # (mirrors ALLOWANCE_PAID).
        verb = "added" if amount >= 0 else "removed"
        body = f"{abs(amount)} pts have been {verb} from your profile."
        if adjustment.reason:
            body += f" For: {adjustment.reason}"
        notify(
            profile,
            type=Notification.Type.POINTS_ADJUSTED,
            title="Points Adjusted",
            body=body,
            data={"adjustment_id": str(adjustment.id), "amount": amount},
            dedupe_key=f"point_adjustment:{adjustment.id}",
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
