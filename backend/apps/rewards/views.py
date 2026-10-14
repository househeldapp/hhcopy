from __future__ import annotations

from datetime import UTC, datetime, timedelta

from django.conf import settings
from django.core.files.storage import default_storage
from django.db import transaction
from django.db.models import F, Q, QuerySet
from django.shortcuts import get_object_or_404
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.allowance.models import PointTransaction
from apps.chores.photo_storage import validate_image_signature
from apps.notifications.models import Notification
from apps.notifications.services import notify, notify_admins
from apps.subscriptions.permissions import IsHouseholdEntitled
from apps.users.models import Household, Profile
from apps.users.permissions import IsAdminProfile, acting_member_for_user

from .image_storage import build_reward_image_key
from .models import Redemption, Reward
from .serializers import (
    DenyRedemptionSerializer,
    PurchaseSerializer,
    RedemptionSerializer,
    RewardSerializer,
)


def _household(request):
    return get_object_or_404(Household, owner=request.user)


# Statuses whose points were debited at purchase and NOT since refunded:
# PENDING/APPROVED/FULFILLED all still hold a live debit (only DENIED was
# refunded at deny time). Deleting one of these — directly or via Reward
# CASCADE — must refund, or the kid's points are silently stranded.
_DEBITED_UNREFUNDED = frozenset({Redemption.Status.PENDING, Redemption.Status.APPROVED, Redemption.Status.FULFILLED})


def _refund_redemption_if_debited(redemption: Redemption) -> None:
    """Refund a debited, not-yet-refunded redemption's points exactly once.

    Caller MUST hold a row lock on ``redemption`` inside an atomic block (the
    delete paths below re-read under ``select_for_update``), so this serialises
    against deny() and concurrent deletes. DATA_INTEGRITY #3: deleting a
    redemption — or deleting its Reward, which CASCADE-deletes redemptions —
    otherwise drops the purchase debit with no refund. DENIED redemptions were
    already refunded, and an existing REWARD_REFUNDED row short-circuits this,
    so it can never double-refund (mirrors the locked refund in deny()).
    """
    if redemption.status not in _DEBITED_UNREFUNDED:
        return
    already_refunded = PointTransaction.objects.filter(
        reference_id=redemption.id, type=PointTransaction.Type.REWARD_REFUNDED
    ).exists()
    if already_refunded:
        return
    Profile.objects.filter(pk=redemption.profile_id).update(
        points_balance=F("points_balance") + redemption.points_spent
    )
    PointTransaction.objects.create(
        profile_id=redemption.profile_id,
        type=PointTransaction.Type.REWARD_REFUNDED,
        description=f"Refund (removed): {redemption.reward.name}",
        amount=redemption.points_spent,
        reference_id=redemption.id,
    )


_LIMIT_PERIOD_LABELS = {
    Reward.LimitPeriod.DAILY: "day",
    Reward.LimitPeriod.WEEKLY: "week",
    Reward.LimitPeriod.MONTHLY: "month",
    Reward.LimitPeriod.YEARLY: "year",
}


def _limit_window_start(period: str, moment: datetime) -> datetime | None:
    """Start of the UTC calendar window containing ``moment``.

    Standard UTC boundaries by scope-lock: day = UTC midnight, week = UTC
    Monday 00:00, month = UTC 1st, year = UTC Jan 1. Monday-start matches
    both existing conventions that could apply here — AllowanceConfig's
    Python weekday (Monday=0) and the mobile checkLimit default
    (weeklyResetDay=1 == Monday in JS getDay() terms). No household-tz
    math: tz stays sealed to the notification jobs. Returns None for
    UNLIMITED (no window).
    """
    day_start = moment.replace(hour=0, minute=0, second=0, microsecond=0)
    if period == Reward.LimitPeriod.DAILY:
        return day_start
    if period == Reward.LimitPeriod.WEEKLY:
        return day_start - timedelta(days=moment.weekday())
    if period == Reward.LimitPeriod.MONTHLY:
        return day_start.replace(day=1)
    if period == Reward.LimitPeriod.YEARLY:
        return day_start.replace(month=1, day=1)
    return None


