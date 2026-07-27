from __future__ import annotations

import uuid

from django.db import models


class DeviceToken(models.Model):
    """Expo push tokens registered per profile."""

    class Platform(models.TextChoices):
        IOS = "ios", "iOS"
        ANDROID = "android", "Android"
        WEB = "web", "Web"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    profile = models.ForeignKey("users.Profile", on_delete=models.CASCADE, related_name="device_tokens")
    token = models.TextField()
    platform = models.CharField(max_length=10, choices=Platform.choices)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_used = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "device_tokens"
        constraints = [
            models.UniqueConstraint(fields=["profile", "token"], name="unique_profile_token"),
            # Household-scoped multi-binding (PUSH_BINDING_TARGETING_RECON §1):
            # a shared device may hold an ACTIVE binding per household profile,
            # so every family member who uses it stays push-reachable. The old
            # one-active-row-per-token constraint is gone; cross-household
            # exclusivity (SECURITY_SWEEP #1 — a handed-down device must not
            # leak the prior family's pushes) is enforced in the registration
            # transaction (views.DeviceTokenViewSet.create), not the schema.
        ]


class Notification(models.Model):
    class Type(models.TextChoices):
        CHORE_APPROVED = "chore_approved", "Chore Approved"
        CHORE_REJECTED = "chore_rejected", "Chore Rejected"
        CHORE_ASSIGNED = "chore_assigned", "Chore Assigned"
        CHORE_PENDING = "chore_pending", "Chore Pending Approval"
        BADGE_EARNED = "badge_earned", "Badge Earned"
        LEVEL_UP = "level_up", "Level Up"
        REWARD_PENDING_APPROVAL = "reward_pending_approval", "Reward Pending Approval"
        REWARD_APPROVED = "reward_approved", "Reward Approved"
        REWARD_DENIED = "reward_denied", "Reward Denied"
        ALLOWANCE_PAID = "allowance_paid", "Allowance Paid"
        ALLOWANCE_DECLINED = "allowance_declined", "Allowance Declined"
        POINTS_ADJUSTED = "points_adjusted", "Points Adjusted"
        DAILY_OVERVIEW = "daily_overview", "Daily Overview"
        # Phase 2 time-based notifications. DAILY_OVERVIEW carries the Daily
        # Check-In (title "Daily Check-In"); these two are new so the client
        # can route/icon them distinctly rather than overloading CUSTOM_ALERT.
        CHORE_OVERDUE = "chore_overdue", "Chore Overdue"
        REWARD_DUE = "reward_due", "Reward Due"
        CUSTOM_ALERT = "custom_alert", "Custom Alert"
        CHORE_REQUEST_RECEIVED = "chore_request_received", "Chore Request Received"
        CHORE_REQUEST_ACCEPTED = "chore_request_accepted", "Chore Request Accepted"
        CHORE_REQUEST_DECLINED = "chore_request_declined", "Chore Request Declined"
        CHORE_REQUEST_ASSIGNED = "chore_request_assigned", "On-Request Chore Assigned"
        ON_REQUEST_REMINDER = "on_request_reminder", "On-Request Chore Reminder"
        TRIAL_ENDING = "trial_ending", "Trial Ending Soon"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    profile = models.ForeignKey("users.Profile", on_delete=models.CASCADE, related_name="notifications")
    type = models.CharField(max_length=24, choices=Type.choices)
    title = models.CharField(max_length=100)
    body = models.TextField()
    data = models.JSONField(default=dict, blank=True)
    is_read = models.BooleanField(default=False)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    # Caller-supplied idempotency key. When set, (profile, dedupe_key) must be
    # unique, so retried webhooks / double-fired signals collapse to one row.
    dedupe_key = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        db_table = "notifications"
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["profile", "is_read"])]
        constraints = [
            models.UniqueConstraint(
                fields=["profile", "dedupe_key"],
                condition=~models.Q(dedupe_key=""),
                name="uniq_profile_dedupe_key_nonempty",
            ),
        ]


class PushTicket(models.Model):
    """Expo push ticket persisted at send time so receipts can be polled later.

    Expo acknowledges a publish with a ticket id; the actual APNs/FCM outcome
    only exists in the RECEIPT fetched later (retained by Expo ~24h). Tickets
    were previously discarded at send, so any downstream delivery failure
    (revoked APNs key, dead token) was permanently invisible. Rows here are
    working state for `poll_push_receipts`, not history — resolved rows are
    pruned after a few days.
    """

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        OK = "ok", "OK"
        ERROR = "error", "Error"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # Expo's receipt id for this message (unique per publish; the getReceipts key).
    ticket_id = models.CharField(max_length=64, unique=True)
    # Token STRING, not a DeviceToken FK: deactivation on DeviceNotRegistered
    # must hit every row bound to the physical device, however many profiles
    # share it (household-scoped bindings, PUSH_BINDING_TARGETING_RECON).
    token = models.TextField()
    notification = models.ForeignKey(Notification, on_delete=models.CASCADE, related_name="push_tickets")
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.PENDING)
    error_code = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    checked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "push_tickets"
        indexes = [models.Index(fields=["status", "created_at"])]
