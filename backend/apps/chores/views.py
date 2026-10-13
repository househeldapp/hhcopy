from __future__ import annotations

import logging
from datetime import UTC, date, datetime, timedelta

from django.conf import settings
from django.core.files.storage import default_storage
from django.db import IntegrityError, transaction
from django.db.models import F, Max, Min, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.allowance.models import PointTransaction
from apps.gamification.models import tier_name
from apps.gamification.services import award_for_chore_completion
from apps.notifications.models import Notification
from apps.notifications.scheduling import household_now, household_zone
from apps.notifications.services import notify, notify_admins, send_expo_push_bulk
from apps.subscriptions.permissions import IsHouseholdEntitled
from apps.users.models import Household, Profile
from apps.users.permissions import IsAdminProfile, acting_member_for_user

from .models import Chore, ChoreInstance
from .photo_storage import build_photo_key, validate_image_signature
from .services import generate_instances_for_chore

logger = logging.getLogger(__name__)


class UploadPhotoView(APIView):
    """Server-mediated chore-photo upload (COPPA: kids' photos never transit
    an unsigned client preset).

    POST multipart `photo` -> stores under a private per-household S3 key,
    returns {key, url}. The mobile app persists the KEY in the completion
    payload; signed URLs are minted on read in ChoreInstanceSerializer.

    Auth: any authenticated household member, gated on an entitled
    subscription (same gate as completing chores). NOT admin-gated — kids
    upload their own completion photos.
    """

    permission_classes = [IsAuthenticated, IsHouseholdEntitled]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request: Request) -> Response:
        upload = request.FILES.get("photo")
        if upload is None:
            raise ValidationError({"photo": "No photo file provided."})
        content_type = (getattr(upload, "content_type", "") or "").lower()
        if content_type not in settings.CHORE_PHOTO_ALLOWED_TYPES:
            raise ValidationError({"photo": f"Unsupported file type '{content_type}'. Allowed: images only."})
        if upload.size > settings.CHORE_PHOTO_MAX_BYTES:
            max_mb = settings.CHORE_PHOTO_MAX_BYTES // (1024 * 1024)
            raise ValidationError({"photo": f"File too large (max {max_mb} MB)."})
        # Vuln #3: don't trust the client Content-Type — sniff the real bytes.
        validate_image_signature(upload, field="photo")

        household = Household.objects.filter(owner=request.user).first()
        if household is None:
            raise ValidationError("User has no household.")

        key = build_photo_key(household.id)
        # file_overwrite=False + the uuid in the key means save() keeps our
        # exact key (no collision suffix), so the returned name == key.
        saved_key = default_storage.save(key, upload)
        return Response(
            {"key": saved_key, "url": default_storage.url(saved_key)},
            status=status.HTTP_201_CREATED,
        )


def _instance_reward_points(instance) -> int:
    """Points awarded for finishing this instance — per-instance override wins, else chore default."""
    if instance.per_instance_reward_points is not None:
        return instance.per_instance_reward_points
    return instance.chore.reward_points


def _effective_reward_points(instance, now) -> int:
    """Latest-due-only guard (Bryson UR #6): a past-due backlog earns no
    POINTS for its older instances — per (chore, assignee), only the instance
    with the LATEST due date among those due-by-now earns points.

    ★ XP engine: this guard is now POINTS-ONLY. It briefly also capped XP
    (catch-up revision, Bryson #2) because XP was paid per completion; XP is
    now a proportional per-period award, so there is no per-completion XP left
    to cap. Nothing here needs to change if that ever reverses — but note the
    period ratio deliberately does NOT apply this guard: every assigned
    instance counts toward the denominator regardless of sibling due-dates,
    because the ratio measures assigned effort, not payable points.

    "Latest" is decided by due date, never by resolution order: a sibling
    with a later due date that is itself already due blocks this instance's
    credit whether that sibling is still pending, was completed first, or is
    awaiting approval. On-time completions are unaffected by construction —
    an instance completed at/before its due moment has no later sibling that
    is already due. Due-ness uses household-local time, mirroring
    sweep_overdue_chores (day-of-week math is untouched — tz landmine safe).

    The (chore, assigned_to, due_date) unique constraint means "later
    sibling" reduces to due_date > this one's. Zero-point outcome keeps the
    normal credit pipeline (APPROVED status, 0-amount transactions) — the
    same shape as an ordinary 0-point chore, so the one-credit-per-instance
    constraints and ledger stay intact.
    """
    points = _instance_reward_points(instance)
    if points == 0:
        return 0
    local_now = now.astimezone(household_zone(instance.chore.household))
    later_sibling_already_due = (
        ChoreInstance.objects.filter(
            chore_id=instance.chore_id,
            assigned_to_id=instance.assigned_to_id,
            due_date__gt=instance.due_date,
        )
        .filter(Q(due_date__lt=local_now.date()) | Q(due_date=local_now.date(), due_time__lte=local_now.time()))
        .exists()
    )
    return 0 if later_sibling_already_due else points


def _log_chore_reward(profile, chore, instance, amount) -> None:
    # `amount` is the EFFECTIVE credit (post latest-due guard) — recomputing
    # _instance_reward_points here would skew the ledger vs the balance.
    PointTransaction.objects.create(
        profile=profile,
        type=PointTransaction.Type.CHORE_REWARD,
        description=f"Completed: {chore.name}",
        amount=amount,
        reference_id=instance.id,
    )


def _credit_completion(instance, now) -> dict:
    """Direct-credit path (no-approval chores): approve the instance and
    award points/XP/streak. Shared by complete() and bulk_complete().

    The caller wraps this in a savepoint and translates IntegrityError to a
    400 — the PR-INTEGRITY unique constraint (one chore credit per
    instance, ever) is the declarative backstop behind the status guard +
    row lock.

    ★ Singular, not plural, since the XP engine: `PointTransaction`'s
    `unique_chore_reward_credit_per_instance` is the ONLY constraint that can
    fire here. `XPTransaction.unique_chore_xp_credit_per_instance` no longer
    participates — per-completion XP is 0 and the zero-award guard writes no
    row. See DEFERRED.md (2026-09-08) before weakening either.
    """
    # xp_awarded carries the POINTS figure — it's the user-facing "pts" number
    # (approve notification + catch-up toast) — NOT XP. #654 relabelled the two
    # UI strings that called it "XP", so the column keeps its misleading name.
    points = _effective_reward_points(instance, now)
    # XP engine: per-completion XP is 0. XP is a profile's share of the EFFORT
    # assigned in a household-local period, awarded once at period close by
    # `gamification.period_award.settle_period`. Paying per completion is what
    # made a high-volume household level faster, which is the exact thing
    # proportional levelling exists to remove.
    #
    # award_for_chore_completion is still called: it owns ChoreProgress,
    # streaks and badge tiers (keyed to completion_count), and it skips the
    # XPTransaction row when the amount is 0.
    xp = 0
    instance.status = ChoreInstance.Status.APPROVED
    instance.approved_at = now
    instance.xp_awarded = points
    instance.save()
    # Atomic SQL UPDATE on profile balances. Read-modify-write would lose
    # increments under concurrent completes for the same profile.
    Profile.objects.filter(pk=instance.assigned_to_id).update(
        points_balance=F("points_balance") + points,
        total_xp=F("total_xp") + xp,
    )
    # Refetch so award_for_chore_completion sees the updated total_xp when
    # computing level-up.
    profile = Profile.objects.get(pk=instance.assigned_to_id)
    summary = award_for_chore_completion(
        profile,
        instance.chore,
        xp,
        completion_date=now.date(),
        reference_id=instance.id,
    )
    instance.current_streak = summary["current_streak"]
    instance.save(update_fields=["current_streak"])
    _log_chore_reward(profile, instance.chore, instance, points)
    return summary


