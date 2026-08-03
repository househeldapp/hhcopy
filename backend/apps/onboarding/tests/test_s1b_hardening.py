"""S1b — anonymous-surface hardening (S1 audit #14 + #15).

#14: AnonymousSession.data is free-form JSON written by an unauthenticated
visitor; PATCH must cap the payload size so it can't be used to store
arbitrarily large blobs.

#15: signup-lite is the heaviest unauthenticated write path; it opts
into a scoped per-IP throttle (the `signup_claim` scope, inherited from the
signup-and-claim endpoint R3 #2b removed). DRF binds throttle classes at import time and
test settings disable throttling globally, so firing can't be exercised
deterministically here — we assert the opt-in wiring instead (the realistic
regression is dropping the scope or its rate). The throttle engine is DRF's.
"""

from __future__ import annotations

import pytest
from django.conf import settings

from apps.onboarding.models import AnonymousSession
from apps.onboarding.views import SignupLiteView

pytestmark = pytest.mark.django_db


class TestAnonymousSessionDataCap:
    def _session(self) -> AnonymousSession:
        return AnonymousSession.objects.create()

    def test_small_patch_ok(self, api_client):
        session = self._session()
        resp = api_client.patch(
            f"/api/anonymous-session/{session.id}/",
            {"data": {"household_name": "The Smiths"}},
            format="json",
        )
        assert resp.status_code == 200

    def test_oversized_patch_rejected_400(self, api_client):
        session = self._session()
        blob = "x" * (settings.ANON_SESSION_MAX_DATA_BYTES + 1)
        resp = api_client.patch(
            f"/api/anonymous-session/{session.id}/",
            {"data": {"blob": blob}},
            format="json",
        )
        assert resp.status_code == 400
        # And nothing was persisted.
        session.refresh_from_db()
        assert "blob" not in (session.data or {})

    def test_patch_just_under_cap_ok(self, api_client):
        session = self._session()
        # Comfortably under the cap (account for JSON key/quote overhead).
        blob = "x" * (settings.ANON_SESSION_MAX_DATA_BYTES - 100)
        resp = api_client.patch(
            f"/api/anonymous-session/{session.id}/",
            {"data": {"blob": blob}},
            format="json",
        )
        assert resp.status_code == 200


class TestSignupLiteThrottleWiring:
    def test_view_opts_into_signup_scope(self):
        # The opt-in is the real regression target. Test settings empty the
        # rate dict (so firing can't run here), but base.py defines the
        # `signup_claim` rate + enables ScopedRateThrottle, making this live
        # in prod alongside the other scoped throttles (auth_login, etc.).
        assert SignupLiteView.throttle_scope == "signup_claim"
