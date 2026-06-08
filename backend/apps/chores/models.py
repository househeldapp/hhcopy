from __future__ import annotations

import uuid
from datetime import date
from typing import TYPE_CHECKING

from django.db import models
from django.utils import timezone


class Chore(models.Model):
    if TYPE_CHECKING:
        # Optional per-chore signals annotated by ChoreViewSet.get_queryset and
        # consumed by status_summary (the N+1 fix). Absent on un-annotated
        # instances — status_summary guards with hasattr before reading them.
        _next_upcoming_due: date | None
        _latest_active_due: date | None

    class ScheduleType(models.TextChoices):
        RECURRING = "recurring", "Recurring"
        ON_REQUEST = "on_request", "On Request"

    class RecurrencePattern(models.TextChoices):
        DAILY = "daily", "Daily"
        WEEKLY = "weekly", "Weekly"
        MONTHLY = "monthly", "Monthly"
        CUSTOM = "custom", "Custom"

    class ReminderInterval(models.TextChoices):
        DAILY = "daily", "Daily"
        WEEKLY = "weekly", "Weekly"
        BIWEEKLY = "biweekly", "Bi-Weekly"
        MONTHLY = "monthly", "Monthly"
        NEVER = "never", "Never"

    class EffortLevel(models.IntegerChoices):
        LOW = 1, "Low"
        MEDIUM = 2, "Medium"
        HIGH = 3, "High"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    household = models.ForeignKey("users.Household", on_delete=models.CASCADE, related_name="chores")

    name = models.CharField(max_length=100)
    description = models.TextField(blank=True, default="")
    icon = models.CharField(max_length=16, blank=True, default="")
    effort_level = models.IntegerField(choices=EffortLevel.choices, default=EffortLevel.MEDIUM)
    reward_points = models.PositiveIntegerField(default=10)
    default_request_points = models.PositiveIntegerField(default=0)

    requires_photo = models.BooleanField(default=False)
    requires_approval = models.BooleanField(default=True)

    schedule_type = models.CharField(max_length=16, choices=ScheduleType.choices, default=ScheduleType.RECURRING)
    recurrence_pattern = models.CharField(max_length=16, choices=RecurrencePattern.choices, blank=True, default="")
    recurrence_days = models.JSONField(default=list, blank=True)
    monthly_days = models.JSONField(default=list, blank=True)
    monthly_rules = models.JSONField(default=list, blank=True)
    recurrence_interval = models.PositiveIntegerField(default=1)

    # δ-3 #11: start_date is the earliest date the chore can generate an
    # instance. Defaults to today on create; backfilled to created_at::date
    # for pre-existing chores via the migration. The generator skips dates
    # before start_date even if the pattern would otherwise match.
    start_date = models.DateField(null=True, blank=True)
    # δ-3 #11: when True, the generator skips this chore entirely. Pairs
    # with the "Never" pill in the schedule UI — on_request chores get
    # this set to True by default in the create flow so they don't fire
    # auto-recurring instances, while still allowing on-demand kid_request
    # generation through the same model.
    never_recur = models.BooleanField(default=False)

    complete_by_time = models.TimeField(default="23:59")
    one_time_date = models.DateField(null=True, blank=True)

    # On-request reminder cadence — how often to nudge admins that this
    # on-request chore is available to be requested. Stored on every Chore
    # but only acted on when schedule_type == ON_REQUEST. The auto-trigger
    # scheduler is a separate architectural follow-up (see notifications/
    # services.py::create_on_request_reminders).
    reminder_interval = models.CharField(
        max_length=16,
        choices=ReminderInterval.choices,
        default=ReminderInterval.WEEKLY,
    )
    last_on_request_reminder = models.DateTimeField(null=True, blank=True)

    room = models.CharField(max_length=50, blank=True, default="")
    category = models.CharField(max_length=50, blank=True, default="")

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "chores"
        ordering = ["name"]
        constraints = [
            # Active chores must have a unique name per household. Inactive
            # (deactivated) rows are allowed to share names so historical
            # dupes that were deactivated by the 0004 dedup migration don't
            # block the constraint.
            models.UniqueConstraint(
                fields=["household", "name"],
                condition=models.Q(is_active=True),
                name="unique_active_chore_name_per_household",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.household.name})"

    @property
    def status_summary(self) -> dict | None:
        """Bryson #1 status text — chore-level 3-state surface.

        Returns one of:
          {state: 'upcoming',         days_to_due: int}                    # State C
          {state: 'assigned',         assignee_names: list[str]}           # State A
          {state: 'needs_assignment', days_overdue: int}                   # State B

        On-request chores return None — they use the per-instance countdown
        rendering in the existing chore card meta row, not this 3-state
        logic (per Bryson scope clarification).

        Priority order is C → A → B: an upcoming instance always wins
        ("Due Today" beats "Assigned"). When no future instance exists,
        having assignees wins ("Assigned" beats "Needs Assignment"). When
        neither future instance nor assignees exist, the chore is overdue
        and needs assignment.

        "Days overdue" counts from the latest active instance's due_date,
        falling back to created_at.date() for chores that have never
        generated an instance.
        """
        if self.schedule_type == self.ScheduleType.ON_REQUEST:
            return None

        today = timezone.now().date()

        # Prefer the queryset-annotated date signals (set by
        # ChoreViewSet.get_queryset) to avoid per-chore queries on the list
        # endpoint. Fall back to live queries when the property is accessed on
        # a non-annotated instance (retrieve, admin, shell) so it stays correct
        # standalone.
        # hasattr distinguishes "annotated" from a legitimately-None annotated
        # value (a chore with no instances).
        if hasattr(self, "_next_upcoming_due"):
            next_upcoming_due = self._next_upcoming_due
            latest_active_due = self._latest_active_due
        else:
            next_upcoming_due = (
                self.instances.filter(due_date__gte=today)
                .exclude(status=ChoreInstance.Status.APPROVED)
                .order_by("due_date")
                .values_list("due_date", flat=True)
                .first()
            )
            latest_active_due = (
                self.instances.exclude(status=ChoreInstance.Status.APPROVED)
                .order_by("-due_date")
                .values_list("due_date", flat=True)
                .first()
            )

        if next_upcoming_due:
            return {
                "state": "upcoming",
                "days_to_due": (next_upcoming_due - today).days,
            }

        # No future instance. If assignees exist, the chore is healthy
        # (Bryson State A) — they'll get the next cron-generated instance.
        # `assignments.all()` is already rotation_order-ordered by
        # ChoreAssignment.Meta.ordering; do NOT re-.order_by() here — that
        # discards the prefetched cache and re-queries per chore.
        assignee_names = [a.profile.name for a in self.assignments.all()]
        if assignee_names:
            return {"state": "assigned", "assignee_names": assignee_names}

        # No future instance + no assignees → overdue with no plan.
        # Count from the latest past active instance's due_date, falling
        # back to the chore's own created_at for never-fired chores.
        anchor = latest_active_due if latest_active_due else self.created_at.date()
        return {
            "state": "needs_assignment",
            "days_overdue": max(0, (today - anchor).days),
        }


class ChecklistItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    chore = models.ForeignKey(Chore, on_delete=models.CASCADE, related_name="checklist_items")
    description = models.CharField(max_length=200)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "chore_checklist_items"
        ordering = ["order"]


class ChoreAssignment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    chore = models.ForeignKey(Chore, on_delete=models.CASCADE, related_name="assignments")
    profile = models.ForeignKey("users.Profile", on_delete=models.CASCADE, related_name="chore_assignments")
    rotation_order = models.PositiveIntegerField(default=0)
    times_assigned = models.PositiveIntegerField(default=0)
    last_assigned = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "chore_assignments"
        ordering = ["rotation_order"]
        constraints = [
            models.UniqueConstraint(fields=["chore", "profile"], name="unique_chore_profile"),
        ]


class ChoreInstance(models.Model):
    """A specific occurrence of a chore on a specific date for a specific profile."""

    class Status(models.TextChoices):
        UPCOMING = "upcoming", "Upcoming"
        INCOMPLETE = "incomplete", "Incomplete"
        AWAITING_APPROVAL = "awaiting_approval", "Awaiting Approval"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        PENDING_REQUEST = "pending_request", "Pending Parent Acceptance"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    chore = models.ForeignKey(Chore, on_delete=models.CASCADE, related_name="instances")
    assigned_to = models.ForeignKey("users.Profile", on_delete=models.CASCADE, related_name="chore_instances")

    due_date = models.DateField()
    due_time = models.TimeField(default="23:59")

    status = models.CharField(max_length=24, choices=Status.choices, default=Status.INCOMPLETE)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    approved_by = models.ForeignKey(
        "users.Profile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="approved_chore_instances",
    )

    checklist_completed = models.JSONField(default=dict, blank=True)
    photos = models.JSONField(default=list, blank=True)
    rejection_feedback = models.TextField(blank=True, default="")

    xp_awarded = models.PositiveIntegerField(default=0)
    current_streak = models.PositiveIntegerField(default=0)

    per_instance_reward_points = models.PositiveIntegerField(null=True, blank=True)
    requested_by = models.ForeignKey(
        "users.Profile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="requested_chore_instances",
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "chore_instances"
        ordering = ["due_date", "due_time"]
        indexes = [
            models.Index(fields=["assigned_to", "due_date"]),
            models.Index(fields=["status"]),
        ]
        constraints = [
            # One instance per (chore, assignee, day). Closes the .exists()/
            # .create() race in generate_instances_for_chore at the DB level.
            models.UniqueConstraint(
                fields=["chore", "assigned_to", "due_date"],
                name="unique_chore_instance_per_day",
            ),
        ]