def _notify_progress(profile, chore, summary: dict) -> None:
    """Tell the kid about a badge tier or level reached by one credited chore.

    Sweep S-13: only the approval paths did this, so a kid completing a
    no-approval chore earned the BadgeAward silently. The bulk catch-ups are
    deliberately left alone: their contract is ONE summary per kid
    (test_bulk_complete / test_bulk_submit), not a fan-out.
    """
    if summary.get("tier_reached"):
        notify(
            profile,
            type=Notification.Type.BADGE_EARNED,
            title="New Badge",
            body=f"You have earned a {tier_name(summary['tier_reached'])} badge for ‘{chore.name}.’",
            data={"chore_id": str(chore.id), "tier": summary["tier_reached"]},
        )
    if summary.get("level_up"):
        notify(
            profile,
            type=Notification.Type.LEVEL_UP,
            title="Level Up",
            body=f"You have reached level {summary['new_level']}.",
            data={"level": summary["new_level"]},
        )


# APPROVER_XP_BONUS (flat +5 XP per approval) was REMOVED by the XP engine.
#
# It was a second levelling channel that scaled with household volume — a
# parent in a 15-chore household out-levelled a 3-chore parent for identical
# diligence, which is precisely what proportional levelling exists to delete.
# Parents now level on their OWN assigned chores, through the same formula as
# kids (gamification.period_award).
#
# Two further reasons it could not simply stay:
#   * The engine makes `current_level` recompute on every total_xp move. Those
#     bonuses previously never fired a level-up at all (level_for_xp ran only
#     inside award_for_chore_completion, only for the assignee), so keeping
#     them would have turned a dormant inconsistency into a live one.
#   * It carried a bulk-vs-single asymmetry (one bonus for approving 10 chores,
#     one for approving 1) and a create-and-self-approve farming loop. Both
#     dissolve with the constant.
#
# Recognition survives as a client toast with NO XP behind it and no
# optimistic mirror — a "+5 XP" string over a no-op would be worse than
# removing it. The `approver_xp_granted` response field went with it; older
# clients read `undefined`, which is falsy, so they simply stop mirroring.


from .serializers import (
    BulkApproveSerializer,
    BulkCompleteSerializer,
    ChoreInstanceSerializer,
    ChoreSerializer,
    CompleteInstanceSerializer,
    GenerateOnRequestSerializer,
    KidChoreRequestSerializer,
    RejectInstanceSerializer,
    RequestAssignmentSerializer,
    SelfCancelInstanceSerializer,
)


def _household_for(request):
    return get_object_or_404(Household, owner=request.user)


# Cap on how many chore names a batch-rejection message lists before it
# summarises. A kid tapping "mark all done" on a 20-chore backlog should get
# a readable sentence, not a wall of text in a toast.
_NAME_LIST_LIMIT = 3


def _chore_names(instances) -> str:
    """Human-readable chore names for a batch-rejection message.

    ERROR_MESSAGE_SWEEP #2: these messages used to interpolate
    `ChoreInstance.id` — raw UUIDs, straight into a toast a CHILD sees
    (`bulk_submit` is deliberately not admin-gated). The IDs carry no user
    value; the names do, and `select_related("chore")` is already on every
    caller's queryset so this adds no queries.

    Deduped because a batch is per-chore client-side: five overdue instances
    of "Take out the bins" must read as one name, not five.
    """
    names: list[str] = []
    for instance in instances:
        name = instance.chore.name
        if name not in names:
            names.append(name)
    if len(names) <= _NAME_LIST_LIMIT:
        return ", ".join(names)
    shown = ", ".join(names[:_NAME_LIST_LIMIT])
    return f"{shown} and {len(names) - _NAME_LIST_LIMIT} more"


