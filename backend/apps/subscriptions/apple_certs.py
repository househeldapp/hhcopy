"""Apple PKI trust roots for App Store Server Notification verification.

★ The App Store Server Library does **not** ship Apple's root certificates. Its
README says to "download and store the root certificates found in the Apple Root
Certificates section of the Apple PKI site" and hand them to
``SignedDataVerifier``. So the trust anchor for every money-path notification is
*ours* to supply, store, verify and rotate. This module owns all four.

## Why committed, not fetched at runtime

A fetch-on-boot would put apple.com on the critical path of every dyno start and
turn a transient DNS blip into "no notifications verify". A committed DER file is
inert data: auditable in review, diffable, and identical in every environment.
Rotation becomes an explicit PR — which is what you want for a trust anchor.

The cost is that rotation is manual, which is exactly what
``check_apple_root_certs`` exists to make impossible to forget.

## Why only Apple Root CA - G3

Minimal trust. G3 is the root Apple's App Store Server JWS chain terminates at;
adding the 2006 RSA "Apple Root CA" or the G2 root would widen the trust set for
no benefit on this path.

★ **UNVERIFIED against a real Apple payload** — the first sandbox notification is
the gate. If it fails with ``INVALID_CHAIN``, the fix is to add the sibling root
here and re-pin; it is a one-line change. This is called out rather than hidden
because the failure is *loud* by construction (see ``roots_healthy`` and the
endpoint's 500-on-our-fault branch), not silent.

## Pinning

Each root is pinned by SHA-256 of the file. For a **self-signed DER** certificate
the file digest and the certificate fingerprint are the same bytes, so pinning
the file pins the certificate — verified for G3:
``63343abf…653e9179`` is both ``shasum -a 256`` of the file and
``openssl x509 -fingerprint -sha256``.

A mismatch means the file changed. There is no scenario where that is benign, so
it raises rather than warns.
"""

from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from cryptography import x509

logger = logging.getLogger(__name__)

ROOTS_DIR = Path(__file__).resolve().parent / "apple_roots"

# filename -> expected SHA-256 of the DER bytes.
#
# ★ Rotating a root means changing BOTH the file and its pin here, in one PR,
# with the new fingerprint read off `openssl x509 -fingerprint -sha256` and
# cross-checked against https://www.apple.com/certificateauthority/.
# Never update the pin to match a file you did not verify at Apple.
PINNED_ROOTS: dict[str, str] = {
    "AppleRootCA-G3.cer": "63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179",
}

# How far ahead we start complaining. G3 expires 2039-04-30, so in practice this
# only fires if a root is replaced with a short-lived one by mistake — which is
# precisely the case worth catching.
EXPIRY_WARN_DAYS = 180


class AppleRootCertificateError(Exception):
    """A trust root is missing, altered, unparseable, or outside its validity window.

    ★ Deliberately fatal rather than a warning. Every branch that can raise this
    is a state in which we cannot distinguish a genuine Apple notification from a
    forged one — and "verify nothing, entitle nobody" is the only safe response
    on a money path.
    """


@dataclass(frozen=True)
class RootStatus:
    filename: str
    subject: str
    not_valid_before: datetime
    not_valid_after: datetime

    @property
    def days_until_expiry(self) -> int:
        return (self.not_valid_after - datetime.now(UTC)).days

    @property
    def is_expired(self) -> bool:
        return datetime.now(UTC) >= self.not_valid_after

    @property
    def is_not_yet_valid(self) -> bool:
        return datetime.now(UTC) < self.not_valid_before

    @property
    def expires_soon(self) -> bool:
        return not self.is_expired and self.days_until_expiry <= EXPIRY_WARN_DAYS


def load_root_certificates() -> list[bytes]:
    """Return the pinned Apple root certificates as DER bytes.

    Raises :class:`AppleRootCertificateError` if a file is missing or its digest
    does not match its pin. Does NOT check validity dates — that is
    ``root_statuses`` / ``roots_healthy``, because the caller needs to
    distinguish "someone changed the file" (never acceptable) from "the root
    expired" (needs a different HTTP response, see the endpoint).
    """
    out: list[bytes] = []
    for filename, expected_sha256 in PINNED_ROOTS.items():
        path = ROOTS_DIR / filename
        if not path.is_file():
            raise AppleRootCertificateError(f"Apple root certificate missing: {filename}")
        der = path.read_bytes()
        actual = hashlib.sha256(der).hexdigest()
        if actual != expected_sha256:
            # No benign cause. Either the file was swapped or the pin is wrong;
            # both mean we cannot trust this anchor.
            raise AppleRootCertificateError(
                f"Apple root certificate digest mismatch for {filename}: expected {expected_sha256}, got {actual}"
            )
        out.append(der)
    if not out:
        raise AppleRootCertificateError("No Apple root certificates configured.")
    return out


def root_statuses() -> list[RootStatus]:
    """Parse each pinned root and report its validity window."""
    statuses: list[RootStatus] = []
    for filename, der in zip(PINNED_ROOTS, load_root_certificates(), strict=True):
        try:
            cert = x509.load_der_x509_certificate(der)
        except Exception as exc:  # noqa: BLE001 — any parse failure is fatal here
            raise AppleRootCertificateError(f"Apple root certificate unparseable: {filename}") from exc
        statuses.append(
            RootStatus(
                filename=filename,
                subject=cert.subject.rfc4514_string(),
                not_valid_before=cert.not_valid_before_utc,
                not_valid_after=cert.not_valid_after_utc,
            )
        )
    return statuses


def roots_healthy() -> tuple[bool, str]:
    """Are the trust anchors usable right now? ``(healthy, reason)``.

    ★ This is what separates "Apple sent us something we cannot verify" from
    "we cannot verify anything at all". The endpoint uses it to choose between
    rejecting one payload and telling Apple to retry while we fix ourselves —
    the difference between losing one notification and losing all of them.
    """
    try:
        statuses = root_statuses()
    except AppleRootCertificateError as exc:
        return False, str(exc)
    for s in statuses:
        if s.is_expired:
            return False, f"{s.filename} expired on {s.not_valid_after.date().isoformat()}"
        if s.is_not_yet_valid:
            return False, f"{s.filename} is not valid until {s.not_valid_before.date().isoformat()}"
    return True, "ok"


def expiring_soon() -> list[RootStatus]:
    """Roots inside the warning window — what the scheduled check reports on."""
    return [s for s in root_statuses() if s.expires_soon]


def warn_if_expiring(*, horizon_days: int = EXPIRY_WARN_DAYS) -> list[RootStatus]:
    """Log a warning per root nearing expiry. Returns the offenders.

    Called by the ``check_apple_root_certs`` management command. Kept separate
    from the command so it is unit-testable without ``call_command``.
    """
    soon = [s for s in root_statuses() if not s.is_expired and s.days_until_expiry <= horizon_days]
    for s in soon:
        logger.warning(
            "Apple root certificate %s expires in %d days (%s) — rotate it",
            s.filename,
            s.days_until_expiry,
            s.not_valid_after.date().isoformat(),
        )
    return soon


def next_expiry() -> datetime:
    """Earliest expiry across all pinned roots — the number that actually matters."""
    return min(s.not_valid_after for s in root_statuses())


def horizon(days: int) -> datetime:
    """Small helper so callers express windows in one place."""
    return datetime.now(UTC) + timedelta(days=days)
