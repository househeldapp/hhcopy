"""S3 photo-storage helpers for chore-completion proof.

The DB stores the S3 *key* (never a URL) under a per-household, private
prefix. Signed URLs are minted on read (ChoreInstanceSerializer.get_photos)
so they never expire while at rest — an admin can review a photo days
after completion. See the Photo Upload Sprint design.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from django.conf import settings
from django.core.files.storage import default_storage


def build_photo_key(household_id) -> str:
    """Unique, per-household S3 key: chores/{household_id}/{ts}_{uuid}.jpg."""
    ts = datetime.now(UTC).strftime("%Y%m%d%H%M%S")
    return f"{settings.CHORE_PHOTO_KEY_PREFIX}/{household_id}/{ts}_{uuid.uuid4().hex}.jpg"


def is_our_photo_key(value: object) -> bool:
    """True if `value` is a key under our chore-photo prefix. Used to reject
    arbitrary/cross-bucket strings on the completion payload."""
    return isinstance(value, str) and value.startswith(f"{settings.CHORE_PHOTO_KEY_PREFIX}/")


def signed_photo_url(key: str) -> str:
    """Mint a (short-lived, in prod) URL for a stored key.

    On S3 this is a signed URL honoring AWS_QUERYSTRING_EXPIRE. On the
    dev/test FileSystemStorage it's a local media URL. A legacy full URL
    (shouldn't exist — 0 photos in prod pre-launch) passes through.
    """
    if isinstance(key, str) and key.startswith(("http://", "https://")):
        return key
    return default_storage.url(key)