class ChoreViewSet(viewsets.ModelViewSet):
    serializer_class = ChoreSerializer
    permission_classes = [IsAuthenticated]

    # Mutation actions that require a fresh admin context token. Reads
    # (list/retrieve) stay on IsAuthenticated so kids can render their
    # own chore lists. kid-request is the one ON_REQUEST flow allowed
    # without admin gate.
    _ADMIN_ACTIONS = {
        "create",
        "update",
        "partial_update",
        "destroy",
        "request_assignments",
        "generate_on_request",
    }

    def get_permissions(self):
        if self.action in self._ADMIN_ACTIONS:
            return [permission() for permission in (IsAuthenticated, IsAdminProfile, IsHouseholdEntitled)]
        return super().get_permissions()

    def get_queryset(self):
        if not self.request.user.is_authenticated:
            return Chore.objects.none()
        # status_summary needs two per-chore signals (earliest upcoming due
        # date, latest active due date). Annotate them as conditional
        # aggregates so the property reads them off the row instead of firing
        # 2-3 queries per chore (the audited N+1). assignments__profile is
        # prefetched (ordered by ChoreAssignment.Meta.ordering) so the
        # assignee-names branch hits no DB either. See status_summary.
        today = timezone.now().date()
        active = ~Q(instances__status=ChoreInstance.Status.APPROVED)
        return (
            Chore.objects.filter(household__owner=self.request.user)
            .prefetch_related("checklist_items", "assignments__profile")
            .annotate(
                _next_upcoming_due=Min(
                    "instances__due_date",
                    filter=active & Q(instances__due_date__gte=today),
                ),
                _latest_active_due=Max("instances__due_date", filter=active),
            )
            # Explicit ordering: the aggregate annotation sets group_by, which
            # makes QuerySet.ordered False (so DRF warns about unstable
            # pagination) even though Meta.ordering still applies. Restate it.
            .order_by("name")
        )

    def perform_create(self, serializer):
        household = _household_for(self.request)
        chore = serializer.save(household=household)
        # Generate instances for the next 14 days so newly-created recurring
        # chores show up on Home / My Chores immediately, not just after the
        # nightly cron. Failure must NEVER block chore creation.
        try:
            generate_instances_for_chore(
                chore=chore,
                start_date=date.today(),
                end_date=date.today() + timedelta(days=14),
                # Bryson: a chore created+assigned now and due today fires
                # "New Chore Assignment". Event-based (parent action) only;
                # the nightly cron path leaves this default-False.
                notify_assigned=True,
            )
        except Exception as exc:  # noqa: BLE001 — best-effort
            logger.error("Instance generation failed for chore %s: %s", chore.id, exc)

    @action(detail=True, methods=["get", "post"], url_path="request-assignments")
    def request_assignments(self, request: Request, pk=None) -> Response:
        """Parent-initiated request flow for on-request chores.

        GET: list currently-active instances (incomplete/awaiting_approval/pending_request)
        POST: body { assignee_ids: [uuid], due_date, due_time?, reward_points? }
              Creates one ChoreInstance per assignee. Rejects if any assignee has
              an active instance of this chore. Stores reward_points as per-instance
              override and updates chore.default_request_points.
        """
        chore = self.get_object()
        if chore.schedule_type != Chore.ScheduleType.ON_REQUEST:
            raise ValidationError("Chore is not an on_request chore.")

        active_statuses = [
            ChoreInstance.Status.INCOMPLETE,
            ChoreInstance.Status.UPCOMING,
            ChoreInstance.Status.AWAITING_APPROVAL,
            ChoreInstance.Status.PENDING_REQUEST,
            ChoreInstance.Status.REJECTED,
        ]

        if request.method == "GET":
            active = chore.instances.filter(status__in=active_statuses).select_related("assigned_to")
            return Response(ChoreInstanceSerializer(active, many=True).data)

        serializer = RequestAssignmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        assignee_ids = serializer.validated_data["assignee_ids"]
        due_date = serializer.validated_data["due_date"]
        due_time = serializer.validated_data.get("due_time") or chore.complete_by_time
        reward_points = serializer.validated_data.get("reward_points")

        assignees = Profile.objects.filter(id__in=assignee_ids, household=chore.household)
        if assignees.count() != len(assignee_ids):
            raise ValidationError("One or more assignees not in this household.")

        blocked = chore.instances.filter(assigned_to__in=assignees, status__in=active_statuses).values_list(
            "assigned_to_id", flat=True
        )
        if blocked:
            raise ValidationError(
                {"assignee_ids": f"Users already have an active instance of this chore: {list(blocked)}"}
            )

        created = []
        # PERF #6 (PR-4): create the rows + collect their notifications, then
        # dispatch the Expo push ONCE for the whole batch (send_expo_push_bulk)
        # instead of a blocking per-assignee send inside the loop.
        pending_pushes: list[Notification] = []
        for profile in assignees:
            instance = ChoreInstance.objects.create(
                chore=chore,
                assigned_to=profile,
                due_date=due_date,
                due_time=due_time,
                status=ChoreInstance.Status.INCOMPLETE,
                per_instance_reward_points=reward_points,
                requested_by=getattr(request, "active_profile", None),
            )
            created.append(instance)
            notification = notify(
                profile,
                type=Notification.Type.CHORE_REQUEST_ASSIGNED,
                title="New Chore Request",
                body=f"You have been asked to ‘{chore.name}.’",
                data={"chore_instance_id": str(instance.id), "chore_id": str(chore.id)},
                defer_push=True,
            )
            if notification is not None:
                pending_pushes.append(notification)
        send_expo_push_bulk(pending_pushes)

        if reward_points is not None:
            chore.default_request_points = reward_points
            chore.save(update_fields=["default_request_points"])

        return Response(ChoreInstanceSerializer(created, many=True).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="kid-request")
    @transaction.atomic
    def kid_request(self, request: Request, pk=None) -> Response:
        """Kid-initiated request: kid asks parent to approve a new on-request chore.

        Creates a PENDING_REQUEST instance with due_date today + chore complete-by-time.
        Parent finalizes via accept_request/decline_request on the instance.
        """
        chore = self.get_object()
        if chore.schedule_type != Chore.ScheduleType.ON_REQUEST:
            raise ValidationError("Chore is not an on_request chore.")
        serializer = KidChoreRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile_id = serializer.validated_data["profile_id"]
        profile = get_object_or_404(Profile, pk=profile_id, household=chore.household)
        _require_acting_is(request, profile)
        # Audit hardening (PR α-1 A4): refuse to file requests on behalf
        # of admin profiles. Until per-profile PIN-context tokens land in
        # a follow-up, this caps spoofing damage to kid↔kid impersonation
        # within the same household — admin role can't be acquired here.
        if profile.role != Profile.Role.MEMBER:
            raise ValidationError("Only member profiles can request chores.")

        active_statuses = [
            ChoreInstance.Status.INCOMPLETE,
            ChoreInstance.Status.UPCOMING,
            ChoreInstance.Status.AWAITING_APPROVAL,
            ChoreInstance.Status.PENDING_REQUEST,
        ]
        if chore.instances.filter(assigned_to=profile, status__in=active_statuses).exists():
            raise ValidationError("You already have an active request for this chore.")

        now = datetime.now(UTC)
        try:
            instance = ChoreInstance.objects.create(
                chore=chore,
                assigned_to=profile,
                due_date=now.date(),
                due_time=chore.complete_by_time,
                status=ChoreInstance.Status.PENDING_REQUEST,
                requested_by=profile,
            )
        except IntegrityError as exc:
            # Race against the .exists() check above, or against the new
            # unique_chore_instance_per_day constraint when a recurring
            # instance already exists for today. Either way the user has
            # an active row already.
            raise ValidationError("You already have an active request for this chore.") from exc
        notify_admins(
            chore.household,
            type=Notification.Type.CHORE_REQUEST_RECEIVED,
            title="New Chore Request",
            body=f"{profile.name} has requested to ‘{chore.name}.’",
            data={"chore_instance_id": str(instance.id), "chore_id": str(chore.id)},
        )
        return Response(ChoreInstanceSerializer(instance).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="generate-on-request")
    @transaction.atomic
    def generate_on_request(self, request: Request, pk=None) -> Response:
        """For an on_request chore, create one ChoreInstance per assignee on a given date."""
        chore = self.get_object()
        if chore.schedule_type != Chore.ScheduleType.ON_REQUEST:
            raise ValidationError("Chore is not an on_request chore.")
        serializer = GenerateOnRequestSerializer(data={"chore_id": chore.id, **request.data})
        serializer.is_valid(raise_exception=True)
        due_date = serializer.validated_data["due_date"]

        created = []
        for assignment in chore.assignments.all():
            # get_or_create rather than .create so a re-tap (or a race with
            # generate_instances_for_chore) returns the existing row
            # instead of raising IntegrityError on the new
            # unique_chore_instance_per_day constraint.
            instance, was_created = ChoreInstance.objects.get_or_create(
                chore=chore,
                assigned_to=assignment.profile,
                due_date=due_date,
                defaults={
                    "due_time": chore.complete_by_time,
                    "status": ChoreInstance.Status.INCOMPLETE,
                },
            )
            if was_created:
                assignment.times_assigned += 1
                assignment.last_assigned = datetime.now(UTC)
                assignment.save(update_fields=["times_assigned", "last_assigned"])
            created.append(instance)

        return Response(ChoreInstanceSerializer(created, many=True).data, status=status.HTTP_201_CREATED)


