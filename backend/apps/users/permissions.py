"""Custom DRF permissions for HouseHeld.

`IsAdminProfile` is the server-side admin-context gate (PR α-1 Area 1).
The legacy assumption — that holding the household JWT implies admin
privileges — is replaced by requiring a fresh admin context token,
issued post-master-PIN, embedded in `X-Admin-Token`.

A 403 from this permission carries `code: "admin_token_required"` in
the response body so the mobile axios interceptor can distinguish
"needs PIN re-prompt" from "genuinely forbidden, do not retry."

★ The `detail` this raises is deliberately the generic
`AdminTokenRequired.default_detail`, NOT the underlying
`AdminTokenInvalidError` message. The seven variants that helper raises
("Admin token expired.", "Admin token revoked.", …) are internal
diagnostics; the mobile client surfaces `detail` verbatim through
`apiErrorAlert`, so forwarding them showed a parent the phrase
"Admin token required." (ERROR_MESSAGE_SWEEP #1). The specific reason
now goes to the log + a Sentry breadcrumb instead, where it stays
useful without being customer copy.
"""

from __future__ import annotations

import logging

import sentry_sdk
from rest_framework import permissions
from rest_framework.exceptions import PermissionDenied

from .admin_token import AdminTokenInvalidError, extract_admin_token, verify_admin_token
from .models import Household

logger = logging.getLogger(__name__)


class AdminTokenRequired(PermissionDenied):
    """403 with code: admin_token_required.

    DRF's default exception handler only emits `{detail}` for
    PermissionDenied subclasses; the `code` field has to be added by the
    project-level handler (config/exception_handler.py) which checks
    isinstance(exc, AdminTokenRequired) and merges `code` into the body.
    """

    default_detail = "Admin verification required."
    default_code = "admin_token_required"  # noqa: S105 — response code label


class IsAdminProfile(permissions.BasePermission):
    """Permission: caller is the authenticated household owner AND has
    presented a valid, current admin context token.

    Pair with IsAuthenticated:
        permission_classes = [IsAuthenticated, IsAdminProfile]
    """

    message = "Admin verification required."

    def has_permission(self, request, view) -> bool:  # noqa: ARG002 — DRF signature
        user = request.user
        if not user or not user.is_authenticated:
            return False
        household = Household.objects.filter(owner=user).first()
        if household is None:
            return False
        token = extract_admin_token(request)
        try:
            verify_admin_token(token, user.id, household)
        except AdminTokenInvalidError as exc:
            # Diagnostics keep the precise reason; the response body does not.
            # A breadcrumb rather than capture_exception: a missing admin token
            # is an ordinary, expected 403 (it is exactly what triggers the
            # client's PIN re-prompt), so it must not raise a Sentry issue —
            # but when something else in the request DOES, the reason rides
            # along on that event.
            logger.info("Admin token rejected for user %s: %s", user.id, exc)
            sentry_sdk.add_breadcrumb(
                category="auth",
                message=f"admin_token_rejected: {exc}",
                level="info",
            )
            raise AdminTokenRequired() from exc
        return True