def _limit_qs(reward: Reward, profile: Profile, window_start: datetime) -> QuerySet[Redemption]:
    """Redemptions that consume a limit slot in the window.

    Non-DENIED only: PENDING/APPROVED/FULFILLED all hold a live purchase
    debit (see _DEBITED_UNREFUNDED); a DENIED redemption was refunded and
    frees its slot. PER_USER scopes to the redeeming profile;
    PER_HOUSEHOLD counts every profile's redemptions of this reward.
    """
    qs = Redemption.objects.filter(reward=reward, created_at__gte=window_start).exclude(status=Redemption.Status.DENIED)
    if reward.limit_type == Reward.LimitType.PER_USER:
        qs = qs.filter(profile=profile)
    return qs


def _limit_error(reward: Reward) -> ValidationError:
    scope = "per member" if reward.limit_type == Reward.LimitType.PER_USER else "per household"
    label = _LIMIT_PERIOD_LABELS.get(reward.limit_period, reward.limit_period)
    return ValidationError(f"Limit reached: this reward allows {reward.limit_count} redemption(s) per {label} {scope}.")


def _check_purchase_limit(reward: Reward, profile: Profile, now: datetime) -> None:
    """Reject a purchase that would exceed the reward's redemption limit.

    Caller MUST hold a row lock on ``reward`` inside the purchase's atomic
    block: the count-then-create is only race-free because concurrent
    purchases of the same reward serialise on that lock (the existing
    profile lock covers PER_USER, but PER_HOUSEHOLD spans profiles).
    limit_count=0 or UNLIMITED period → no limit (mirrors the mobile
    checkLimit contract).
    """
    if reward.limit_count == 0 or reward.limit_period == Reward.LimitPeriod.UNLIMITED:
        return
    window_start = _limit_window_start(reward.limit_period, now)
    if window_start is None:  # unreachable belt-and-braces for new periods
        return
    if _limit_qs(reward, profile, window_start).count() >= reward.limit_count:
        raise _limit_error(reward)


def _check_approval_limit(redemption: Redemption) -> None:
    """Refuse to approve a redemption that sits beyond the reward's limit.

    Defense-in-depth for PENDING rows that predate enforcement (or any
    future gap): a redemption is approvable only if fewer than limit_count
    non-DENIED siblings PRECEDE it — (created_at, pk) ordered — in its own
    creation window. Ordering by creation (not approval order) makes the
    outcome deterministic: the earliest redemptions own the slots, and
    denying one (refund path, untouched) frees its slot for the next.
    No points move on rejection — approve never moves points anyway.
    """
    reward = redemption.reward
    if reward.limit_count == 0 or reward.limit_period == Reward.LimitPeriod.UNLIMITED:
        return
    window_start = _limit_window_start(reward.limit_period, redemption.created_at)
    if window_start is None:
        return
    preceding = (
        _limit_qs(reward, redemption.profile, window_start)
        .exclude(pk=redemption.pk)
        .filter(Q(created_at__lt=redemption.created_at) | Q(created_at=redemption.created_at, pk__lt=redemption.pk))
        .count()
    )
    if preceding >= reward.limit_count:
        raise ValidationError(
            f"Cannot approve: this redemption exceeds the reward's limit of "
            f"{reward.limit_count} per {_LIMIT_PERIOD_LABELS.get(reward.limit_period, reward.limit_period)}. "
            "Deny it to refund the points."
        )


class RewardImageUploadView(APIView):
    """Server-mediated reward-image upload (QA-7 PR-C, Surface 1).

    Mirrors chores.UploadPhotoView: POST multipart `image` → stores under a
    private per-household S3 key `rewards/{household_id}/...`, returns
    {key, url}. The mobile editor persists the KEY in Reward.image_url;
    RewardSerializer signs it on read. Replaces the old broken flow that
    sent a local file:// URI into the URLField (400).

    Auth: authenticated, entitled household owner (same gate as managing
    rewards). Reuses the chore-photo size/type caps.
    """

    permission_classes = [IsAuthenticated, IsHouseholdEntitled]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request: Request) -> Response:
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

        household = Household.objects.filter(owner=request.user).first()
        if household is None:
            raise ValidationError("User has no household.")

        key = build_reward_image_key(household.id)
        saved_key = default_storage.save(key, upload)
        return Response(
            {"key": saved_key, "url": default_storage.url(saved_key)},
            status=status.HTTP_201_CREATED,
        )


