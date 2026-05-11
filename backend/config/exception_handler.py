"""Project-wide DRF exception handler.

Wraps the default DRF handler to add structured `code` fields to
specific exception classes whose frontend handlers need to distinguish
them from generic errors of the same HTTP status. Currently:

- AdminTokenRequired (403 admin_token_required): mobile axios
  interceptor uses the code to know it should prompt for the master
  PIN and retry, vs propagating a real 403 as a normal error.
"""

from __future__ import annotations

from rest_framework.views import exception_handler as drf_default_handler

from apps.users.permissions import AdminTokenRequired


def exception_handler(exc, context):
    response = drf_default_handler(exc, context)
    if response is None:
        return None
    if isinstance(exc, AdminTokenRequired):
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
    return response
