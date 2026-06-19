"""Serializers for the AnonymousSession CRUD endpoints + signup-and-claim.

AnonymousSessionSerializer:
    Shape of ``data`` is intentionally NOT validated — the setup screens
    write partial state across many PATCHes, and adding schema
    enforcement at every PATCH would force frontend changes every time
    the UX adds a new field. Final-shape validation lives in
    SignupAndClaimSerializer below, which is the only consumer that
    needs to read the data as structured records.

SignupAndClaimSerializer:
    The endpoint between anonymous setup and authenticated household.
    Validates the email + password + consent state, then defers the
    actual model creation to the view's transactional payload.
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


class SignupAndClaimSerializer(serializers.Serializer):
    """Validates the signup-and-claim payload.

    Doesn't run ``.save()`` — the view orchestrates the multi-model
    creation inside a single transaction. This serializer's only job is
    to reject malformed requests before the view starts mutating state.
    """

    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8)
    anonymous_session_id = serializers.UUIDField()
    coppa_consent = serializers.BooleanField()
    parental_disclosure_consent = serializers.BooleanField()

    def validate_email(self, value: str) -> str:
        normalized = value.strip().lower()
        if User.objects.filter(email__iexact=normalized).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return normalized

    def validate_coppa_consent(self, value: bool) -> bool:
        # FTC § 312.5 requires affirmative parental consent. The checkbox
        # has to be true at submission time — a false here means the
        # parent didn't tick the box.
        if not value:
            raise serializers.ValidationError("Parental consent is required to create the household.")
        return value

    def validate_parental_disclosure_consent(self, value: bool) -> bool:
        # 2025 COPPA amendment: separate affirmative consent for the
        # third-party disclosure clause of the direct notice.
        if not value:
            raise serializers.ValidationError("Consent to the third-party disclosure notice is required.")
        return value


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
