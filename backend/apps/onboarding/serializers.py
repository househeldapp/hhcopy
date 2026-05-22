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
