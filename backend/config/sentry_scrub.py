"""Sentry before_send filter — redact PII from outgoing events.

`send_default_pii=False` covers Django's auto-attached user fields but
not arbitrary request bodies, headers, or extras carried along with
exceptions raised inside views (RegisterView, AllowancePaymentViewSet,
ConfirmMasterPinRecoveryView, etc. all surface request.data on error).

This filter walks the structured event payload before Sentry's HTTP
flush and replaces any field name in SENSITIVE_FIELDS with the literal
"[Filtered]" marker so the value is preserved-as-absent rather than
silently stripped (matches Sentry's own convention).
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from sentry_sdk._types import Event, Hint

# Body fields. Lowercase comparison.
# "name"/"date_of_birth" are child PII (profile payloads) — "name" is
# deliberately broad; losing chore/reward names from error payloads is an
# acceptable cost for never shipping a child's name to Sentry (COPPA).
SENSITIVE_FIELDS: frozenset[str] = frozenset(
    {
        "name",
        "date_of_birth",
        "password",
        "master_pin",
        "pin",
        "new_pin",
        "old_pin",
        "current_pin",
        "idempotency_key",
        "token",
        "refresh",
        "access",
        "stripe_customer_id",
        "stripe_subscription_id",
    }
)

# Header names. Match case-insensitively.
SENSITIVE_HEADERS: frozenset[str] = frozenset(
    {
        "authorization",
        "cookie",
        "x-admin-token",
        "x-demo-reset-token",
    }
)

FILTERED = "[Filtered]"


def _scrub_dict(d: dict[str, Any], sensitive: frozenset[str]) -> None:
    for key in list(d.keys()):
        if key.lower() in sensitive:
            d[key] = FILTERED
            continue
        val = d[key]
        if isinstance(val, dict):
            _scrub_dict(val, sensitive)
        elif isinstance(val, list):
            for item in val:
                if isinstance(item, dict):
                    _scrub_dict(item, sensitive)


def scrub_event(event: Event, hint: Hint) -> Event | None:  # noqa: ARG001
    """Sentry before_send hook. Mutates the event in place and returns it.

    hint is unused — we don't inspect the original exception, only the
    structured event payload that Sentry built from it.
    """
    request = event.get("request")
    if isinstance(request, dict):
        data = request.get("data")
        if isinstance(data, dict):
            _scrub_dict(data, SENSITIVE_FIELDS)
        headers = request.get("headers")
        if isinstance(headers, dict):
            _scrub_dict(headers, SENSITIVE_HEADERS)

    # extra and contexts are flat dicts of dev-supplied breadcrumb data
    # plus framework-attached context. Walk recursively for safety.
    extra = event.get("extra")
    if isinstance(extra, dict):
        _scrub_dict(extra, SENSITIVE_FIELDS)
    contexts = event.get("contexts")
    if isinstance(contexts, dict):
        _scrub_dict(contexts, SENSITIVE_FIELDS)

    # logentry carries logging.* records promoted to Sentry events (the
    # LoggingIntegration). Scrub its structured params — a `%`-mapping or an
    # `extra=` dict can hold a sensitive field by name. (A formatted message
    # string can't be field-matched; callsites must not interpolate PII into
    # the format string — see notifications/email.py.)
    logentry = event.get("logentry")
    if isinstance(logentry, dict):
        _scrub_dict(logentry, SENSITIVE_FIELDS)

    # exception values carry per-frame local variables (stacktrace.frames[].vars)
    # and mechanism data. A frame local named `pin`/`password`/`name`/`token`
    # would otherwise ship its value to Sentry untouched — this is the richest
    # uncovered PII vector. (The free-text exception `value` string can't be
    # field-matched; observability/scheduled_job logs the exception class only.)
    exception = event.get("exception")
    if isinstance(exception, dict):
        values = exception.get("values")
        if isinstance(values, list):
            for value in values:
                if isinstance(value, dict):
                    _scrub_dict(value, SENSITIVE_FIELDS)

    return event