class RewardViewSet(viewsets.ModelViewSet):
    serializer_class = RewardSerializer
    permission_classes = [IsAuthenticated]

    _ADMIN_ACTIONS = {"create", "update", "partial_update", "destroy"}

    def get_permissions(self):
        if self.action in self._ADMIN_ACTIONS:
            return [permission() for permission in (IsAuthenticated, IsAdminProfile, IsHouseholdEntitled)]
        return super().get_permissions()

    def get_queryset(self):
        if not self.request.user.is_authenticated:
            return Reward.objects.none()
        return Reward.objects.filter(household__owner=self.request.user)

    def get_serializer_context(self):
        # Scope image_key writes to the caller's household — RewardSerializer
        # .validate_image_key rejects any key outside rewards/{household}/.
        context = super().get_serializer_context()
        if self.request.user.is_authenticated:
            household = Household.objects.filter(owner=self.request.user).first()
            if household is not None:
                context["household_id"] = household.id
        return context

    def perform_create(self, serializer):
        serializer.save(household=_household(self.request))

    def perform_destroy(self, instance):
        # DATA_INTEGRITY #3: Redemption.reward is on_delete=CASCADE, so deleting
        # a Reward silently destroys its redemptions — including debited PENDING
        # ones — with no refund. Refund every debited, not-yet-refunded
        # redemption first, then let the cascade remove them. Handled here at the
        # delete path so no on_delete change / migration is needed.
        with transaction.atomic():
            reward = Reward.objects.select_for_update().filter(pk=instance.pk).first()
            if reward is None:
                return
            debited = Redemption.objects.select_for_update().filter(reward=reward, status__in=_DEBITED_UNREFUNDED)
            for redemption in debited:
                _refund_redemption_if_debited(redemption)
            reward.delete()


