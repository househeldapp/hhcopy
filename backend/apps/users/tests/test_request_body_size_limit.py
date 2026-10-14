"""Request bodies are capped at DATA_UPLOAD_MAX_MEMORY_SIZE, through DRF too.

Dependabot #151 (fixed in djangorestframework 3.17.2): `request.data` parsed
JSON and urlencoded bodies through Django's raw stream, skipping the
`DATA_UPLOAD_MAX_MEMORY_SIZE` check that `request.body` / `request.POST` apply.
On an unauthenticated endpoint like login, anyone could post an arbitrarily
large body and have it read into a dyno's memory.

The limit is shrunk to 1 KB here so the test stays fast; the guard is the same
at Django's 2.5 MB default. Each refusal is paired with a control just under
the limit that reaches the view, so the test can't pass by refusing everything.
"""

from __future__ import annotations

import json
from urllib.parse import urlencode

import pytest

pytestmark = pytest.mark.django_db

LOGIN_URL = "/api/auth/login/"
LIMIT = 1024


@pytest.fixture(autouse=True)
def _small_limit(settings):
    settings.DATA_UPLOAD_MAX_MEMORY_SIZE = LIMIT


def _fields(pad: int) -> dict[str, str]:
    return {"email": "nobody@example.com", "password": "not-a-real-password", "pad": "x" * pad}


def _refused_by_size_guard(resp) -> bool:
    """Django's RequestDataTooBig handler answers with a bare HTML 400; the view
    never runs. Anything the login view answers is JSON."""
    return bool(resp.status_code == 400 and resp["Content-Type"].startswith("text/html"))


def _answered_by_view(resp) -> bool:
    return bool(resp["Content-Type"].startswith("application/json"))


class TestJsonBody:
    def test_oversized_body_is_refused_before_the_view(self, api_client):
        body = json.dumps(_fields(LIMIT * 4))
        resp = api_client.post(LOGIN_URL, body, content_type="application/json")
        assert _refused_by_size_guard(resp), (resp.status_code, resp["Content-Type"], resp.content[:200])

    def test_control_a_body_under_the_limit_reaches_the_view(self, api_client):
        body = json.dumps(_fields(LIMIT // 4))
        resp = api_client.post(LOGIN_URL, body, content_type="application/json")
        # The view ran and judged the credentials, not the size.
        assert _answered_by_view(resp), (resp.status_code, resp["Content-Type"])


class TestUrlencodedBody:
    def test_oversized_body_is_refused_before_the_view(self, api_client):
        body = urlencode(_fields(LIMIT * 4))
        resp = api_client.post(LOGIN_URL, body, content_type="application/x-www-form-urlencoded")
        assert _refused_by_size_guard(resp), (resp.status_code, resp["Content-Type"], resp.content[:200])

    def test_control_a_body_under_the_limit_reaches_the_view(self, api_client):
        body = urlencode(_fields(LIMIT // 4))
        resp = api_client.post(LOGIN_URL, body, content_type="application/x-www-form-urlencoded")
        assert _answered_by_view(resp), (resp.status_code, resp["Content-Type"])
