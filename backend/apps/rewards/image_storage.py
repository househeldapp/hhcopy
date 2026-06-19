"""S3 image-storage helpers for reward images (QA-7 PR-C).

Mirrors the chore-completion photo pipeline (apps/chores/photo_storage):
the DB stores the S3 *key* (never a URL) under a private prefix, and a
signed URL is minted on read. We reuse `signed_photo_url` directly — it's
generic (signs any key, passes http(s) through) — so the chore pipeline is
not modified.

Two key namespaces:
  - rewards/{household_id}/...  — permanent, per-household (authenticated
    in-app upload + the destination of the claim migration)
  - setup/{session_id}/...      — temporary, per anonymous setup session
    (migrated to the rewards/ prefix at claim, then deleted)
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

# Reuse the generic signer from the chore photo pipeline (unmodified).
from apps.chores.photo_storage import signed_photo_url

__all__ = [
    "REWARD_IMAGE_PREFIX",
    "SETUP_IMAGE_PREFIX",
    "build_reward_image_key",
    "build_setup_image_key",
    "is_household_reward_image_key",
    "is_session_setup_image_key",
    "is_setup_image_key",
    "signed_photo_url",
]

REWARD_IMAGE_PREFIX = "rewards"
SETUP_IMAGE_PREFIX = "setup"


def _ts() -> str:
    return datetime.now(UTC).strftime("%Y%m%d%H%M%S")


def build_reward_image_key(household_id) -> str:
    """Permanent per-household key: rewards/{household_id}/{ts}_{uuid}.jpg."""
    return f"{REWARD_IMAGE_PREFIX}/{household_id}/{_ts()}_{uuid.uuid4().hex}.jpg"


def build_setup_image_key(session_id) -> str:
    """Temporary per-session key: setup/{session_id}/{ts}_{uuid}.jpg."""
    return f"{SETUP_IMAGE_PREFIX}/{session_id}/{_ts()}_{uuid.uuid4().hex}.jpg"


def is_setup_image_key(value: object) -> bool:
    """True if `value` is a temp setup-session image key (migration source)."""
    return isinstance(value, str) and value.startswith(f"{SETUP_IMAGE_PREFIX}/")


def is_session_setup_image_key(value: object, session_id) -> bool:
    """True if `value` is a setup image key under THIS session's OWN segment.

    Vuln #8: the prefix-only ``is_setup_image_key`` lets a claim payload point at
    ``setup/{other_session}/…`` and migrate a foreign session's draft image into
    the claiming household. The claim must scope the migration to
    ``setup/{session_id}/`` — parity with the authed path's
    ``is_household_reward_image_key`` whole-segment check.
    """
    return isinstance(value, str) and value.startswith(f"{SETUP_IMAGE_PREFIX}/{session_id}/")


def is_household_reward_image_key(value: object, household_id) -> bool:
    """True if `value` is a reward-image key under THIS household's segment.

    Parity with chores.photo_storage.is_household_photo_key: a prefix-only
    check (``rewards/…``) is not enough on a write — a leaked/foreign key from
    another household would be persisted and re-signed on read, disclosing
    another family's image. Writes must be scoped to ``rewards/{household}/``.
    """
    return isinstance(value, str) and value.startswith(f"{REWARD_IMAGE_PREFIX}/{household_id}/")