class GenerateInstancesView(APIView):
    """Self-healing trigger: generate ChoreInstances for the next 30 days
    across every active recurring chore in the requester's household.

    Used by the frontend when it detects no instances for today or beyond
    (i.e. the daily cron isn't running). `_household_for(request)` 404s
    if the requester isn't the household owner, which is the established
    admin gate in this codebase. Idempotent — generate_instances_for_chore
    skips per-(chore, profile, day) duplicates against existing rows.
    Per-chore failures are logged but don't break the rest of the loop.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        household = _household_for(request)

        start = date.today()
        end = date.today() + timedelta(days=30)

        chores = Chore.objects.filter(
            household=household,
            is_active=True,
            schedule_type=Chore.ScheduleType.RECURRING,
        )

        created_total = 0
        errors: list[str] = []

        for chore in chores:
            try:
                created, _ = generate_instances_for_chore(
                    chore=chore,
                    start_date=start,
                    end_date=end,
                )
                created_total += created
            except Exception as exc:  # noqa: BLE001 — best-effort per chore
                logger.error("Instance generation failed for chore %s: %s", chore.id, exc)
                errors.append(str(chore.id))

        return Response(
            {
                "created": created_total,
                "errors": errors,
                "start_date": str(start),
                "end_date": str(end),
            }
        )


def _require_due(instances) -> None:
    """D-5 / sweep S-30: a chore can't be completed before its day.

    The Chore Chart let a parent tap a dot four days ahead: the instance was
    auto-approved and the points credited now, irreversibly (approved is
    final). Every completion path refuses a due date after the household's
    local today; overdue and today's chores are unaffected. On-request
    chores are exempt: their due date is a deadline set by a parent ("by
    Friday"), and finishing early is the point.
    """
    if not instances:
        return
    today = household_now(instances[0].chore.household).date()
    early = [i for i in instances if i.due_date > today and i.chore.schedule_type != Chore.ScheduleType.ON_REQUEST]
    if early:
        raise ValidationError(f"Not due yet: {_chore_names(early)}. It can be completed on its day.")


def _require_own_instances(request, instances) -> None:
    """Sweep S-21: a member may only act on its OWN instances.

    Applies when the client names the acting profile (X-Acting-Profile) and it
    is a member. The installed app sends no acting profile, so the server
    cannot tell which kid is tapping and this is a no-op for it until the
    batch OTA — see acting_member().
    """
    acting = acting_member_for_user(request)
    if acting is None:
        return
    if any(str(i.assigned_to_id) != str(acting.id) for i in instances):
        raise PermissionDenied("You can only complete your own chores.")


def _require_acting_is(request, profile) -> None:
    """A member acting may only file/cancel requests as ITSELF (S-21 class)."""
    acting = acting_member_for_user(request)
    if acting is not None and str(acting.id) != str(profile.id):
        raise PermissionDenied("You can only do this for your own profile.")


class ChoreInstanceViewSet(viewsets.ModelViewSet):
    serializer_class = ChoreInstanceSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "patch", "delete", "head", "options", "post"]

    # Kids legitimately complete their own assigned chores. The corrective
    # transitions — mark_incomplete/unmark (undo a completion) and redo (after
    # rejection) — are PARENT actions: DATA_INTEGRITY #7 found them un-gated,
    # letting any household member self-promote a PENDING_REQUEST past the
    # parent-acceptance gate. Approve/reject/cancel/accept-request/
    # decline-request and the implicit update/destroy paths are admin-only too.
    _ADMIN_ACTIONS = {
        "update",
        "partial_update",
        "destroy",
        "approve",
        "reject",
        "cancel",
        "accept_request",
        "decline_request",
        # DATA_INTEGRITY #7: corrective parent actions — admin-gated so a kid
        # can't bypass parent acceptance or reopen a finalized instance.
        "mark_incomplete",
        "unmark",
        "redo",
        # PR-CATCHUP: bulk completion bypasses photo/checklist proof — the
        # parent's authority is the substitute, so the parent's token is
        # required.
        "bulk_complete",
        # CATCHUP-BATCH Part 3: batch approval credits points — parent token
        # required, exactly like approve(). (bulk_submit is deliberately NOT
        # here: it's the kid-facing batch and never credits.)
        "bulk_approve",
        # Member-authz hotfix audit: the app never creates instances directly
        # and this was login-only.
        "create",
    }

    def get_permissions(self):
        if self.action in self._ADMIN_ACTIONS:
            return [permission() for permission in (IsAuthenticated, IsAdminProfile, IsHouseholdEntitled)]
        return super().get_permissions()

    def get_queryset(self):
        if not self.request.user.is_authenticated:
            return ChoreInstance.objects.none()
        qs = (
            ChoreInstance.objects.filter(chore__household__owner=self.request.user)
            .select_related("chore", "assigned_to", "approved_by")
            # Serializer reads chore.checklist_items per row — prefetch it so the
            # list doesn't fire 1 query per instance (audited N+1).
            .prefetch_related("chore__checklist_items")
        )

        params = self.request.query_params
        if profile_id := params.get("profile"):
            qs = qs.filter(assigned_to_id=profile_id)
        if status_f := params.get("status"):
            qs = qs.filter(status=status_f)
        if start := params.get("start"):
            qs = qs.filter(due_date__gte=start)
        if end := params.get("end"):
            qs = qs.filter(due_date__lte=end)
        if due := params.get("due_date"):
            qs = qs.filter(due_date=due)
        return qs

    def _profile_in_household(self, profile_id):
        return get_object_or_404(Profile, pk=profile_id, household__owner=self.request.user)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def complete(self, request: Request, pk=None) -> Response:
        # PR-GUARD rider: lock the row for the transaction so two concurrent
        # completes can't both read a completable status before either
        # commits — the second waits on the lock, re-reads, and the status
        # guard below rejects it. get_object() first for authz scoping.
        instance = self.get_object()
        instance = ChoreInstance.objects.select_for_update().get(pk=instance.pk)
        _require_own_instances(request, [instance])
        _require_due([instance])
        # PR-GUARD: the credit pipeline has no idempotency (unconditional
        # transaction creates + F() balance increments), so re-entering
        # complete() on an already-completed instance double-credits.
        # Mirror approve()'s status validation.
        if instance.status not in (
            ChoreInstance.Status.UPCOMING,
            ChoreInstance.Status.INCOMPLETE,
            ChoreInstance.Status.REJECTED,
        ):
            raise ValidationError("Only upcoming/incomplete/rejected instances can be completed.")
        serializer = CompleteInstanceSerializer(
            data=request.data,
            # PR-SEC-1: validate_photos scopes keys to this household.
            context={"household_id": instance.chore.household_id},
        )
        serializer.is_valid(raise_exception=True)
        # PR-CATCHUP (photo option (b) flip side): proof requirements are now
        # enforced server-side, not just by the client gate. The bulk catch-up
        # endpoint is exempt by construction — it runs under admin authz and
        # the parent's catch-up + approval substitutes for proof.
        if instance.chore.requires_photo and not serializer.validated_data["photos"]:
            raise ValidationError("This chore requires photo proof to complete.")
        required_items = {str(i) for i in instance.chore.checklist_items.values_list("id", flat=True)}
        if required_items:
            done = {str(k) for k, v in serializer.validated_data["checklist_completed"].items() if v}
            if not required_items <= done:
                raise ValidationError("All checklist items must be completed.")
        now = datetime.now(UTC)
        instance.checklist_completed = serializer.validated_data["checklist_completed"]
        instance.photos = serializer.validated_data["photos"]
        instance.completed_at = now
        if instance.chore.requires_approval:
            instance.status = ChoreInstance.Status.AWAITING_APPROVAL
            instance.save()
            notify_admins(
                instance.chore.household,
                type=Notification.Type.CHORE_PENDING,
                title="Chore Awaiting Approval",
                body=f'{instance.assigned_to.name} completed "{instance.chore.name}" and needs your approval.',
                data={"chore_instance_id": str(instance.id)},
                dedupe_key=f"chore_instance:{instance.id}:pending",
            )
        else:
            # PR-INTEGRITY: the credit block runs in a savepoint so the DB
            # unique constraints (one chore credit per instance, ever) can be
            # translated to a clean 400 — the outer atomic then rolls the
            # whole request back. With the status guard + row lock this
            # should never fire; it is the declarative backstop for any
            # future re-entry path.
            try:
                with transaction.atomic():
                    summary = _credit_completion(instance, now)
            except IntegrityError:
                raise ValidationError("This chore has already been credited.") from None
            _notify_progress(instance.assigned_to, instance.chore, summary)
        return Response(ChoreInstanceSerializer(instance).data)

    @action(detail=False, methods=["post"], url_path="bulk-complete")
    @transaction.atomic
    def bulk_complete(self, request: Request) -> Response:
        """PR-CATCHUP: mark a batch of missed instances complete in one
        atomic, admin-authorized request (the OverdueGroupCard catch-up).

        CATCHUP-BATCH (Bryson option d): parent-initiated catch-up is
        implicit approval — EVERY instance direct-credits via
        _credit_completion, approval-required or not. No AWAITING_APPROVAL
        rows are created and the approver-XP bonus never fires (it lives
        only in approve()). Photo/checklist-required instances are INCLUDED
        with no proof — photo option (b): the parent's catch-up substitutes
        for it. The UR #6 latest-due-only POINTS guard is inside
        _credit_completion, so a backlog still credits points on the
        latest-due sibling only. `queued` stays in the response for client
        compat and is always 0 on this path.

        Pushes: ONE admin summary (record for co-parents) + ONE summary to
        each credited kid — never a per-instance CHORE_APPROVED fan-out (N
        pushes per catch-up was the spam this endpoint exists to avoid).
        """
        serializer = BulkCompleteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ids = serializer.validated_data["instance_ids"]
        instances = list(
            ChoreInstance.objects.select_for_update(of=("self",))
            .select_related("chore", "assigned_to")
            .filter(id__in=ids, chore__household__owner=request.user)
        )
        if len(instances) != len(set(ids)):
            raise ValidationError("One or more instances were not found in your household.")
        _require_due(instances)
        completable = (
            ChoreInstance.Status.UPCOMING,
            ChoreInstance.Status.INCOMPLETE,
            ChoreInstance.Status.REJECTED,
            # Catch-up revision (Bryson #2, parent popup): an earlier sibling
            # the kid already submitted may sit AWAITING_APPROVAL — parent
            # catch-up is implicit approval (option d), so crediting it here
            # is the same decision approve() would make. APPROVED stays
            # blocked: the finality guard is untouched.
            ChoreInstance.Status.AWAITING_APPROVAL,
        )
        blocked = [i for i in instances if i.status not in completable]
        if blocked:
            # All-or-nothing: a stale popup (e.g. an instance approved from
            # another device) fails the whole batch rather than silently
            # completing a subset.
            raise ValidationError(f"Already finished: {_chore_names(blocked)}. Pull down to refresh.")
        now = datetime.now(UTC)
        try:
            with transaction.atomic():
                for instance in instances:
                    # Preserve the kid's submission time on awaiting rows;
                    # never-completed rows get stamped now.
                    if instance.completed_at is None:
                        instance.completed_at = now
                    _credit_completion(instance, now)
        except IntegrityError:
            raise ValidationError("One of these chores has already been credited.") from None

        kid_names = sorted({i.assigned_to.name for i in instances})
        chore_names = sorted({i.chore.name for i in instances})
        notify_admins(
            instances[0].chore.household,
            type=Notification.Type.CHORE_PENDING,
            title="Missed Chores Caught Up",
            body=f'{", ".join(kid_names)} caught up on "{", ".join(chore_names)}" - {len(instances)} missed.',
            data={"catch_up": True, "credited": len(instances), "queued": 0},
        )
        # ONE summary per kid: the direct-credit path sends no per-instance
        # CHORE_APPROVED pushes, so this is the kid's only signal that a
        # parent cleared their backlog. xp_awarded carries the effective
        # POINTS figure (UR #6 gotcha: points, not XP).
        by_kid: dict[str, list[ChoreInstance]] = {}
        for instance in instances:
            by_kid.setdefault(instance.assigned_to_id, []).append(instance)
        for kid_instances in by_kid.values():
            points = sum(i.xp_awarded for i in kid_instances)
            kid_chores = sorted({i.chore.name for i in kid_instances})
            body = f'A parent marked {len(kid_instances)} missed "{", ".join(kid_chores)}" complete.'
            if points:
                body += f" You earned {points} pts."
            notify(
                kid_instances[0].assigned_to,
                type=Notification.Type.CHORE_APPROVED,
                title="Chores Caught Up",
                body=body,
                data={"catch_up": True, "credited": len(kid_instances)},
            )
        return Response(
            {
                "credited": len(instances),
                "queued": 0,
                "instances": ChoreInstanceSerializer(instances, many=True).data,
            }
        )

    @action(detail=False, methods=["post"], url_path="bulk-submit")
    @transaction.atomic
    def bulk_submit(self, request: Request) -> Response:
        """CATCHUP-BATCH Part 2: kid "mark all done" — batch missed
        instances in one request, split on requires_approval.

        Deliberately NOT the parent endpoint: no admin token required (same
        authz as complete() — household-scoped queryset). Catch-up revision
        (Bryson #2): the batch now mirrors the per-instance complete()
        routing — approval-required chores route to AWAITING_APPROVAL
        (credit happens later in approve()/bulk_approve()); NO-approval
        chores direct-credit via _credit_completion, exactly as a kid
        completing them one at a time already does. This deliberately
        REVERSES the #468 "everything awaits approval" safeguard for
        no-approval chores — an authz posture change per Bryson's explicit
        intent, bringing batch parity with the single-instance path. Groups
        are per-chore client-side, so a real batch is never mixed; mixed ids
        still split cleanly here.

        Proof enforcement — option (b), unchanged: instances whose chore
        requires a photo or has a checklist are REJECTED here (400,
        all-or-nothing) and must go through the per-instance complete()
        flow, which validates proof server-side. Pushes: ONE summary
        CHORE_PENDING push to the parents per routing bucket (a queued
        "needs your approval" and/or a credited "caught up" record), never
        per-instance; the kid initiated the batch, so no kid push.
        """
        serializer = BulkCompleteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ids = serializer.validated_data["instance_ids"]
        instances = list(
            ChoreInstance.objects.select_for_update(of=("self",))
            .select_related("chore", "assigned_to")
            .filter(id__in=ids, chore__household__owner=request.user)
        )
        if len(instances) != len(set(ids)):
            raise ValidationError("One or more instances were not found in your household.")
        _require_own_instances(request, instances)
        _require_due(instances)
        completable = (
            ChoreInstance.Status.UPCOMING,
            ChoreInstance.Status.INCOMPLETE,
            ChoreInstance.Status.REJECTED,
        )
        blocked = [i for i in instances if i.status not in completable]
        if blocked:
            raise ValidationError(
                f"Already done or waiting for a parent: {_chore_names(blocked)}. Pull down to refresh."
            )
        needs_proof = [i for i in instances if i.chore.requires_photo or i.chore.checklist_items.exists()]
        if needs_proof:
            # Singular/plural split: the one-chore case is by far the common
            # one (a kid with a single overdue photo chore in the group), and
            # "Dishes, Bins needs a photo" reads as broken copy.
            names = _chore_names(needs_proof)
            raise ValidationError(
                f"{names} needs a photo or checklist, so open it and mark it done there."
                if len({i.chore.name for i in needs_proof}) == 1
                else f"These need a photo or checklist, so open each one to mark it done: {names}."
            )
        now = datetime.now(UTC)
        queued = [i for i in instances if i.chore.requires_approval]
        credited = [i for i in instances if not i.chore.requires_approval]
        try:
            with transaction.atomic():
                for instance in queued:
                    instance.completed_at = now
                    instance.status = ChoreInstance.Status.AWAITING_APPROVAL
                    instance.save()
                for instance in credited:
                    instance.completed_at = now
                    _credit_completion(instance, now)
        except IntegrityError:
            raise ValidationError("One of these chores has already been credited.") from None

        if queued:
            kid_names = sorted({i.assigned_to.name for i in queued})
            chore_names = sorted({i.chore.name for i in queued})
            notify_admins(
                instances[0].chore.household,
                type=Notification.Type.CHORE_PENDING,
                title="Chores Awaiting Approval",
                body=(
                    f"{', '.join(kid_names)} marked {len(queued)} missed "
                    f'"{", ".join(chore_names)}" done and needs your approval.'
                ),
                data={"catch_up": True, "queued": len(queued)},
            )
        if credited:
            # Record push for the parents (mirrors bulk_complete's admin
            # summary): the kid self-credited a no-approval backlog, so this
            # is the parents' only signal. The kid gets no push — they tapped
            # the button and the toast covers it.
            kid_names = sorted({i.assigned_to.name for i in credited})
            chore_names = sorted({i.chore.name for i in credited})
            notify_admins(
                instances[0].chore.household,
                type=Notification.Type.CHORE_PENDING,
                title="Missed Chores Caught Up",
                body=(
                    f'{", ".join(kid_names)} caught up on "{", ".join(chore_names)}" '
                    f"- {len(credited)} missed (no approval needed)."
                ),
                data={"catch_up": True, "credited": len(credited)},
            )
        return Response(
            {
                "queued": len(queued),
                "credited": len(credited),
                "instances": ChoreInstanceSerializer(instances, many=True).data,
            }
        )

    @action(detail=False, methods=["post"], url_path="bulk-approve")
    @transaction.atomic
    def bulk_approve(self, request: Request) -> Response:
        """CATCHUP-BATCH Part 3: parent "Approve all N" — approve a batch of
        awaiting siblings in one admin-authorized request.

        Each instance runs approve()'s exact credit block (status guard,
        UR #6 latest-due-only points via _effective_reward_points, XP under
        the same guard per catch-up revision Bryson #2, streak, ledger row)
        inside a PER-INSTANCE savepoint: a stale row
        (approved from another device) or constraint hit fails that instance
        alone and the rest still process — the server-side analogue of the
        Promise.allSettled convention. Two batch-specific deviations from
        approve():
        - Approver XP: +5 ONCE per batch (not N×5), only when at least one
          instance credited someone other than the approver.
        - Pushes: ONE CHORE_APPROVED summary per kid, not N; badge pushes
          fire per tier actually crossed and level-up once per kid (highest
          level reached in the batch).
        """
        serializer = BulkApproveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ids = serializer.validated_data["instance_ids"]
        approver = None
        if approver_id := serializer.validated_data.get("approver_profile_id"):
            approver = self._profile_in_household(approver_id)
            if not approver.is_admin:
                raise PermissionDenied("Only admin profiles can approve chores.")
        instances = list(
            ChoreInstance.objects.select_for_update(of=("self",))
            .select_related("chore", "assigned_to")
            .filter(id__in=ids, chore__household__owner=request.user)
        )
        if len(instances) != len(set(ids)):
            raise ValidationError("One or more instances were not found in your household.")
        now = datetime.now(UTC)
        approved: list[tuple[ChoreInstance, dict]] = []
        failed: list[dict[str, str]] = []
        for instance in instances:
            if instance.status not in (
                ChoreInstance.Status.AWAITING_APPROVAL,
                ChoreInstance.Status.REJECTED,
            ):
                # Same sentence as approve()'s guard, kept in step with it —
                # the batch reports per-instance details the client may yet
                # surface (today it only counts the split).
                failed.append(
                    {
                        "id": str(instance.id),
                        "detail": "This chore is no longer awaiting approval — it may already have been approved.",
                    }
                )
                continue
            try:
                with transaction.atomic():
                    # UR #6 / Bryson #2: latest-due-only POINTS guard.
                    points = _effective_reward_points(instance, now)
                    # XP engine: per-completion XP is 0 — see _credit_completion.
                    xp = 0
                    instance.status = ChoreInstance.Status.APPROVED
                    instance.approved_at = now
                    instance.approved_by = approver
                    instance.xp_awarded = points
                    instance.save()
                    Profile.objects.filter(pk=instance.assigned_to_id).update(
                        points_balance=F("points_balance") + points,
                        total_xp=F("total_xp") + xp,
                    )
                    profile = Profile.objects.get(pk=instance.assigned_to_id)
                    summary = award_for_chore_completion(
                        profile,
                        instance.chore,
                        xp,
                        completion_date=now.date(),
                        reference_id=instance.id,
                    )
                    instance.current_streak = summary["current_streak"]
                    instance.save(update_fields=["current_streak"])
                    _log_chore_reward(profile, instance.chore, instance, points)
            except IntegrityError:
                failed.append({"id": str(instance.id), "detail": "This chore has already been credited."})
                continue
            approved.append((instance, summary))

        # Approver XP removed — see the APPROVER_XP_BONUS note above.

        # PERF: ONE batched Expo publish for the whole batch, not one HTTPS
        # round-trip per notification.
        #
        # This is the only push site whose COUNT is unbounded: it scales with
        # kids × badge tiers crossed, so a 3-kid catch-up can be ~15 sequential
        # sends. #702 moved them off the transaction (no more row locks held
        # across Expo) but on_commit callbacks still run inside the request, and
        # PUSH_TIMEOUT bounds each CALL, not the aggregate — 15 × the 10s read
        # budget is ~150s against Heroku's 30s router. Batching collapses that
        # to a single call (~13s worst case), which is what actually fits.
        #
        # ★ Transport change only. send_expo_push_bulk emits one PushMessage per
        # (notification × active token), so a kid receives the SAME banners with
        # the same titles, bodies, data payloads and order — same token filter,
        # same adult-only gating, same malformed-token and DeviceNotRegistered
        # handling, and _persist_tickets still runs so poll_push_receipts keeps
        # its receipt trail. Nothing is merged and nothing is dropped. The one
        # accepted difference is granularity: a transport failure now loses the
        # whole batch rather than some of it. These notifications carry no
        # dedupe_key, so there is no retry channel either way (keyless rows are
        # kept regardless of delivery) — a mid-batch failure already lost those
        # pushes silently. See docs/sweeps/PUSH_INSIDE_TRANSACTION_RECON.md.
        pending_pushes: list[Notification] = []

        def _queue(notification: Notification | None) -> None:
            # notify() returns None when the recipient has notifications off;
            # those rows do not exist and must never reach the batch. Mirrors
            # request_assignments' `if notification is not None` filter.
            if notification is not None:
                pending_pushes.append(notification)

        by_kid: dict[str, list[tuple[ChoreInstance, dict]]] = {}
        for instance, summary in approved:
            by_kid.setdefault(instance.assigned_to_id, []).append((instance, summary))
        for kid_id, kid_results in by_kid.items():
            profile = Profile.objects.get(pk=kid_id)
            points = sum(i.xp_awarded for i, _ in kid_results)
            kid_chores = sorted({i.chore.name for i, _ in kid_results})
            body = f'{len(kid_results)} "{", ".join(kid_chores)}" have been approved.'
            if points:
                body += f" You earned {points} pts."
            _queue(
                notify(
                    profile,
                    type=Notification.Type.CHORE_APPROVED,
                    title="Chores Approved",
                    body=body,
                    data={"catch_up": True, "approved": len(kid_results)},
                    defer_push=True,
                )
            )
            for instance, summary in kid_results:
                if summary.get("tier_reached"):
                    _queue(
                        notify(
                            profile,
                            type=Notification.Type.BADGE_EARNED,
                            title="New Badge",
                            body=(
                                f"You have earned a {tier_name(summary['tier_reached'])} "
                                f"badge for ‘{instance.chore.name}.’"
                            ),
                            data={"chore_id": str(instance.chore.id), "tier": summary["tier_reached"]},
                            defer_push=True,
                        )
                    )
            top_level = max((s["new_level"] for _, s in kid_results if s.get("level_up")), default=None)
            if top_level is not None:
                _queue(
                    notify(
                        profile,
                        type=Notification.Type.LEVEL_UP,
                        title="Level Up",
                        body=f"You have reached level {top_level}.",
                        data={"level": top_level},
                        defer_push=True,
                    )
                )

        # ★ on_commit HERE, explicitly — this is NOT redundant with #702.
        # `defer_push=True` returns from notify() BEFORE notify()'s own
        # on_commit block, so delivery for deferred rows is entirely this
        # caller's responsibility (the helper's docstring says so). Calling
        # send_expo_push_bulk inline would put a blocking HTTPS call straight
        # back inside @transaction.atomic — with this batch's
        # select_for_update locks held — undoing #702 on the single worst path
        # in the codebase. request_assignments needs no wrapper because it is
        # not atomic; this action is.
        #
        # The list is fully populated before the callback runs, so capturing it
        # is correct. send_expo_push_bulk swallows its own failures (push is
        # best-effort; the Notification rows are the source of truth), which is
        # required of an on_commit callback — it runs outside the view's
        # exception handling and must never raise.
        transaction.on_commit(lambda: send_expo_push_bulk(pending_pushes))

        return Response(
            {
                "approved": ChoreInstanceSerializer([i for i, _ in approved], many=True).data,
                "failed": failed,
            }
        )

    @action(detail=True, methods=["post"], url_path="mark-incomplete")
    def mark_incomplete(self, request: Request, pk=None) -> Response:
        instance = self.get_object()
        # PR-INTEGRITY: approved-is-final. Unmark performs no clawback, so
        # unmarking a credited instance re-armed a second credit cycle.
        # Corrections to an approved chore go through a manual points
        # adjustment, never by reopening the instance.
        if instance.status == ChoreInstance.Status.APPROVED:
            raise ValidationError(
                "Approved chores are final. Use a manual points adjustment to correct a mistaken approval."
            )
        instance.status = ChoreInstance.Status.INCOMPLETE
        instance.completed_at = None
        instance.approved_at = None
        instance.approved_by = None
        instance.xp_awarded = 0
        instance.rejection_feedback = ""
        instance.save()
        return Response(ChoreInstanceSerializer(instance).data)

    @action(detail=True, methods=["post"])
    def unmark(self, request: Request, pk=None) -> Response:
        return self.mark_incomplete(request, pk)

    @action(detail=True, methods=["post"])
    def redo(self, request: Request, pk=None) -> Response:
        instance = self.get_object()
        # DATA_INTEGRITY #7: redo resets a REJECTED instance back to INCOMPLETE
        # (its documented purpose). It must NOT reopen an APPROVED, already-
        # credited instance — unlike mark_incomplete it clears no credit fields,
        # so reopening would leave a stuck row with stale approved_at/xp_awarded
        # that a re-complete then trips the once-per-instance constraint on.
        # Approved-is-final: corrections go through a manual points adjustment.
        if instance.status == ChoreInstance.Status.APPROVED:
            raise ValidationError(
                "Approved chores are final. Use a manual points adjustment to correct a mistaken approval."
            )
        instance.status = ChoreInstance.Status.INCOMPLETE
        instance.rejection_feedback = ""
        instance.save()
        return Response(ChoreInstanceSerializer(instance).data)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def approve(self, request: Request, pk=None) -> Response:
        # PR-GUARD rider: row lock — see complete(). Two concurrent approves
        # (or an approve racing a re-complete) must serialize so the credit
        # block runs at most once per status transition.
        instance = self.get_object()
        instance = ChoreInstance.objects.select_for_update().get(pk=instance.pk)
        if instance.status not in (
            ChoreInstance.Status.AWAITING_APPROVAL,
            ChoreInstance.Status.REJECTED,
        ):
            # ERROR_MESSAGE_SWEEP follow-up: #672 rewrote the neighbouring
            # bulk-complete stale-row error into user copy and missed this one,
            # which a parent DOES see (approvals popup → "Could not approve:
            # <detail>"). Deliberately no "pull down to refresh" tail like the
            # sibling's — neither approvals list has a RefreshControl, so that
            # would name a gesture the screen does not support. It also cannot
            # promise the client will re-sync: that fix ships in the mobile
            # binary, not this deploy.
            raise ValidationError("This chore is no longer awaiting approval — it may already have been approved.")
        approver_id = request.data.get("approver_profile_id")
        approver = None
        if approver_id:
            approver = self._profile_in_household(approver_id)
            if not approver.is_admin:
                raise PermissionDenied("Only admin profiles can approve chores.")
        now = datetime.now(UTC)
        # PR-INTEGRITY: savepoint + IntegrityError -> 400, mirroring
        # complete(). The unique constraints are the race-proof backstop;
        # see complete() for the full rationale.
        try:
            with transaction.atomic():
                # UR #6: latest-due-only POINTS — approving a backlog credits
                # points only on the latest-due instance.
                points = _effective_reward_points(instance, now)
                # XP engine: per-completion XP is 0 — see _credit_completion.
                xp = 0
                instance.status = ChoreInstance.Status.APPROVED
                instance.approved_at = now
                instance.approved_by = approver
                instance.xp_awarded = points
                instance.save()
                # Atomic SQL UPDATE — see complete() for rationale.
                Profile.objects.filter(pk=instance.assigned_to_id).update(
                    points_balance=F("points_balance") + points,
                    total_xp=F("total_xp") + xp,
                )
                # Approver XP removed — see the APPROVER_XP_BONUS note above.
                # Refetch for award_for_chore_completion's level computation.
                profile = Profile.objects.get(pk=instance.assigned_to_id)
                summary = award_for_chore_completion(
                    profile,
                    instance.chore,
                    xp,
                    completion_date=now.date(),
                    reference_id=instance.id,
                )
                instance.current_streak = summary["current_streak"]
                instance.save(update_fields=["current_streak"])
                _log_chore_reward(profile, instance.chore, instance, points)
        except IntegrityError:
            raise ValidationError("This chore has already been credited.") from None
        # Bryson copy overhaul: split on points. Most chores are 0 pts now
        # (paid-chore re-default), so they take the no-points line.
        if instance.xp_awarded:
            approved_body = f'"{instance.chore.name}" has been approved. You earned {instance.xp_awarded} pts.'
        else:
            approved_body = f'"{instance.chore.name}" has been approved.'
        notify(
            profile,
            type=Notification.Type.CHORE_APPROVED,
            title="Chore Approved",
            body=approved_body,
            data={"chore_instance_id": str(instance.id)},
            dedupe_key=f"chore_instance:{instance.id}:approved",
        )
        if summary.get("tier_reached"):
            notify(
                profile,
                type=Notification.Type.BADGE_EARNED,
                title="New Badge",
                body=(f"You have earned a {tier_name(summary['tier_reached'])} badge for ‘{instance.chore.name}.’"),
                data={"chore_id": str(instance.chore.id), "tier": summary["tier_reached"]},
            )
        if summary.get("level_up"):
            notify(
                profile,
                type=Notification.Type.LEVEL_UP,
                title="Level Up",
                body=f"You have reached level {summary['new_level']}.",
                data={"level": summary["new_level"]},
            )
        return Response(ChoreInstanceSerializer(instance).data)

    @action(detail=True, methods=["post"])
    def cancel(self, request: Request, pk=None) -> Response:
        """Cancel an on-request chore instance without rewarding the user.

        Allowed on any non-finalized instance (not approved). Deletes the instance entirely.
        """
        instance = self.get_object()
        if instance.status == ChoreInstance.Status.APPROVED:
            raise ValidationError("Approved instances cannot be cancelled.")
        chore_id = str(instance.chore_id)
        instance_id = str(instance.id)
        instance.delete()
        return Response(
            {"cancelled": True, "chore_id": chore_id, "chore_instance_id": instance_id},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="self-cancel")
    def self_cancel(self, request: Request, pk=None) -> Response:
        """Kid-initiated cancel of their own PENDING_REQUEST instance.

        Deliberately NOT in ``_ADMIN_ACTIONS`` — admin verification is replaced
        by the three explicit checks below, modelled on the existing
        ``kid_request`` pattern (see ``ChoreViewSet.kid_request``):

        1. ``profile_id`` (from body) belongs to the instance's household.
        2. ``instance.assigned_to`` matches that profile — caller is
           cancelling their OWN request, not someone else's.
        3. ``instance.status == PENDING_REQUEST`` — once parent has accepted
           (or kid has started doing) the chore, only an admin cancel applies.

        Known limitation (matches ``kid_request``): within a household, any
        kid could pass another kid's ``profile_id`` to cancel that kid's
        pending request. Cross-household + role-escalation attempts are
        blocked. Per-profile PIN-context tokens are a separate follow-up.
        """
        instance = self.get_object()
        serializer = SelfCancelInstanceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile_id = serializer.validated_data["profile_id"]
        profile = get_object_or_404(Profile, pk=profile_id, household=instance.chore.household)
        _require_acting_is(request, profile)
        if str(instance.assigned_to_id) != str(profile.id):
            raise PermissionDenied("You can only cancel your own requests.")
        if instance.status != ChoreInstance.Status.PENDING_REQUEST:
            raise ValidationError("This request can no longer be cancelled.")
        chore_id = str(instance.chore_id)
        instance_id = str(instance.id)
        instance.delete()
        return Response(
            {"cancelled": True, "chore_id": chore_id, "chore_instance_id": instance_id},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="accept-request")
    def accept_request(self, request: Request, pk=None) -> Response:
        """Parent accepts a kid-initiated chore request. Moves PENDING_REQUEST → INCOMPLETE."""
        instance = self.get_object()
        if instance.status != ChoreInstance.Status.PENDING_REQUEST:
            raise ValidationError("Only pending_request instances can be accepted.")
        reward_points = request.data.get("reward_points")
        if reward_points is not None:
            try:
                reward_points = int(reward_points)
            except (TypeError, ValueError) as e:
                raise ValidationError({"reward_points": "Must be an integer."}) from e
            instance.per_instance_reward_points = reward_points
            instance.chore.default_request_points = reward_points
            instance.chore.save(update_fields=["default_request_points"])
        instance.status = ChoreInstance.Status.INCOMPLETE
        instance.save(update_fields=["status", "per_instance_reward_points"])
        notify(
            instance.assigned_to,
            type=Notification.Type.CHORE_REQUEST_ACCEPTED,
            title="Request Accepted",
            body=f"You have been assigned to ‘{instance.chore.name}.’",
            data={"chore_instance_id": str(instance.id)},
        )
        return Response(ChoreInstanceSerializer(instance).data)

    @action(detail=True, methods=["post"], url_path="decline-request")
    def decline_request(self, request: Request, pk=None) -> Response:
        """Parent declines a kid-initiated chore request. Deletes the instance."""
        instance = self.get_object()
        if instance.status != ChoreInstance.Status.PENDING_REQUEST:
            raise ValidationError("Only pending_request instances can be declined.")
        profile = instance.assigned_to
        chore_name = instance.chore.name
        feedback = request.data.get("feedback", "")
        instance.delete()
        # Bryson copy overhaul: split on note, mirroring Chore Needs Redo —
        # no-note keeps the bare sentence, with-note appends the parent's reason.
        if feedback:
            declined_body = f'Your request to "{chore_name}" was declined. {feedback}'
        else:
            declined_body = f'Your request to "{chore_name}" was declined.'
        notify(
            profile,
            type=Notification.Type.CHORE_REQUEST_DECLINED,
            title="Request Declined",
            body=declined_body,
            data={"chore_name": chore_name},
        )
        return Response({"declined": True}, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"])
    def reject(self, request: Request, pk=None) -> Response:
        instance = self.get_object()
        # PR-INTEGRITY: reject() never had a status guard — any status could
        # be rejected, including APPROVED (which, with no clawback, re-armed
        # a second credit cycle). Approved-is-final: only awaiting instances
        # are rejectable, mirroring approve()'s validation.
        if instance.status != ChoreInstance.Status.AWAITING_APPROVAL:
            # Same staleness sentence as approve()'s guard above, with the noun
            # following the action — "no longer awaiting approval" reads wrong
            # under a Reject button. Approve and Reject sit side by side in the
            # one popup and refuse on the SAME condition, so they must not
            # describe it in two different registers. The finality guidance is
            # kept: it is the only place that tells a parent what to do instead.
            raise ValidationError(
                "This chore is no longer awaiting review — it may already have been approved. "
                "Approved chores are final; use a manual points adjustment to correct one."
            )
        serializer = RejectInstanceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        instance.status = ChoreInstance.Status.REJECTED
        instance.rejection_feedback = serializer.validated_data.get("feedback", "")
        instance.save()
        # Bryson copy overhaul: split on note (parent's rejection feedback).
        if instance.rejection_feedback:
            rejected_body = f'"{instance.chore.name}" was rejected. {instance.rejection_feedback}'
        else:
            # Notif refresh (v2): no-note redo gains a "Please try again." nudge.
            rejected_body = f'"{instance.chore.name}" was rejected. Please try again.'
        notify(
            instance.assigned_to,
            type=Notification.Type.CHORE_REJECTED,
            title="Redo Requested",
            body=rejected_body,
            data={"chore_instance_id": str(instance.id)},
            dedupe_key=f"chore_instance:{instance.id}:rejected",
        )
        return Response(ChoreInstanceSerializer(instance).data)
