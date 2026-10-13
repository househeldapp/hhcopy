"""Project-root shared test fixtures for HouseHeld backend.

Lives at the backend/ root (not backend/tests/) so fixtures are available
to BOTH the top-level tests/ dir AND every app's tests/ package — pytest
discovers conftest.py at each level from rootdir down.

Schema note: a `User` is just the account owner (email + password). It has
NO display_name and NO role — those live on `Profile`. The real shape is
User (owner) -> Household (one per user) -> Profile (many: admin/member).
"""

import pytest
from rest_framework.test import APIClient

from factories import HouseholdFactory, ProfileFactory, UserFactory


@pytest.fixture()
def api_client() -> APIClient:
    """Unauthenticated DRF API client."""
    return APIClient()


@pytest.fixture()
def user(db):
    """Account owner (email + password 'testpass123'). No household attached —
    use `household` / `admin_profile` when you need those."""
    return UserFactory()


@pytest.fixture()
def household(db, user):
    """Household owned by `user` (master PIN '1234')."""
    return HouseholdFactory(owner=user)


@pytest.fixture()
def admin_profile(db, household):
    """Admin (parent) profile in `household`."""
    return ProfileFactory(household=household, admin=True)


@pytest.fixture()
def member_profile(db, household):
    """Member (child) profile in `household`."""
    return ProfileFactory(household=household)


@pytest.fixture()
def auth_client(api_client: APIClient, user) -> APIClient:
    """DRF API client authenticated as `user` (the account owner)."""
    api_client.force_authenticate(user=user)
    return api_client


@pytest.fixture()
def parent_client(auth_client: APIClient, household) -> APIClient:
    """`auth_client` + a FRESH parent admin token — what the app sends right
    after a parent enters a PIN. Use for parent-only endpoints (member-authz
    hotfix: household edits, compliance actions, billing)."""
    from apps.users.admin_token import issue_admin_token

    auth_client.credentials(HTTP_X_ADMIN_TOKEN=issue_admin_token(household)[0])
    return auth_client
