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
import uuid
from datetime import UTC, datetime

import sentry_sdk
from django.utils import timezone
from rest_framework import permissions
from rest_framework.exceptions import PermissionDenied

from .admin_token import (
    ADMIN_STEP_UP_MAX_AGE,
    AdminTokenInvalidError,
    extract_admin_token,
    verify_admin_token,
)
from .models import Household, Profile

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
            payload = verify_admin_token(token, user.id, household)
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
        # Sweep S-06: a cached parent token proves a parent typed a PIN at
        # some point, not that a parent is acting now. When the client names
        # the acting profile and it is a member, no admin action is allowed,
        # whatever token rides along.
        if acting_member(request, household) is not None:
            raise ParentProfileRequired()
        request.admin_token_payload = payload
        return True


class ParentProfileRequired(PermissionDenied):
    """403 for an admin action attempted while a member profile is acting.

    Deliberately NOT ``admin_token_required``: re-entering a PIN does not
    change who is acting, so the client must not loop on a PIN prompt.
    """

    default_detail = "Switch to a parent profile to do this."
    default_code = "parent_profile_required"


class IsFreshAdminProfile(IsAdminProfile):
    """IsAdminProfile + the token was minted within ADMIN_STEP_UP_MAX_AGE.

    For role changes, deletions and setting the master PIN. A stale token
    (the cached case) raises ``admin_token_required`` so the client re-prompts
    for the master PIN — a parent passes in one step, a kid cannot.
    """

    def has_permission(self, request, view) -> bool:
        if not super().has_permission(request, view):
            return False
        require_fresh_admin(request)
        return True


def require_fresh_admin(request) -> None:
    """Raise unless the request carries a FRESH parent proof.

    Callable inside a view for conditional step-up (e.g. only when a PATCH
    changes ``role``). Re-verifies the token itself, so it is safe to call
    whether or not IsAdminProfile already ran.
    """
    user = request.user
    household = Household.objects.filter(owner=user).first() if user and user.is_authenticated else None
    if household is None:
        raise AdminTokenRequired()
    if acting_member(request, household) is not None:
        raise ParentProfileRequired()
    payload = getattr(request, "admin_token_payload", None)
    if payload is None:
        try:
            payload = verify_admin_token(extract_admin_token(request), user.id, household)
        except AdminTokenInvalidError as exc:
            raise AdminTokenRequired() from exc
    issued_at = payload.get("iat")
    if not isinstance(issued_at, int):
        raise AdminTokenRequired()
    age = timezone.now() - datetime.fromtimestamp(issued_at, tz=UTC)
    if age > ADMIN_STEP_UP_MAX_AGE:
        logger.info("Stale admin token for a step-up action (age %s) for user %s", age, user.id)
        raise AdminTokenRequired()


def acting_member(request, household) -> Profile | None:
    """The MEMBER profile the client says is acting, or None.

    Source: the ``X-Acting-Profile`` header. Every profile on a device shares
    the owner's JWT, so the server has no other way to know which profile is
    tapping. This is client-asserted — the same trust model as the
    ``profile_id`` that kid_request/self_cancel already take — so it stops a
    kid using the app, not a kid crafting HTTP by hand. A header naming a
    profile outside this household is refused outright.

    Returns None when the header is absent (the installed app before the
    batch OTA) or names a parent profile.
    """
    raw = (request.headers.get("X-Acting-Profile") or "").strip()
    if not raw:
        return None
    try:
        acting_id = uuid.UUID(raw)
    except ValueError as exc:
        raise PermissionDenied("Unknown acting profile.") from exc
    profile = Profile.objects.filter(pk=acting_id, household=household).first()
    if profile is None:
        raise PermissionDenied("Unknown acting profile.")
    return profile if profile.role == Profile.Role.MEMBER else None


def acting_member_for_user(request) -> Profile | None:
    """acting_member() resolved from the request's household (None if none)."""
    user = request.user
    if not user or not user.is_authenticated:
        return None
    household = Household.objects.filter(owner=user).first()
    return acting_member(request, household) if household is not None else None
