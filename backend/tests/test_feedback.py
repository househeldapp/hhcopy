"""Tests for the /api/feedback/ endpoint.

Phase 3 hotfix 4 relaxed the permission from IsAuthenticated to AllowAny
so the setup flow (pre-signup) can file feedback. The endpoint now
accepts an optional `anon_session_id` for unauth submissions and falls
back to the authenticated user's email/household-name when present.

These tests pin both paths.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest
from rest_framework.test import APIClient

from apps.users.models import Household, User
from config.feedback import FeedbackView

URL = "/api/feedback/"


def _mock_qa_response(qa_log_id: str = "qa-log-stub"):
    class _Resp:
        status_code = 201

        def json(self):
            return {"qa_log_id": qa_log_id}

    return _Resp()


@pytest.fixture
def client() -> APIClient:
    return APIClient()


@pytest.fixture
def authed_user(db):
    user = User.objects.create_user(email="parent@example.com", password="Str0ng!9")
    Household.objects.create(owner=user, name="Smith Family")
    return user


@pytest.mark.django_db
class TestFeedbackAuthenticated:
    @patch("config.feedback.httpx.post", return_value=_mock_qa_response())
    def test_authenticated_user_can_submit(self, mock_post, client, authed_user, settings):
        settings.QA_WEBHOOK_TOKEN = "stub-token"  # noqa: S105 — test stub, not a real secret
        settings.QA_WEBHOOK_URL = "https://example.com/qa"
        settings.QA_PROJECT_CODE = "house-held"
        client.force_authenticate(user=authed_user)

        resp = client.post(URL, {"body": "Found a bug.", "page_url": "/(app)"}, format="json")

        assert resp.status_code == 201, resp.data
        assert resp.json()["qa_log_id"] == "qa-log-stub"
        # Authenticated path enriches the payload with the user's email and
        # household name.
        sent_payload = mock_post.call_args.kwargs["json"]
        assert sent_payload["visitor_email"] == "parent@example.com"
        assert sent_payload["visitor_name"] == "Smith Family"


@pytest.mark.django_db
class TestFeedbackAnonymous:
    @patch("config.feedback.httpx.post", return_value=_mock_qa_response("qa-log-anon"))
    def test_anonymous_user_can_submit_with_session_id(self, mock_post, client, settings):
        settings.QA_WEBHOOK_TOKEN = "stub-token"  # noqa: S105 — test stub, not a real secret
        settings.QA_WEBHOOK_URL = "https://example.com/qa"
        settings.QA_PROJECT_CODE = "house-held"

        resp = client.post(
            URL,
            {
                "body": "Setup flow feedback from before I signed up.",
                "page_url": "/(setup)/welcome",
                "anon_session_id": "12345678-1234-5678-1234-567812345678",
            },
            format="json",
        )

        assert resp.status_code == 201, resp.data
        sent_payload = mock_post.call_args.kwargs["json"]
        # Anonymous path: no email, visitor_name tags the session UUID so
        # QA can correlate the feedback to a specific AnonymousSession.
        assert sent_payload["visitor_email"] == ""
        assert sent_payload["visitor_name"] == "anon-session:12345678-1234-5678-1234-567812345678"

    @patch("config.feedback.httpx.post", return_value=_mock_qa_response())
    def test_anonymous_user_can_submit_without_session_id(self, mock_post, client, settings):
        """Defensive — if the mobile client somehow forgets to pass the
        UUID, the endpoint still accepts the feedback and tags the
        visitor as 'anonymous' rather than 400ing."""
        settings.QA_WEBHOOK_TOKEN = "stub-token"  # noqa: S105 — test stub, not a real secret
        settings.QA_WEBHOOK_URL = "https://example.com/qa"
        settings.QA_PROJECT_CODE = "house-held"

        resp = client.post(URL, {"body": "No session id."}, format="json")

        assert resp.status_code == 201, resp.data
        sent_payload = mock_post.call_args.kwargs["json"]
        assert sent_payload["visitor_name"] == "anonymous"


# S1b #16: feedback is AllowAny and relays to the QA webhook with a
# server-side token — a scoped per-IP throttle bounds the spam-relay surface.
# DRF binds throttle classes at import and test settings disable throttling,
# so we assert the opt-in wiring (the realistic regression is dropping the
# scope or rate); the throttle engine is DRF's, upstream-tested.
class TestFeedbackThrottleWiring:
    def test_view_opts_into_feedback_scope(self):
        # base.py defines the `feedback` rate + enables ScopedRateThrottle;
        # test settings empty the rate dict, so we assert the view opt-in
        # (the real regression target). The throttle engine is DRF's.
        assert FeedbackView.throttle_scope == "feedback"
