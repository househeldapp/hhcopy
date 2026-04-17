from __future__ import annotations

from rest_framework import serializers

from .models import ConsentAuditEntry, DataDeletionRequest, DataExportRequest


class VPCInitiateSerializer(serializers.Serializer):
    profile_id = serializers.UUIDField()


class VPCConfirmSerializer(serializers.Serializer):
    profile_id = serializers.UUIDField()
    payment_intent_id = serializers.CharField(max_length=255)
    consent_third_party_disclosure = serializers.BooleanField(default=False)


class VPCCheckoutSerializer(serializers.Serializer):
    profile_id = serializers.UUIDField()
    success_url = serializers.URLField(required=False, allow_blank=True)
    cancel_url = serializers.URLField(required=False, allow_blank=True)


class ConsentAuditEntrySerializer(serializers.ModelSerializer):
    subject_profile_name = serializers.CharField(source="subject_profile.name", read_only=True)
    actor_email = serializers.CharField(source="actor.email", read_only=True)

    class Meta:
        model = ConsentAuditEntry
        fields = [
            "id",
            "created_at",
            "action",
            "actor",
            "actor_email",
            "subject_profile",
            "subject_profile_name",
            "scope",
            "privacy_policy_version",
            "metadata",
        ]
        read_only_fields = fields


class DataDeletionRequestSerializer(serializers.ModelSerializer):
    class Meta:
        model = DataDeletionRequest
        fields = [
            "id",
            "type",
            "status",
            "subject_profile",
            "subject_profile_name",
            "actor",
            "actor_email",
            "deletion_log",
            "requested_at",
            "completed_at",
        ]
        read_only_fields = fields


class DataExportRequestSerializer(serializers.ModelSerializer):
    class Meta:
        model = DataExportRequest
        fields = [
            "id",
            "status",
            "subject_profile",
            "actor",
            "payload",
            "expires_at",
            "requested_at",
            "completed_at",
        ]
        read_only_fields = fields
