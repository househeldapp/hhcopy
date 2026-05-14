"""Admin context tokens for server-side admin-role gating.

The household JWT proves authentication ("you're the household owner");
the admin context token proves a fresh master-PIN verification on this
device. The IsAdminProfile permission requires both — preventing a kid
who knows the parent's account password (or holds a session JWT) from
hitting admin endpoints via direct API calls.

Token shape: PyJWT HS256-signed payload {
    "user_id": <uuid str>,           # str(household.owner_id) — must match request_user
    "household_id": <uuid str>,
    "scope": "admin",
    "atv": <int>,                    # household.admin_token_version
    "exp": <unix ts>,                # issue_time + ADMIN_TOKEN_TTL
    "iat": <unix ts>,
}

The `atv` claim invalidates old sessions the moment the master PIN is
changed (changeMasterPin/recovery both bump the household counter).
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta

import jwt
from django.conf import settings
from django.utils import timezone

# Absolute TTL — no sliding. After 30 min the admin must re-enter PIN.
# Sliding TTL was rejected in design review: keeps the token alive
# indefinitely while the phone is in active use, defeating the gate's
# purpose if a kid grabs the phone mid-session.
ADMIN_TOKEN_TTL = timedelta(minutes=30)

ADMIN_TOKEN_SCOPE = "admin"  # noqa: S105 — token scope label, not a credential


def issue_admin_token(household) -> tuple[str, datetime]:
    """Issue a fresh admin token bound to this household's current
    admin_token_version. Returns (jwt_string, expires_at).

    Callers must ensure household.refresh_from_db() has been called
    after any version bump so the encoded atv matches the persisted
    value.
    """
    now = timezone.now()
    exp = now + ADMIN_TOKEN_TTL
    payload = {
        # household.owner_id is a uuid.UUID (User.id is a UUIDField); jwt.encode
        # calls json.dumps which can't serialize UUIDs. household.id was already
        # str()-cast on the line below; this one was missed in PR α-1 review.
        "user_id": str(household.owner_id),
        "household_id": str(household.id),
        "scope": ADMIN_TOKEN_SCOPE,
        "atv": household.admin_token_version,
        "exp": int(exp.timestamp()),
        "iat": int(now.timestamp()),
    }
    token = jwt.encode(payload, settings.SECRET_KEY, algorithm="HS256")
    return token, exp


class AdminTokenInvalidError(Exception):
    """Raised when an admin token fails any verification check.

    The caller (IsAdminProfile permission) translates this into a 403
    response with `code: "admin_token_required"` so the frontend
    interceptor can distinguish "needs PIN" from "genuinely forbidden".
    """


def verify_admin_token(token: str | None, request_user_id: str | uuid.UUID, household) -> dict:
    """Decode + verify an admin token against the request. Raises
    AdminTokenInvalidError on any failure; returns the decoded payload on
    success. Accepts None so callers can pass the result of
    extract_admin_token (which returns None when the header is absent)
    directly — the empty/None case is handled below.
    """
    if not token:
        raise AdminTokenInvalidError("Admin token required.")
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=["HS256"])
    except jwt.ExpiredSignatureError as exc:
        raise AdminTokenInvalidError("Admin token expired.") from exc
    except jwt.InvalidTokenError as exc:
        raise AdminTokenInvalidError("Admin token invalid.") from exc
    if payload.get("scope") != ADMIN_TOKEN_SCOPE:
        raise AdminTokenInvalidError("Admin token scope mismatch.")
    # request_user_id comes from request.user.id (uuid.UUID); payload's
    # user_id is now always a str. Cast for comparison symmetry.
    if payload.get("user_id") != str(request_user_id):
        raise AdminTokenInvalidError("Admin token user mismatch.")
    if payload.get("household_id") != str(household.id):
        raise AdminTokenInvalidError("Admin token household mismatch.")
    if payload.get("atv") != household.admin_token_version:
        # PIN was changed or recovered after this token was issued.
        raise AdminTokenInvalidError("Admin token revoked.")
    return payload


def extract_admin_token(request) -> str | None:
    """Pull the admin token from the X-Admin-Token request header.
    Returns None if the header is absent or blank.
    """
    raw = request.headers.get("X-Admin-Token") or ""
    return raw.strip() or None
