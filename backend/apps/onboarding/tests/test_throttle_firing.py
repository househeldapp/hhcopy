"""T-1 Phase B (P2) — scoped throttles actually fire (429).

The test settings empty DEFAULT_THROTTLE_CLASSES/RATES, so existing tests only
assert the wiring (scope opt-in, see test_s1b_hardening) — the 429 never fires.
Here we attach the REAL `ScopedRateThrottle` (carrying a tiny hardcoded rate so
the result is deterministic under xdist, instead of racing the process-global
`api_settings` cache) to the two AllowAny per-IP endpoints and prove they
return 429 past the limit (audit #9: #15 signup_claim, #16 feedback). The
PIN-verify failure-lockout 429 is covered separately in test_pin_lockout.py.
"""

from __future__ import annotations

from unittest import mock

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient
from rest_framework.throttling import ScopedRateThrottle

from apps.onboarding.views import SignupAndClaimView
from config.feedback import FeedbackView

pytestmark = pytest.mark.django_db

SIGNUP_CLAIM_URL = "/api/auth/signup-and-claim/"
FEEDBACK_URL = "/api/feedback/"


class _FixedRateScopedThrottle(ScopedRateThrottle):
    """Real ScopedRateThrottle, but with the rate pinned on the class so the
    test never depends on the empty test-settings rate dict. 2/hour → the 3rd
    request from one IP is throttled."""

    THROTTLE_RATES = {"signup_claim": "2/hour", "feedback": "2/hour"}


def _hammer(url, n):
    client = APIClient()
    # Empty body: throttle is checked before view validation, so the status of
    # the allowed hits is irrelevant — only the eventual 429 matters.
    return [client.post(url, {}, format="json").status_code for _ in range(n)]


def test_signup_claim_returns_429_past_the_per_ip_limit():
    cache.clear()
    with mock.patch.object(SignupAndClaimView, "throttle_classes", [_FixedRateScopedThrottle]):
        statuses = _hammer(SIGNUP_CLAIM_URL, 3)
    assert statuses[0] != 429
    assert statuses[1] != 429
    assert statuses[2] == 429


def test_feedback_returns_429_past_the_per_ip_limit():
    cache.clear()
    with mock.patch.object(FeedbackView, "throttle_classes", [_FixedRateScopedThrottle]):
        statuses = _hammer(FEEDBACK_URL, 3)
    assert statuses[2] == 429


def test_429_carries_retry_after_header():
    cache.clear()
    with mock.patch.object(SignupAndClaimView, "throttle_classes", [_FixedRateScopedThrottle]):
        client = APIClient()
        for _ in range(2):
            client.post(SIGNUP_CLAIM_URL, {}, format="json")
        resp = client.post(SIGNUP_CLAIM_URL, {}, format="json")
    assert resp.status_code == 429
    assert resp.has_header("Retry-After")
