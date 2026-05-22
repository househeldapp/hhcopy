"""Regression guard for ADMIN_TOKEN_TTL.

Phase 3 hotfix 6 (Item 5): TTL bumped from 30 minutes → 24 hours so that
parents in normal use don't keep getting PIN-prompted mid-routine. This
test pins the value so future "tighten the gate" refactors notice the
intentional 24h decision and have to update the test deliberately.
"""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.users.admin_token import ADMIN_TOKEN_TTL, issue_admin_token
from apps.users.models import Household, User


@pytest.mark.django_db
class TestAdminTokenTTL:
    def test_ttl_is_24_hours(self):
        """Phase 3 hotfix 6: bumped from 30 min → 24h. If this fails,
        confirm the change is intentional before updating the assertion.
        """
        assert timedelta(hours=24) == ADMIN_TOKEN_TTL

    def test_issued_token_expires_at_ttl_offset(self):
        user = User.objects.create_user(email="parent@example.com", password="Str0ng!9")
        household = Household.objects.create(owner=user, name="Smith Family")

        before = timezone.now()
        _token, expires_at = issue_admin_token(household)
        after = timezone.now()

        # expires_at should be issued-now + TTL. Allow a 2-second slop for
        # the time between `before` and the actual token issuance inside
        # the function.
        assert expires_at >= before + ADMIN_TOKEN_TTL - timedelta(seconds=2)
        assert expires_at <= after + ADMIN_TOKEN_TTL + timedelta(seconds=2)
