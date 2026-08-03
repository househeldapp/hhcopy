"""Serializers for the AnonymousSession CRUD endpoints + signup / commit-setup.

AnonymousSessionSerializer:
    Shape of ``data`` is intentionally NOT validated — the setup screens
    write partial state across many PATCHes, and adding schema
    enforcement at every PATCH would force frontend changes every time
    the UX adds a new field. Final-shape validation lives in
    CommitSetupSerializer below, which is the only consumer that needs
    to read the data as structured records.

SignupLiteSerializer / CommitSetupSerializer:
    The two halves of the live signup flow — account creation (no child
    data) and the post-consent setup commit. Neither runs ``.save()``;
    ``commit_setup`` owns the multi-model creation inside one transaction.

R3 #2b: ``SignupAndClaimSerializer`` was removed with the legacy
``/api/auth/signup-and-claim/`` endpoint it validated.
"""

from __future__ import annotations

from rest_framework import serializers

from apps.users.models import User

from .models import AnonymousSession


class AnonymousSessionSerializer(serializers.ModelSerializer):
    class Meta:
        model = AnonymousSession
        fields = ["id", "data", "created_at", "updated_at", "expires_at"]
        read_only_fields = ["id", "created_at", "updated_at", "expires_at"]


class SignupLiteSerializer(serializers.Serializer):
    """R1: authenticated account creation — User + Household ONLY, no child data.

    The dual-consent checkboxes are the parent's *attestation* (audited here);
    the *verification* is the $1 charge, stamped later by the invoice.paid
    webhook. No profiles, no consent stamp are written at this step.
    """

    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8)
    household_name = serializers.CharField(max_length=100)
    master_pin = serializers.CharField(min_length=4, max_length=6)
    coppa_consent = serializers.BooleanField()
    parental_disclosure_consent = serializers.BooleanField()

    def validate_email(self, value: str) -> str:
        normalized = value.strip().lower()
        if User.objects.filter(email__iexact=normalized).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return normalized

    def validate_master_pin(self, value: str) -> str:
        if not value.isdigit():
            raise serializers.ValidationError("Master PIN must be digits only.")
        return value

    def validate_coppa_consent(self, value: bool) -> bool:
        if not value:
            raise serializers.ValidationError("Parental consent is required to create the household.")
        return value

    def validate_parental_disclosure_consent(self, value: bool) -> bool:
        if not value:
            raise serializers.ValidationError("Consent to the third-party disclosure notice is required.")
        return value


class CommitSetupSerializer(serializers.Serializer):
    """R1: full post-consent setup payload committed in one transaction.

    Loose shape (mirrors AnonymousSession.data) — the commit_setup service owns
    field-level defaulting/coercion, same as the legacy claim. Only `members`
    is structurally required (an admin must exist).
    """

    members = serializers.ListField(child=serializers.DictField(), allow_empty=False)
    chores = serializers.ListField(child=serializers.DictField(), required=False, default=list)
    rewards = serializers.ListField(child=serializers.DictField(), required=False, default=list)
    allowance = serializers.DictField(required=False, default=dict)

    def validate_members(self, value):
        if not any((m.get("role") == "admin") for m in value):
            raise serializers.ValidationError("At least one admin profile is required.")
        return value
