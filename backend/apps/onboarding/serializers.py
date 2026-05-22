"""Serializers for the AnonymousSession CRUD endpoints.

Shape of ``data`` is intentionally NOT validated here — the setup
screens write partial state across many PATCHes, and adding schema
enforcement at every PATCH would force frontend changes every time
the UX adds a new field. Final-shape validation lives in
``signup-and-claim`` (B3), which is the only consumer that needs to
read the data as structured records.
"""

from __future__ import annotations

from rest_framework import serializers

from .models import AnonymousSession


class AnonymousSessionSerializer(serializers.ModelSerializer):
    class Meta:
        model = AnonymousSession
        fields = ["id", "data", "created_at", "updated_at", "expires_at"]
        read_only_fields = ["id", "created_at", "updated_at", "expires_at"]
