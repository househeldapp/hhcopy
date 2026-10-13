"""Project-wide DRF exception handler.

Wraps the default DRF handler to add structured `code` fields to
specific exception classes whose frontend handlers need to distinguish
them from generic errors of the same HTTP status. Currently:

- AdminTokenRequired (403 admin_token_required): mobile axios
  interceptor uses the code to know it should prompt for the master
  PIN and retry, vs propagating a real 403 as a normal error.
- SubscriptionLapsed (402 subscription_lapsed): mobile axios
  interceptor surfaces the SubscriptionLapsedBanner and routes admins
  to the renew flow. DRF's PermissionDenied subclasses default to 403
  so we override status_code on the response here.
"""

from __future__ import annotations

from rest_framework.views import exception_handler as drf_default_handler

from apps.subscriptions.permissions import SubscriptionLapsed
from apps.users.permissions import AdminTokenRequired, ParentProfileRequired


def exception_handler(exc, context):
    response = drf_default_handler(exc, context)
    if response is None:
        return None
    if isinstance(exc, ParentProfileRequired):
        # A member profile is acting: re-entering a PIN would not help, so
        # this must NOT carry admin_token_required (that would loop the
        # client's PIN prompt).
        if isinstance(response.data, dict):
            response.data["code"] = "parent_profile_required"
    elif isinstance(exc, AdminTokenRequired):
        # Merge the structured code into the response body so the
        # frontend interceptor can pattern-match on it. DRF's default
        # output is `{detail: "..."}` only.
        if isinstance(response.data, dict):
            response.data["code"] = "admin_token_required"
        else:
            response.data = {
                "detail": response.data,
                "code": "admin_token_required",
            }
    elif isinstance(exc, SubscriptionLapsed):
        # DRF wraps PermissionDenied subclasses as 403 regardless of any
        # class-level status_code attribute, so we override on the way
        # out. Same body-merge pattern as the admin-token block above.
        response.status_code = SubscriptionLapsed.status_code
        if isinstance(response.data, dict):
            response.data["code"] = "subscription_lapsed"
        else:
            response.data = {
                "detail": response.data,
                "code": "subscription_lapsed",
            }
    return response
