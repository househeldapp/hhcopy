"""Compliance models for COPPA / BIPA / CCPA.

- ConsentAuditEntry: immutable append-only audit log
- DataDeletionRequest: tracks deletion pipeline
- DataExportRequest: tracks parent data-export pipeline
"""

from __future__ import annotations

import uuid
from datetime import timedelta

from django.conf import settings
from django.db import models
from django.utils import timezone


class ImmutableAuditQuerySet(models.QuerySet):
    """Block every ORM write op on audit entries. Raw SQL still bypasses — that's a DB-trigger problem."""

    def update(self, *args, **kwargs):
        raise ValueError("ConsentAuditEntry records are immutable — .update() is not allowed.")

    def delete(self, *args, **kwargs):
        raise ValueError("ConsentAuditEntry records cannot be deleted — .delete() is not allowed.")

    def bulk_update(self, *args, **kwargs):
        raise ValueError("ConsentAuditEntry records are immutable — .bulk_update() is not allowed.")


class ImmutableAuditManager(models.Manager):
    def get_queryset(self):
        return ImmutableAuditQuerySet(self.model, using=self._db)


class ConsentAuditEntry(models.Model):
    """Append-only audit log. Required for FTC defensibility under COPPA."""

    class Action(models.TextChoices):
        CONSENT_GRANTED = "consent_granted", "Consent Granted"
        CONSENT_WITHDRAWN = "consent_withdrawn", "Consent Withdrawn"
        VPC_INITIATED = "vpc_initiated", "VPC Initiated"
        VPC_VERIFIED = "vpc_verified", "VPC Verified"
        VPC_FAILED = "vpc_failed", "VPC Failed"
        THIRD_PARTY_DISCLOSURE_CONSENT = "third_party_disclosure_consent", "Third-Party Disclosure Consent"
        THIRD_PARTY_DISCLOSURE_REVOKED = "third_party_disclosure_revoked", "Third-Party Disclosure Revoked"
        DATA_EXPORTED = "data_exported", "Data Exported"
        DELETION_REQUESTED = "deletion_requested", "Deletion Requested"
        DELETION_COMPLETED = "deletion_completed", "Deletion Completed"
        POLICY_ACCEPTED = "policy_accepted", "Policy Accepted"

    objects = ImmutableAuditManager()

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # Who initiated (account holder / parent User)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="consent_audit_entries",
    )
    # Which child Profile is the subject (nullable because entries can be household-wide)
    subject_profile = models.ForeignKey(
        "users.Profile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="consent_audit_entries",
    )

    action = models.CharField(max_length=40, choices=Action.choices)
    scope = models.JSONField(default=dict, help_text="Structured context: what specifically changed")
    privacy_policy_version = models.CharField(max_length=20, default="1.0.0")

    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(blank=True, default="")
    metadata = models.JSONField(default=dict, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    # Intentionally no updated_at — append-only

    class Meta:
        db_table = "consent_audit_entries"
        ordering = ["-created_at"]
        verbose_name_plural = "Consent audit entries"
        indexes = [
            models.Index(fields=["subject_profile", "-created_at"]),
            models.Index(fields=["action", "-created_at"]),
        ]

    def save(self, *args, **kwargs):
        if self.pk and ConsentAuditEntry.objects.filter(pk=self.pk).exists():
            raise ValueError("ConsentAuditEntry records are immutable and cannot be updated.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("ConsentAuditEntry records cannot be deleted.")


class DataDeletionRequest(models.Model):
    """Tracks a parent-initiated child (or full-account) deletion pipeline."""

    class Type(models.TextChoices):
        CHILD = "child", "Child Profile Deletion"
        FULL_ACCOUNT = "full_account", "Full Account Deletion"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        PROCESSING = "processing", "Processing"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="deletion_requests",
    )
    subject_profile = models.ForeignKey(
        "users.Profile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="deletion_requests",
    )

    type = models.CharField(max_length=20, choices=Type.choices, default=Type.CHILD)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)

    # Preserved before cascade delete so the audit trail stays readable
    subject_profile_name = models.CharField(max_length=100, blank=True, default="")
    actor_email = models.EmailField(blank=True, default="")

    deletion_log = models.JSONField(default=list, blank=True)
    requested_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "data_deletion_requests"
        ordering = ["-requested_at"]


class DataExportRequest(models.Model):
    """Tracks a parent's data-export download request."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        PROCESSING = "processing", "Processing"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"
        EXPIRED = "expired", "Expired"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="export_requests",
    )
    subject_profile = models.ForeignKey(
        "users.Profile",
        on_delete=models.CASCADE,
        related_name="export_requests",
    )

    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    payload = models.JSONField(null=True, blank=True)  # full export data, inline for simplicity
    expires_at = models.DateTimeField(null=True, blank=True)

    requested_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "data_export_requests"
        ordering = ["-requested_at"]

    def save(self, *args, **kwargs):
        if not self.expires_at:
            hours = getattr(settings, "DATA_EXPORT_EXPIRY_HOURS", 48)
            self.expires_at = timezone.now() + timedelta(hours=hours)
        super().save(*args, **kwargs)

    @property
    def is_expired(self) -> bool:
        return bool(self.expires_at and timezone.now() > self.expires_at)
