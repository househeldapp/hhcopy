"""Tests for the AnonymousSession CRUD endpoints.

Covers the contract /(setup)/* relies on:
- POST creates an empty session, returns 201 with UUID + expires_at
- GET retrieves data
- PATCH merges into existing data (shallow)
- DELETE removes the session
- Expired / claimed sessions return 404 on subsequent reads
- Endpoint requires no authentication (anonymous by design)
"""

from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.onboarding.models import AnonymousSession
from apps.users.models import User

BASE_URL = "/api/anonymous-session/"


@pytest.fixture
def client() -> APIClient:
    """Unauthenticated client — the entire endpoint is AllowAny."""
    return APIClient()


@pytest.mark.django_db
class TestCreate:
    def test_post_creates_empty_session_returns_201(self, client):
        resp = client.post(BASE_URL, {}, format="json")
        assert resp.status_code == 201
        body = resp.json()
        assert "id" in body
        assert body["data"] == {}
        assert "expires_at" in body
        assert AnonymousSession.objects.count() == 1

    def test_post_ignores_client_supplied_id_and_data(self, client):
        """Fresh sessions always start empty — client can't pre-seed."""
        forged_id = str(uuid4())
        resp = client.post(
            BASE_URL,
            {"id": forged_id, "data": {"backdoor": True}},
            format="json",
        )
        assert resp.status_code == 201
        body = resp.json()
        # Backend mints its own UUID + ignores supplied data on create.
        assert body["id"] != forged_id
        assert body["data"] == {}

    def test_post_requires_no_authentication(self, client):
        """AllowAny: no JWT, no admin token, no session cookie needed."""
        resp = client.post(BASE_URL, {}, format="json")
        assert resp.status_code == 201


@pytest.mark.django_db
class TestRetrieve:
    def test_get_returns_session_data(self, client):
        session = AnonymousSession.objects.create(data={"members": [{"name": "Mom"}]})
        resp = client.get(f"{BASE_URL}{session.id}/")
        assert resp.status_code == 200
        assert resp.json()["data"] == {"members": [{"name": "Mom"}]}

    def test_get_nonexistent_uuid_returns_404(self, client):
        resp = client.get(f"{BASE_URL}{uuid4()}/")
        assert resp.status_code == 404

    def test_get_expired_session_returns_404(self, client):
        session = AnonymousSession.objects.create(expires_at=timezone.now() - timedelta(seconds=1))
        resp = client.get(f"{BASE_URL}{session.id}/")
        assert resp.status_code == 404

    def test_get_claimed_session_returns_404(self, client):
        user = User.objects.create_user(email="c@example.com", password="pw")
        session = AnonymousSession.objects.create()
        session.mark_claimed(user)
        resp = client.get(f"{BASE_URL}{session.id}/")
        assert resp.status_code == 404


@pytest.mark.django_db
class TestPatch:
    def test_patch_merges_shallow_keys_into_existing_data(self, client):
        session = AnonymousSession.objects.create(data={"members": [{"name": "Mom"}], "household_name": "Smith"})
        resp = client.patch(
            f"{BASE_URL}{session.id}/",
            {"data": {"chores": ["walk_dog"]}},
            format="json",
        )
        assert resp.status_code == 200
        body = resp.json()
        # Original keys preserved, new key added.
        assert body["data"] == {
            "members": [{"name": "Mom"}],
            "household_name": "Smith",
            "chores": ["walk_dog"],
        }

    def test_patch_top_level_key_replaces_wholesale(self, client):
        """List-valued keys are replaced, not deep-merged — important for
        "remove a member" flows where the screen sends the new list."""
        session = AnonymousSession.objects.create(data={"members": [{"name": "Mom"}, {"name": "Jack"}]})
        resp = client.patch(
            f"{BASE_URL}{session.id}/",
            {"data": {"members": [{"name": "Mom"}]}},
            format="json",
        )
        assert resp.status_code == 200
        assert resp.json()["data"]["members"] == [{"name": "Mom"}]

    def test_patch_rejects_non_object_data(self, client):
        session = AnonymousSession.objects.create()
        resp = client.patch(
            f"{BASE_URL}{session.id}/",
            {"data": ["not", "an", "object"]},
            format="json",
        )
        assert resp.status_code == 400

    def test_patch_expired_session_returns_404(self, client):
        session = AnonymousSession.objects.create(expires_at=timezone.now() - timedelta(seconds=1))
        resp = client.patch(
            f"{BASE_URL}{session.id}/",
            {"data": {"members": []}},
            format="json",
        )
        assert resp.status_code == 404

    def test_patch_claimed_session_returns_404(self, client):
        user = User.objects.create_user(email="claimed@example.com", password="pw")
        session = AnonymousSession.objects.create()
        session.mark_claimed(user)
        resp = client.patch(
            f"{BASE_URL}{session.id}/",
            {"data": {"members": []}},
            format="json",
        )
        assert resp.status_code == 404


@pytest.mark.django_db
class TestDelete:
    def test_delete_removes_session(self, client):
        session = AnonymousSession.objects.create()
        resp = client.delete(f"{BASE_URL}{session.id}/")
        assert resp.status_code == 204
        assert not AnonymousSession.objects.filter(pk=session.id).exists()

    def test_delete_nonexistent_returns_404(self, client):
        resp = client.delete(f"{BASE_URL}{uuid4()}/")
        assert resp.status_code == 404


@pytest.mark.django_db
class TestPutNotAllowed:
    def test_put_method_is_not_allowed(self, client):
        """PUT (full replace) is intentionally disabled — PATCH-only."""
        session = AnonymousSession.objects.create()
        resp = client.put(
            f"{BASE_URL}{session.id}/",
            {"data": {"members": []}},
            format="json",
        )
        assert resp.status_code == 405