class RedemptionViewSet(viewsets.ModelViewSet):
    serializer_class = RedemptionSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "delete", "head", "options"]

    # Kid actions (create = purchase) stay open; admin approves/denies.
    # Bryson QA-B #1: fulfill (mark delivered) joins the admin set — it was
    # previously reachable with a bare JWT even though the mobile app never
    # called it; delivery tracking is a parent action, same gate as approve.
    # update/partial_update were login-only — a kid session could PATCH a
    # redemption's status (member-authz hotfix audit). The app never calls them.
    _ADMIN_ACTIONS = {"approve", "deny", "fulfill", "destroy", "update", "partial_update"}

    def get_permissions(self):
        if self.action in self._ADMIN_ACTIONS:
            return [permission() for permission in (IsAuthenticated, IsAdminProfile, IsHouseholdEntitled)]
        return super().get_permissions()

    def get_queryset(self):
        if not self.request.user.is_authenticated:
            return Redemption.objects.none()
        # Serializer reads reward.name/reward.icon per row — select_related the
        # reward FK so the list doesn't fire 1 query per redemption (N+1).
        qs = Redemption.objects.filter(reward__household__owner=self.request.user).select_related("reward")
        if profile_id := self.request.query_params.get("profile"):
            qs = qs.filter(profile_id=profile_id)
        if status_f := self.request.query_params.get("status"):
            qs = qs.filter(status=status_f)
        return qs

    def perform_destroy(self, instance):
        # DATA_INTEGRITY #3: deleting a debited redemption must refund the kid,
        # not silently strand the purchase spend. Re-read under a row lock so the
        # refund + delete is atomic and serialises against deny()/another delete
        # — refund-once, no double-refund.
        with transaction.atomic():
            redemption = self.get_queryset().select_for_update().filter(pk=instance.pk).first()
            if redemption is None:
                return  # already removed by a concurrent delete — nothing to refund
            _refund_redemption_if_debited(redemption)
            redemption.delete()

    @transaction.atomic
    def create(self, request: Request, *args, **kwargs) -> Response:
        """Purchase a reward — deducts points immediately."""
        serializer = PurchaseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        household = _household(request)
        # Row-lock the reward: the limit check below is count-then-create, and
        # a PER_HOUSEHOLD limit spans profiles, so the profile lock alone
        # can't serialise two kids racing for the last slot. Lock order is
        # reward → profile, matching approve/deny/fulfill (whose
        # select_for_update over the reward-joined queryset already locks
        # the reward row alongside the redemption).
        reward = get_object_or_404(Reward.objects.select_for_update(), id=data["reward_id"], household=household)
        # Row-lock the profile (SECURITY_SWEEP #6): two concurrent purchases that
        # each pass the balance check would otherwise both decrement and drive the
        # PositiveIntegerField below zero, surfacing a raw IntegrityError 500. With
        # select_for_update the second purchase blocks, then re-reads the post-
        # decrement balance below and returns the clean "Insufficient points" 400.
        profile = get_object_or_404(Profile.objects.select_for_update(), id=data["profile_id"], household=household)
        # S-21 class: a member acting may only spend ITS OWN points.
        acting = acting_member_for_user(request)
        if acting is not None and acting.id != profile.id:
            raise PermissionDenied("You can only redeem rewards for your own profile.")

        # Check eligibility
        if reward.assigned_users and str(profile.id) not in reward.assigned_users:
            raise ValidationError("This reward is not available to this profile.")
        # Sweep S-17: a scheduled reward is never fulfilled without a scheduled
        # date. Rejected here, before any points move, rather than trusting the
        # client to have run its schedule step: installed apps read the stored
        # flags and skipped it for scheduling-on / approval-off rewards.
        if reward.requires_scheduling and not data.get("scheduled_date"):
            raise ValidationError({"scheduled_date": ["Choose a day for this reward."]})
        # Smoke #2: enforce the redemption limit server-side — the mobile
        # "limit reached" state was display-only, so a stale/second device
        # could redeem past it. Runs before any points move.
        _check_purchase_limit(reward, profile, datetime.now(UTC))
        price = reward.price_for(profile.id)
        if price is None:
            raise ValidationError("No price configured for this profile.")
        if profile.points_balance < price:
            raise ValidationError(f"Insufficient points. Needs {price}, has {profile.points_balance}.")

        # Atomic deduct. The eligibility check above already verified
        # balance >= price; concurrent purchases for the same profile would
        # otherwise race and could leave the balance below zero (the
        # PositiveIntegerField would then raise IntegrityError on save).
        Profile.objects.filter(pk=profile.pk).update(points_balance=F("points_balance") - price)

        # Reward Delivery re-arch (decision 2): a reward that needs no parent
        # approval has no delivery step — auto-fulfill it at purchase
        # (FULFILLED + delivered_at=now) instead of parking it in APPROVED, so
        # it lands in delivery history uniformly with parent-delivered rewards.
        # Approval-requiring rewards still start PENDING and await
        # approve → (awaiting delivery) → fulfill. Point deduction above is
        # unchanged either way, and no points move here.
        now = datetime.now(UTC)
        # S-17: `needs_approval`, never the stored flag. A scheduled reward
        # always starts PENDING, whatever `requires_approval` says.
        auto_fulfilled = not reward.needs_approval
        redemption = Redemption.objects.create(
            reward=reward,
            profile=profile,
            points_spent=price,
            status=(Redemption.Status.FULFILLED if auto_fulfilled else Redemption.Status.PENDING),
            scheduled_date=data.get("scheduled_date"),
            scheduled_time=data.get("scheduled_time"),
            kid_comment=data.get("kid_comment", ""),
            processed_at=now if auto_fulfilled else None,
            delivered_at=now if auto_fulfilled else None,
        )
        PointTransaction.objects.create(
            profile=profile,
            type=PointTransaction.Type.REWARD_REDEEMED,
            description=f"Redeemed: {reward.name}",
            amount=-price,
            reference_id=redemption.id,
        )
        # Bryson #17: a PENDING redemption created on a parent's behalf
        # should notify the admins. Mirrors the chore-pending pattern at
        # apps/chores/views.py:complete(). Only fires when the redemption
        # actually needs approval (auto-approved redemptions skip this
        # path because the kid already has the reward).
        if reward.needs_approval:
            notify_admins(
                household,
                type=Notification.Type.REWARD_PENDING_APPROVAL,
                title="Reward Request",
                body=f'{profile.name} redeemed "{reward.name}" and needs your approval.',
                data={
                    "redemption_id": str(redemption.id),
                    "reward_id": str(reward.id),
                },
                dedupe_key=f"redemption:{redemption.id}:pending",
            )
        return Response(RedemptionSerializer(redemption).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def approve(self, request: Request, pk=None) -> Response:
        # Lock + re-read so the PENDING→APPROVED flip is a true compare-and-set
        # (DATA_INTEGRITY #1/#2). A bare get_object() read lets two concurrent
        # admin actions both observe PENDING and both commit — and because deny
        # (which *does* move points) shares the same unlocked shape, an approve
        # racing a deny can leave the kid APPROVED *and* refunded. Mirrors the
        # lock fulfill()/create() already take.
        redemption = get_object_or_404(self.get_queryset().select_for_update(), pk=pk)
        if redemption.status != Redemption.Status.PENDING:
            raise ValidationError("Only pending redemptions can be approved.")
        # Smoke #2 defense-in-depth: a PENDING that slipped past the limit
        # (pre-enforcement data) must not be approvable. Rejection moves no
        # points; deny remains the refund path.
        _check_approval_limit(redemption)
        approver_id = request.data.get("approver_profile_id")
        approver = None
        if approver_id:
            approver = get_object_or_404(Profile, id=approver_id, household__owner=request.user)
            if not approver.is_admin:
                raise PermissionDenied("Only admin profiles can approve redemptions.")
        redemption.status = Redemption.Status.APPROVED
        redemption.approved_by = approver
        redemption.processed_at = datetime.now(UTC)
        redemption.save()
        notify(
            redemption.profile,
            type=Notification.Type.REWARD_APPROVED,
            title="Reward Approved",
            body=f'Your "{redemption.reward.name}" redemption has been approved.',
            data={
                "redemption_id": str(redemption.id),
                "reward_id": str(redemption.reward.id),
            },
            dedupe_key=f"redemption:{redemption.id}:approved",
        )
        return Response(RedemptionSerializer(redemption).data)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def deny(self, request: Request, pk=None) -> Response:
        # Lock + re-read so the PENDING check and the refund are atomic
        # (DATA_INTEGRITY #1). Reward refunds have no DB uniqueness backstop, so
        # without the lock two concurrent denies (a double-tap / retry) both
        # pass the status guard and both apply the additive F() refund —
        # minting spendable points from a single spend. The lock serialises
        # them: the loser re-reads the now-DENIED row and gets a clean 400.
        redemption = get_object_or_404(self.get_queryset().select_for_update(), pk=pk)
        if redemption.status != Redemption.Status.PENDING:
            raise ValidationError("Only pending redemptions can be denied.")
        serializer = DenyRedemptionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        # Refund the points atomically.
        profile = redemption.profile
        Profile.objects.filter(pk=profile.pk).update(points_balance=F("points_balance") + redemption.points_spent)

        redemption.status = Redemption.Status.DENIED
        redemption.denial_reason = serializer.validated_data.get("reason", "")
        redemption.processed_at = datetime.now(UTC)
        redemption.save()
        PointTransaction.objects.create(
            profile=profile,
            type=PointTransaction.Type.REWARD_REFUNDED,
            description=f"Refund: {redemption.reward.name}",
            amount=redemption.points_spent,
            reference_id=redemption.id,
        )
        # Bryson copy overhaul: split on note, and (per his doc) no "[user name] -"
        # prefix on the denial line. Quotes normalized to a matching curly pair
        # (the source doc's opening-curly/closing-straight pair was a typo).
        if redemption.denial_reason:
            denied_body = f"Your ‘{redemption.reward.name}’ redemption was denied. {redemption.denial_reason}"
        else:
            denied_body = f"Your ‘{redemption.reward.name}’ redemption was denied."
        notify(
            redemption.profile,
            type=Notification.Type.REWARD_DENIED,
            title="Reward Denied",
            body=denied_body,
            data={
                "redemption_id": str(redemption.id),
                "reward_id": str(redemption.reward.id),
            },
            dedupe_key=f"redemption:{redemption.id}:denied",
        )
        return Response(RedemptionSerializer(redemption).data)

    @action(detail=True, methods=["post"])
    def fulfill(self, request: Request, pk=None) -> Response:
        """Mark an approved redemption delivered (Bryson QA-B #1).

        Tracking only: stamps delivered_at + flips status to FULFILLED so the
        approvals screen's "Scheduled" group can drop it. Approval stays
        final (no path back to pending) and no points move — the spend
        happened at purchase, the refund path is deny-while-pending only.
        """
        with transaction.atomic():
            # Lock + re-read so the APPROVED→FULFILLED status flip is a true
            # compare-and-set (SECURITY_SWEEP #8). No points move today, but this
            # closes the latent double-fulfill shape for parity with approve/deny.
            redemption = get_object_or_404(self.get_queryset().select_for_update(), pk=pk)
            if redemption.status != Redemption.Status.APPROVED:
                raise ValidationError("Only approved redemptions can be fulfilled.")
            redemption.status = Redemption.Status.FULFILLED
            redemption.delivered_at = datetime.now(UTC)
            redemption.save(update_fields=["status", "delivered_at"])
        return Response(RedemptionSerializer(redemption).data)
