"""Account password reset — branded, throttled, session-invalidating.

These are Django's built-in `auth_views` with three things added:

1. **Branding.** The stock views fall through to
   `django/contrib/admin/templates/registration/*`, so the live pages
   rendered as "Password reset | Django site admin". The overrides in
   `templates/registration/` extend the landing `_docs_shell`, which needs
   the same footer context every landing page gets — hence `landing_context`.

2. **Throttling.** Every other credential endpoint in this app is scoped-rate
   limited (`auth_login`, `master_pin_recovery`, …); these were the only ones
   that weren't. The request step is an email-bomb / account-enumeration
   vector; the confirm step is a token-guessing vector.

3. **Session invalidation.** A password reset that leaves already-issued
   refresh tokens working doesn't actually lock an attacker out, which is the
   whole point of resetting.

★ NOT the master-PIN recovery flow. That one is a DRF API pair
(`RecoverMasterPinView` / `ConfirmMasterPinRecoveryView`) protecting the
household's 4-6 digit PIN, and it is reached natively from `profile-select`.
This module protects the account login password and is browser-only. Two
different secrets, two different flows — don't merge them.
"""

from __future__ import annotations

import logging
from typing import Any

import sentry_sdk
from django.contrib.auth import views as auth_views
from django.core.exceptions import ImproperlyConfigured
from django.http import HttpRequest, HttpResponse
from rest_framework.throttling import ScopedRateThrottle

from apps.landing.context import landing_context

logger = logging.getLogger(__name__)


def _blacklist_refresh_tokens(user: Any) -> int:
    """Blacklist every outstanding refresh token for `user`. Returns the count.

    Covers both issue paths, which matters because `ROTATE_REFRESH_TOKENS` and
    `BLACKLIST_AFTER_ROTATION` are both on:

    - login mints via `RefreshToken.for_user()`, which INSERTs an
      `OutstandingToken` row;
    - `/auth/refresh/` rotation calls `refresh.outstand()` on the rotated
      token, which INSERTs a row for the new jti too.

    So `OutstandingToken.objects.filter(user=...)` is the complete set — a
    session that has been silently rotating for days is still caught.

    A *later* login is unaffected: `for_user()` mints a brand-new jti and a
    brand-new row, and only rows that existed at reset time are blacklisted.
    Nothing here can wedge a legitimate user out.

    Access tokens are stateless and cannot be blacklisted — a stolen access
    token stays valid until it expires (`ACCESS_TOKEN_LIFETIME`, 15 minutes).
    That residual window is inherent to JWT and is why the refresh tokens,
    which last 7 days, are the ones worth killing.

    Never raises. By the time this runs the password has already been changed
    and committed; turning a blacklist failure into a 500 would show the
    parent an error page for a reset that actually succeeded, and they'd have
    no way to tell. Failures go to the log and to Sentry instead.
    """
    from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

    revoked = 0
    try:
        for token in OutstandingToken.objects.filter(user=user).iterator():
            _, created = BlacklistedToken.objects.get_or_create(token=token)
            if created:
                revoked += 1
    except Exception:
        # No PII in the message — user id only, never the email (COPPA).
        logger.exception("Failed to blacklist refresh tokens after password reset for user %s", user.pk)
        sentry_sdk.capture_exception()
    return revoked


class _LandingChromeMixin:
    """Supplies the header/footer context the shared landing shell reads."""

    def get_context_data(self, **kwargs: Any) -> dict[str, Any]:
        ctx: dict[str, Any] = super().get_context_data(**kwargs)  # type: ignore[misc]
        ctx.update(landing_context())
        return ctx


class _ThrottledPostMixin:
    """Applies a DRF scoped throttle to POST only.

    These are plain Django views, so DRF's automatic throttling never runs.
    Reusing `ScopedRateThrottle` rather than hand-rolling a limiter keeps the
    rate syntax, cache keys and proxy/IP handling identical to the DRF
    endpoints next door — one throttle implementation in the codebase, not
    two. It reads `throttle_scope` off the view exactly as DRF does, and its
    `get_ident` only touches `request.META`, which a plain `HttpRequest` has.

    GET is deliberately not throttled: rendering the form is harmless, and
    throttling it would lock a parent out of the page they were told to visit.

    On rejection the form re-renders with an advisory message under HTTP 429
    rather than dumping DRF's JSON error, which would be a dead end in a
    browser.

    `throttle_class` is an injection seam, not decoration: DRF binds
    `SimpleRateThrottle.THROTTLE_RATES` as a CLASS attribute at import time, so
    `override_settings` cannot move a rate afterwards. Tests pin a rate on a
    subclass and patch it in — the same approach as
    `apps/onboarding/tests/test_throttle_firing.py`.
    """

    throttle_scope: str = ""
    throttle_class: type[ScopedRateThrottle] = ScopedRateThrottle

    def post(self, request: HttpRequest, *args: Any, **kwargs: Any) -> HttpResponse:
        if not self._allow_request(request):
            context = self.get_context_data(form=self.get_form(), throttled=True)  # type: ignore[attr-defined]
            throttled: HttpResponse = self.render_to_response(context, status=429)  # type: ignore[attr-defined]
            return throttled
        response: HttpResponse = super().post(request, *args, **kwargs)  # type: ignore[misc]
        return response

    def _allow_request(self, request: HttpRequest) -> bool:
        """True when the request may proceed.

        A scope with no configured rate means "throttling is switched off for
        this deployment", not "fail". DRF's own `get_rate` raises
        `ImproperlyConfigured` in that case, which would turn every reset POST
        into a 500 — locking out the very parents this page exists to rescue —
        if the rate were ever dropped from settings. It is also exactly what
        the test settings do (`DEFAULT_THROTTLE_RATES = {}`). Fail open on
        *configuration*; the limit itself still fails closed when it is set.
        """
        try:
            return bool(self.throttle_class().allow_request(request, self))
        except ImproperlyConfigured:
            logger.warning("No throttle rate configured for scope %r; allowing request", self.throttle_scope)
            return True


class BrandedPasswordResetView(_ThrottledPostMixin, _LandingChromeMixin, auth_views.PasswordResetView):
    """Step 1 — parent submits their email; we send the reset link."""

    throttle_scope = "password_reset"


class BrandedPasswordResetDoneView(_LandingChromeMixin, auth_views.PasswordResetDoneView):
    """Step 2 — "check your inbox". No input, nothing to throttle."""


class BrandedPasswordResetConfirmView(_ThrottledPostMixin, _LandingChromeMixin, auth_views.PasswordResetConfirmView):
    """Step 3 — parent sets a new password via the signed link."""

    throttle_scope = "password_reset_confirm"

    def form_valid(self, form: Any) -> HttpResponse:
        # Order matters: let the parent class commit the new password first, so
        # a failure there means we never revoke anything.
        response = super().form_valid(form)
        revoked = _blacklist_refresh_tokens(form.user)
        logger.info("Password reset completed; revoked %s refresh token(s) for user %s", revoked, form.user.pk)
        return response


class BrandedPasswordResetCompleteView(_LandingChromeMixin, auth_views.PasswordResetCompleteView):
    """Step 4 — done; sends the parent back to the app to sign in."""
