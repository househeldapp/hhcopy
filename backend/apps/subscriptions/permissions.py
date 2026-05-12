"""Subscription entitlement gate (PR β-2 Area 14).

Pair with `IsAuthenticated` + `IsAdminProfile` on admin *mutation*
endpoints. Read endpoints (GET-only viewsets, or list/retrieve actions
on a viewset whose `get_permissions()` only escalates on mutating
actions) stay open to lapsed households — they can still see their
existing chores, rewards, balances, etc., they just can't modify.

Composition order matters: `IsAdminProfile` must run *before*
`IsHouseholdEntitled` so the missing-PIN scenario continues to fire its
403 `admin_token_required` first. The lapsed-household + missing-PIN
edge case becomes: 403 admin_token_required → user enters PIN →
request retries → 402 subscription_lapsed → banner appears. This is
intentional — see PR β-2 body.

Tuple order in `get_permissions()`:
    [IsAuthenticated, IsAdminProfile, IsHouseholdEntitled]
"""

from __future__ import annotations

from rest_framework import permissions
from rest_framework.exceptions import PermissionDenied

from apps.users.models import Household


class SubscriptionLapsed(PermissionDenied):
    """402 with `code: subscription_lapsed`.

    DRF's `PermissionDenied` is 403 by default. The project exception
    handler in `config/exception_handler.py` detects `SubscriptionLapsed`
    and rewrites `response.status_code = 402` plus merges the structured
    `code` into the response body so the mobile axios interceptor can
    distinguish "subscription lapsed" from "auth failed" without parsing
    free-text `detail`.

    402 is reserved by RFC 7231 for "Payment Required". Some legacy
    intermediaries may not pass it through unchanged — documented in
    the PR body so reviewers know it's intentional.
    """

    default_detail = "Subscription required."
    default_code = "subscription_lapsed"  # noqa: S105 — response code label
    status_code = 402


class IsHouseholdEntitled(permissions.BasePermission):
    """Permission: caller's household has an active or trialing subscription.

    Raises `SubscriptionLapsed` on failure rather than returning False so
    the project exception handler can mark the 402 response with the
    structured code. Returning False would surface as a generic 403.
    """

    message = "Subscription required."

    def has_permission(self, request, view) -> bool:  # noqa: ARG002 — DRF signature
        user = request.user
        if not user or not user.is_authenticated:
            return False
        household = Household.objects.select_related("subscription").filter(owner=user).first()
        if household is None:
            return False
        sub = getattr(household, "subscription", None)
        if sub is None or not sub.is_entitled:
            raise SubscriptionLapsed()
        return True
