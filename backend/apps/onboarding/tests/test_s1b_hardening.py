"""S1b — anonymous-surface hardening (S1 audit #14 + #15).

#14 (superseded): `AnonymousSession.data` was free-form JSON written by an
unauthenticated visitor, so PATCH capped the payload size
(`ANON_SESSION_MAX_DATA_BYTES`) to stop it being used as a blob store. R3 §6
removed the PATCH route — and every other AnonymousSession route — outright,
which is the stronger control: there is no longer an unauthenticated writer to
cap. The cap's three cases are therefore retired rather than retargeted; what
replaces them is `test_views.py`, which pins that the routes 404 and that an
existing row can't be written through. The setting itself is left in place as
unreachable config for the post-launch dead-code sweep.

#15: signup-lite is the heaviest unauthenticated write path; it opts
into a scoped per-IP throttle (the `signup_claim` scope, inherited from the
signup-and-claim endpoint R3 #2b removed). DRF binds throttle classes at import time and
test settings disable throttling globally, so firing can't be exercised
deterministically here — we assert the opt-in wiring instead (the realistic
regression is dropping the scope or its rate). The throttle engine is DRF's.
"""

from __future__ import annotations

import pytest

from apps.onboarding.views import SignupLiteView

pytestmark = pytest.mark.django_db


class TestSignupLiteThrottleWiring:
    def test_view_opts_into_signup_scope(self):
        # The opt-in is the real regression target. Test settings empty the
        # rate dict (so firing can't run here), but base.py defines the
        # `signup_claim` rate + enables ScopedRateThrottle, making this live
        # in prod alongside the other scoped throttles (auth_login, etc.).
        assert SignupLiteView.throttle_scope == "signup_claim"
