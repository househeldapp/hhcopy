"""S3 photo-storage helpers for chore-completion proof.

The DB stores the S3 *key* (never a URL) under a per-household, private
prefix. Signed URLs are minted on read (ChoreInstanceSerializer.get_photos)
so they never expire while at rest — an admin can review a photo days
after completion. See the Photo Upload Sprint design.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Iterable
from datetime import UTC, datetime
from urllib.parse import unquote, urlparse

from django.conf import settings
from django.core.files.storage import default_storage
from rest_framework.exceptions import ValidationError

logger = logging.getLogger(__name__)


# Vuln #3: the client multipart Content-Type is attacker-controlled, so type
# gating must anchor on the file's actual leading bytes. This is a raw
# signature sniff against the upload allowlist — NO decode, NO Pillow (a
# decoder on minors' uploads is its own attack surface; the sniff only reads a
# fixed header). HEIC/HEIF share the ISO-BMFF `ftyp` box; we map their brands
# to the allowlisted heic/heif types. GIF et al. are absent from the allowlist,
# so an unrecognised header simply fails closed.
_SIGNATURE_HEAD_BYTES = 16
_HEIF_BRANDS = frozenset(
    {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"hevm", b"hevs", b"mif1", b"msf1", b"heif"}
)


def sniff_image_content_type(head: bytes) -> str | None:
    """Return the image content-type implied by `head`'s magic bytes, or None.

    Pure byte inspection — never decodes the image. Recognises only the formats
    on the upload allowlist (jpeg/png/webp/heic/heif); anything else → None.
    """
    if head[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if head[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    # ISO-BMFF (HEIC/HEIF): a `ftyp` box at offset 4 with a HEIF-family brand.
    if head[4:8] == b"ftyp":
        brand = head[8:12]
        if brand in _HEIF_BRANDS:
            return "image/heif" if brand in (b"mif1", b"msf1", b"heif") else "image/heic"
    return None


def validate_image_signature(upload, *, field: str = "image") -> None:
    """Reject an upload whose leading bytes aren't an allowlisted image type.

    Reads only the header, then rewinds the file to position 0 so the caller's
    ``default_storage.save`` still persists the full content. Raises DRF
    ``ValidationError`` keyed on `field` (so it surfaces as a clean 400). Shared
    by all three upload endpoints (chores / rewards / setup).
    """
    head = upload.read(_SIGNATURE_HEAD_BYTES)
    upload.seek(0)
    sniffed = sniff_image_content_type(head)
    if sniffed is None or sniffed not in settings.CHORE_PHOTO_ALLOWED_TYPES:
        raise ValidationError({field: "File content is not a supported image (jpeg, png, heic/heif, webp)."})


def build_photo_key(household_id) -> str:
    """Unique, per-household S3 key: chores/{household_id}/{ts}_{uuid}.jpg."""
    ts = datetime.now(UTC).strftime("%Y%m%d%H%M%S")
    return f"{settings.CHORE_PHOTO_KEY_PREFIX}/{household_id}/{ts}_{uuid.uuid4().hex}.jpg"


def is_our_photo_key(value: object) -> bool:
    """True if `value` is a key under our chore-photo prefix. Used to reject
    arbitrary/cross-bucket strings on the completion payload."""
    return isinstance(value, str) and value.startswith(f"{settings.CHORE_PHOTO_KEY_PREFIX}/")


def is_household_photo_key(value: object, household_id) -> bool:
    """True if `value` is a key under THIS household's segment of the prefix.

    The prefix-only check above is not enough for the completion payload: a
    leaked key/signed URL from another household would be persisted and
    re-signed on read, disclosing another family's photos.
    """
    return isinstance(value, str) and value.startswith(f"{settings.CHORE_PHOTO_KEY_PREFIX}/{household_id}/")


def normalize_photo_ref(value: object) -> str | None:
    """Resolve a submitted photo reference to its canonical storage key.

    The completion payload should carry S3 keys, but the serializer hands the
    client back *signed URLs* (sign-on-read), so re-submitting a previously
    served `instance.photos` array (e.g. after unmark → re-complete) would
    otherwise arrive as URLs and be rejected. Accepts:
      - one of our keys (`chores/...`) → returned as-is, or
      - a signed URL whose path contains one of our keys → the key is recovered
        (works for both S3 `https://host/chores/...?sig` and dev/test
        FileSystemStorage `/media/chores/...` URLs).
    Returns None for anything that doesn't resolve under our prefix, so the
    caller can reject it (preserves the cross-bucket / arbitrary-ref guard).
    """
    if not isinstance(value, str):
        return None
    if is_our_photo_key(value):
        return value
    if value.startswith(("http://", "https://", "/")):
        path = unquote(urlparse(value).path)
        marker = f"{settings.CHORE_PHOTO_KEY_PREFIX}/"
        idx = path.find(marker)
        if idx != -1:
            candidate = path[idx:]
            if is_our_photo_key(candidate):
                return candidate
    return None


def delete_photo_keys(keys: Iterable[str]) -> tuple[list[str], list[dict[str, str]]]:
    """Best-effort storage deletion of chore-photo keys (images of minors).

    Shared by the compliance erasure path and the retention cron. Never
    raises: a storage failure must not block the DB erasure/purge, but every
    key we could not remove is logged and returned so an orphaned object is
    auditable, never silent. Returns ``(deleted, failed)``.
    """
    deleted: list[str] = []
    failed: list[dict[str, str]] = []
    for key in keys:
        try:
            default_storage.delete(key)
            deleted.append(key)
        except Exception as exc:  # noqa: BLE001 — storage backends raise varied errors
            logger.warning("S3 photo delete failed for key %s: %s", key, exc)
            failed.append({"key": key, "error": str(exc)})
    return deleted, failed


def signed_photo_url(key: str) -> str:
    """Mint a (short-lived, in prod) URL for a stored key.

    On S3 this is a signed URL honoring AWS_QUERYSTRING_EXPIRE. On the
    dev/test FileSystemStorage it's a local media URL. A legacy full URL
    (shouldn't exist — 0 photos in prod pre-launch) passes through.
    """
    if isinstance(key, str) and key.startswith(("http://", "https://")):
        return key
    return default_storage.url(key)
