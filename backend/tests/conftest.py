"""Shared test fixtures for HouseHeld backend."""

import pytest
from rest_framework.test import APIClient


@pytest.fixture()
def api_client() -> APIClient:
    """Unauthenticated DRF API client."""
    return APIClient()


@pytest.fixture()
def user(db):
    """Create and return a test user."""
    from apps.users.models import User

    return User.objects.create_user(
        email="testuser@example.com",
        password="testpass123",
        display_name="Test User",
        role=User.Role.PARENT,
    )


@pytest.fixture()
def auth_client(api_client: APIClient, user) -> APIClient:
    """Authenticated DRF API client."""
    api_client.force_authenticate(user=user)
    return api_client
