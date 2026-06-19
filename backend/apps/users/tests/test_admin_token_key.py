"""Vuln PR-1 #5 — admin context token key isolation.

The admin token (the master-PIN-gated privilege-elevation credential) is now
signed + verified with ``SIMPLE_JWT["SIGNING_KEY"]``, the same key simplejwt
uses for auth JWTs — not ``SECRET_KEY`` directly. That key defaults to
``SECRET_KEY`` (no behavior change today), but once an operator sets a distinct
``JWT_SIGNING_KEY`` to harden against a ``SECRET_KEY`` leak (S1 audit #17), a
leaked ``SECRET_KEY`` must no longer forge an admin token.
"""

from __future__ import annotations

import jwt
import pytest
from django.conf import settings

from apps.users.admin_token import (
    ADMIN_TOKEN_SCOPE,
    ADMIN_TOKEN_TTL,
    AdminTokenInvalidError,
    issue_admin_token,
    verify_admin_token,
)
from apps.users.models import Household, User

DISTINCT_SIGNING_KEY = "distinct-jwt-signing-key-not-the-secret-key"  # noqa: S105 — test fixture, not a real credential

pytestmark = pytest.mark.django_db


@pytest.fixture()
def distinct_signing_key(settings):
    """Set JWT_SIGNING_KEY distinct from SECRET_KEY — the hardened posture."""
    settings.SIMPLE_JWT = {**settings.SIMPLE_JWT, "SIGNING_KEY": DISTINCT_SIGNING_KEY}
    assert settings.SECRET_KEY != DISTINCT_SIGNING_KEY  # sanity: keys differ
    return settings


def _household() -> Household:
    user = User.objects.create_user(email="parent@example.com", password="Str0ng!9")
    return Household.objects.create(owner=user, name="Smith Family")


def test_token_signed_with_secret_key_is_rejected(distinct_signing_key):
    """A token forged from SECRET_KEY (the pre-fix signing key) must fail
    verification once JWT_SIGNING_KEY is distinct."""
    household = _household()
    from django.utils import timezone

    now = timezone.now()
    forged = jwt.encode(
        {
            "user_id": str(household.owner_id),
            "household_id": str(household.id),
            "scope": ADMIN_TOKEN_SCOPE,
            "atv": household.admin_token_version,
            "exp": int((now + ADMIN_TOKEN_TTL).timestamp()),
            "iat": int(now.timestamp()),
        },
        settings.SECRET_KEY,
        algorithm="HS256",
    )
    with pytest.raises(AdminTokenInvalidError):
        verify_admin_token(forged, household.owner_id, household)


def test_token_issued_under_signing_key_verifies(distinct_signing_key):
    """Tokens minted by issue_admin_token (now keyed off SIGNING_KEY) still
    verify end-to-end under the distinct key."""
    household = _household()
    token, _ = issue_admin_token(household)
    payload = verify_admin_token(token, household.owner_id, household)
    assert payload["scope"] == ADMIN_TOKEN_SCOPE
