"""R3 §6 — the AnonymousSession endpoints are gone.

This file used to pin the CRUD contract of `/api/anonymous-session/`
(POST create, GET retrieve, PATCH shallow-merge, DELETE) plus the anonymous
`upload-image/` surface. All five were `AllowAny` **write** endpoints — the
CRUD ones minted rows and merged attacker-supplied free-form JSON into them,
the upload one wrote objects into the prod S3 bucket keyed only on a session
UUID the caller could mint itself — and all five were publicly listed at
`/api/docs/`. R2 had already moved the entire setup payload client-side
(COPPA data-minimisation), so nothing in the app called them and prod saw no
session created after 2026-07-01.

Following the R3 #2b precedent (`signup-and-claim`), the cases are retargeted
rather than deleted: what's worth pinning now is that the routes do not
resolve, so a re-registration can't slip back in unnoticed. The model and
table are deliberately retained (see `test_anonymous_session.py`) — inert
without a route, and the claimed rows are support-forensics records.
"""

from __future__ import annotations

from uuid import uuid4

import pytest
from django.urls import NoReverseMatch, reverse
from rest_framework.test import APIClient

from apps.onboarding.models import AnonymousSession

BASE_URL = "/api/anonymous-session/"
UPLOAD_URL = "/api/anonymous-session/upload-image/"


@pytest.fixture
def client() -> APIClient:
    """Unauthenticated client — the removed surface was AllowAny, so an
    anonymous caller is exactly the one that must now be refused."""
    return APIClient()


@pytest.mark.django_db
class TestCollectionRouteRemoved:
    def test_post_create_is_404(self, client):
        resp = client.post(BASE_URL, {}, format="json")
        assert resp.status_code == 404
        # And no row was minted by the attempt.
        assert AnonymousSession.objects.count() == 0

    def test_get_list_is_404(self, client):
        assert client.get(BASE_URL).status_code == 404


@pytest.mark.django_db
class TestDetailRouteRemoved:
    """An existing row is unreachable — the table survives, the surface doesn't."""

    def test_get_existing_session_is_404(self, client):
        session = AnonymousSession.objects.create(data={"members": [{"name": "Mom"}]})
        assert client.get(f"{BASE_URL}{session.id}/").status_code == 404

    def test_patch_existing_session_is_404_and_writes_nothing(self, client):
        session = AnonymousSession.objects.create(data={"household_name": "Smith"})
        resp = client.patch(
            f"{BASE_URL}{session.id}/",
            {"data": {"chores": ["walk_dog"]}},
            format="json",
        )
        assert resp.status_code == 404
        session.refresh_from_db()
        assert session.data == {"household_name": "Smith"}

    def test_delete_existing_session_is_404_and_row_survives(self, client):
        session = AnonymousSession.objects.create()
        assert client.delete(f"{BASE_URL}{session.id}/").status_code == 404
        assert AnonymousSession.objects.filter(pk=session.id).exists()

    def test_unknown_uuid_is_404(self, client):
        assert client.get(f"{BASE_URL}{uuid4()}/").status_code == 404


@pytest.mark.django_db
class TestUploadImageRouteRemoved:
    def test_upload_image_is_404(self, client):
        session = AnonymousSession.objects.create()
        resp = client.post(
            UPLOAD_URL,
            {"anonymous_session_id": str(session.id)},
            format="multipart",
        )
        assert resp.status_code == 404


class TestRoutesAreUnregistered:
    """Structural check: the router registration itself is gone, so the
    endpoints can't reappear in the public schema at /api/docs/."""

    @pytest.mark.parametrize(
        "name",
        ["anonymous-session-list", "anonymous-session-detail", "setup-upload-image"],
    )
    def test_no_reverse(self, name):
        with pytest.raises(NoReverseMatch):
            reverse(name)

    def test_live_signup_routes_still_reverse(self):
        # Guard the removal's blast radius: the live flow is untouched.
        assert reverse("auth-signup-lite") == "/api/auth/signup-lite/"
        assert reverse("onboarding-commit-setup") == "/api/onboarding/commit-setup/"
