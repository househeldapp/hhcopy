"""S3 image-storage helpers for profile avatars.

Mirrors apps/rewards/image_storage (itself a mirror of the chore-photo
pipeline): the DB stores the S3 *key* (never a URL) under a private
per-household prefix, and a signed URL is minted on read. We reuse
`signed_photo_url` directly — it's generic (signs any key, passes http(s)
through) — so neither the chore nor the reward pipeline is modified.

Why the avatar needed this at all: ``Profile.avatar_url`` is a
``models.URLField``, so DRF auto-mapped it to a ``serializers.URLField`` and
every save carrying a locally-picked ``file://`` URI came back 400 "Enter a
valid URL." Rewards hit the identical bug in QA-7 PR-C and fixed it with
pick → upload → key → sign-on-read; the avatar was the one field left behind.
See PROFILE_AVATAR_UPLOAD_RECON.md.

One key namespace:
  - avatars/{household_id}/...  — permanent, per-household, PRIVATE. These are
    photographs of minors, so the objects are never public: reads go through a
    short-lived signed URL and BOTH compliance deletion sweeps purge the
    prefix (apps/compliance/services._delete_profile_photos for a single child,
    _delete_household_photos for full-account erasure).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

# Reuse the generic signer from the chore photo pipeline (unmodified).
from apps.chores.photo_storage import signed_photo_url

__all__ = [
    "AVATAR_PREFIX",
    "build_avatar_key",
    "is_household_avatar_key",
    "is_our_avatar_key",
    "signed_photo_url",
]

AVATAR_PREFIX = "avatars"


def _ts() -> str:
    return datetime.now(UTC).strftime("%Y%m%d%H%M%S")


def build_avatar_key(household_id) -> str:
    """Permanent per-household key: avatars/{household_id}/{ts}_{uuid}.jpg."""
    return f"{AVATAR_PREFIX}/{household_id}/{_ts()}_{uuid.uuid4().hex}.jpg"


def is_our_avatar_key(value: object) -> bool:
    """True if `value` is a key under our avatar prefix.

    Prefix-only — use it to decide whether a stored ``Profile.avatar_url``
    is one of our keys (vs a legacy full URL or a foreign string), e.g. when
    collecting keys for the compliance S3 sweeps. NOT sufficient for a write:
    see ``is_household_avatar_key``.
    """
    return isinstance(value, str) and value.startswith(f"{AVATAR_PREFIX}/")


def is_household_avatar_key(value: object, household_id) -> bool:
    """True if `value` is an avatar key under THIS household's segment.

    Parity with ``is_household_reward_image_key`` / ``is_household_photo_key``:
    the prefix-only check above is not enough on a write — a leaked or guessed
    key from another household would be persisted and re-signed on read,
    disclosing another family's photo of their child. Writes must be scoped to
    ``avatars/{household}/``.
    """
    return isinstance(value, str) and value.startswith(f"{AVATAR_PREFIX}/{household_id}/")
