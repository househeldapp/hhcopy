"""App Store Server Notifications V2 — verification, type mapping, application.

Scope: ``docs/sweeps/APPLE_IAP_STOREKIT_SCOPE_RECON.md`` §10 (design a1, item 3).

Splits cleanly from ``apple.py``: that module is pure binding policy with no I/O
and no Apple types; this one owns the JWS boundary and the notification
semantics. ``apple.py`` is the only thing that decides *which household*; this is
the only thing that decides *what Apple actually said*.

---

## ★ The architectural choice worth understanding before reading the mapping

There are 23 notification types and 17 subtypes, and a 23-branch switch that
infers state from the *type* is a gap waiting to happen — every new type Apple
ships is a silent miss.

So the type does **not** decide the state. The type decides only **whether to
act**; the *payload* decides **what the state is**. Every acted-on notification
re-derives entitlement from the signed transaction itself (``expiresDate``,
``revocationDate``, ``autoRenewStatus``), which is the same computation
regardless of why Apple sent it.

Consequences worth stating, because they are the point:

* A notification type we have never seen still produces **correct** state, as
  long as it carries a transaction. Unknown ≠ ignored.
* Re-deriving is **idempotent** by construction — replaying any notification for
  a subscription converges on the same row.
* The ignore-list is therefore short and is about *noise*, not correctness: those
  types carry no state we do not already hold.

## Failure posture

Every branch fails **closed** — an unverifiable notification changes no
entitlement, ever. But "fail closed" is not the same as "fail quiet", and the
difference is the whole design of ``AssnOutcome.http_status``:

* Something wrong with **us** (trust root expired/missing) → **500**, so Apple
  keeps retrying while we fix it. Losing every notification silently is the worst
  available outcome on a money path.
* Something wrong with **the payload** (bad signature, wrong app) → **400**. A
  bad signature will not become good; retrying is pointless noise.
* Not **ours** (wrong environment) → **200**. Fail closed on entitlement, but do
  not induce a retry storm from a sandbox sender we simply do not serve.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

import sentry_sdk
from django.conf import settings
from django.db import IntegrityError, transaction

from apps.users.models import Household

from .apple import (
    AppleSubscriptionAlreadyBoundError,
    VerifiedAppleTransaction,
    bind_client_sync,
    bind_transaction,
    resolve_household,
)
from .apple_certs import AppleRootCertificateError, load_root_certificates, roots_healthy
from .models import (
    AppleBindingConflict,
    AppleNotification,
    HouseholdSubscription,
    _sandbox_entitlement_allowed,
    _sandbox_window_open,
)

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# ★ The notification-type mapping
# ---------------------------------------------------------------------------
#
# Types we deliberately do NOT re-derive state from. Each is recorded (so the
# row exists, so a retry is deduped, so triage can see it) and changes nothing.
#
# ★ The test `test_every_notification_type_is_classified` asserts this set plus
# the acted-on set covers every member of the library's NotificationTypeV2 enum,
# so a library upgrade that adds a type fails the suite instead of silently
# falling into a default branch.
RECORD_ONLY: dict[str, str] = {
    # Apple's "did you receive this" probe. Carries no transaction at all.
    "TEST": "Apple's connectivity probe — no transaction, nothing to derive.",
    # Apple asking US for consumption data during a refund dispute. It carries a
    # transaction, but the refund itself arrives separately as REFUND; acting
    # here would pre-empt a decision Apple has not made.
    "CONSUMPTION_REQUEST": "A request for data, not a state change. The REFUND notification is the state change.",
    # A refund request Apple declined. The subscription never changed, so
    # re-deriving would be a no-op with a misleading audit trail.
    "REFUND_DECLINED": "Apple declined the refund; nothing about the subscription changed.",
    # Price-consent lifecycle. Entitlement is unaffected until the customer's
    # renewal actually happens, which arrives as DID_RENEW / EXPIRED.
    "PRICE_INCREASE": "Consent flow. The outcome arrives later as DID_RENEW or EXPIRED.",
    "PRICE_CHANGE": "Consent flow, as PRICE_INCREASE.",
    # App-metadata changes in App Store Connect. No customer state.
    "METADATA_UPDATE": "App Store Connect metadata; no customer entitlement involved.",
    # Result summary for a BULK renewal-date extension we requested. The
    # per-subscriber effect arrives as RENEWAL_EXTENDED, which we DO act on.
    "RENEWAL_EXTENSION": "Bulk-request summary. Per-subscriber effect arrives as RENEWAL_EXTENDED.",
    # The external-purchase programme (StoreKit External Purchase). We are not
    # enrolled; design a1 keeps the $1 on Stripe as a browser link-out, which is
    # not this. If one of these ever arrives it is a misconfiguration worth
    # seeing, not a state change.
    "EXTERNAL_PURCHASE_TOKEN": "External Purchase programme — we are not enrolled. Arrival indicates misconfiguration.",
    # Non-subscription purchase. We sell none; a row here means a product was
    # created in ASC that the backend does not model.
    "ONE_TIME_CHARGE": "We sell no non-subscription products.",
    # Customer withdrew consent for data sharing. Not an entitlement change; the
    # COPPA surfaces in apps/compliance own consent, not this.
    "RESCIND_CONSENT": "Consent withdrawal is owned by apps/compliance, not by billing state.",
}

# Everything else re-derives state from the payload. Listed explicitly rather
# than left as a default branch so the coverage test above can be exhaustive.
ACT_ON: dict[str, str] = {
    "SUBSCRIBED": "Initial buy or resubscribe — the bind point.",
    "DID_RENEW": "Renewal; expiry moves forward.",
    "DID_CHANGE_RENEWAL_STATUS": "Auto-renew toggled. Entitlement unchanged until expiry, but the flag drives cancel-state UI.",
    "DID_CHANGE_RENEWAL_PREF": "Plan change. An upgrade takes effect immediately and moves expiry.",
    "DID_FAIL_TO_RENEW": "Billing failure. Grace period keeps entitlement; the payload says which.",
    "GRACE_PERIOD_EXPIRED": "Grace ended without recovery.",
    "EXPIRED": "Subscription lapsed.",
    "REFUND": "Refunded — revocationDate is set, which un-entitles.",
    "REFUND_REVERSED": "Refund reversed; the revocation is lifted.",
    "REVOKE": "Family Sharing access revoked.",
    "RENEWAL_EXTENDED": "Per-subscriber renewal-date extension; expiry moves out.",
    "OFFER_REDEEMED": "An offer was applied; expiry and product may both change.",
    "MIGRATION": "Apple-side migration of the subscription; re-derive rather than assume.",
}


def classify(notification_type: str) -> str:
    """``"record"`` or ``"act"``.

    ★ Unknown types default to **act**, not ignore. A type we have never seen
    that carries a transaction still yields correct state, because the state
    comes from the payload; ignoring it by default would mean every new Apple
    type is a silent entitlement gap until someone notices.
    """
    if notification_type in RECORD_ONLY:
        return "record"
    return "act"


# ---------------------------------------------------------------------------
# Verification
# ---------------------------------------------------------------------------


class AssnVerificationError(Exception):
    """Payload could not be verified. Carries whether WE are at fault."""

    def __init__(self, message: str, *, our_fault: bool, status: str = "") -> None:
        super().__init__(message)
        self.our_fault = our_fault
        self.status = status


@dataclass(frozen=True)
class AssnOutcome:
    """What the endpoint should do, and what was recorded."""

    http_status: int
    detail: str
    notification: AppleNotification | None = None


def _expected_environment() -> str:
    return getattr(settings, "APPLE_IAP_ENVIRONMENT", "Production")


class _ForceSandbox:
    """Sentinel: pin this ONE verifier to Sandbox, independent of allow-lists.

    ★ Used only by the H4(a) fallback in ``verify_signed_transaction``, after a
    Production attempt has already returned ``INVALID_ENVIRONMENT``. It widens
    what we can DECODE, never what we ENTITLE — ``_environment_str`` still reads
    the environment off the payload and ``apple_entitled`` still refuses a
    Sandbox transaction for a household outside the allow-list and window.

    ★ A distinct type rather than a magic string or ``True``, so it cannot be
    produced by a household id that happens to stringify the same way.
    """

    __slots__ = ()


_FORCE_SANDBOX = _ForceSandbox()


def _use_sandbox_pin(household_id: object | None) -> bool:
    """Should the verifier accept a **Sandbox** transaction for THIS caller?

    ★ Mirrors ``apple_entitled``'s App Review exception exactly — same allow-list,
    same window, read at call time — so the two layers cannot disagree about who
    the exception covers. They stay independent (either can refuse); they simply
    answer the same question the same way.

    ★ Fails closed on ``None``, and that default is the security control. The
    notification endpoint has no authenticated caller, so it cannot name a
    household and keeps the Production pin unconditionally — a Sandbox
    notification aimed at the production webhook is refused exactly as before.
    """
    if isinstance(household_id, _ForceSandbox):
        # The H4(a) retry. Production has already refused this payload with
        # INVALID_ENVIRONMENT, so there is nothing left to widen.
        return True
    if _expected_environment() == "Sandbox":
        # Dev/staging opted the whole deployment in. Unchanged behaviour.
        return True
    if household_id is None:
        return False
    return _sandbox_entitlement_allowed(household_id) or _sandbox_window_open()


def build_verifier(*, sandbox_for_household: object | None = None):
    """Construct Apple's ``SignedDataVerifier`` pinned to OUR environment and app.

    ★ The ``environment`` argument is not cosmetic and is the reason the
    environment guard holds at the *endpoint*, not merely in the model: the
    library compares it against the payload and returns ``INVALID_ENVIRONMENT``,
    so a Sandbox notification aimed at production **fails to decode at all**. It
    never reaches binding, never reaches the model, and cannot entitle anyone.
    The model's `apple_entitled` check is the second, independent layer.

    ★ ``sandbox_for_household`` widens that pin for ONE named household, and is
    the whole reason App Review can complete a purchase. A TestFlight purchase is
    a Sandbox transaction, so with an unconditional Production pin the reviewer's
    payment succeeds at Apple and is then refused here — the app never unlocks
    and the allow-list in ``apple_entitled`` is never even reached. Default
    ``None`` reproduces the old behaviour exactly.

    Imported lazily so the module is importable (and the rest of the suite runs)
    on a machine without the library installed.
    """
    from appstoreserverlibrary.models.Environment import Environment
    from appstoreserverlibrary.signed_data_verifier import SignedDataVerifier

    env = Environment.SANDBOX if _use_sandbox_pin(sandbox_for_household) else Environment.PRODUCTION
    app_apple_id = getattr(settings, "APPLE_APP_APPLE_ID", None)
    return SignedDataVerifier(
        root_certificates=load_root_certificates(),
        # Online OCSP/CRL checks add a network hop to every notification and a
        # new failure mode on a money path. Apple's chain is short and pinned to
        # a root we control; revocation of an Apple intermediate would be
        # newsworthy rather than silent.
        enable_online_checks=False,
        environment=env,
        bundle_id=settings.APPLE_BUNDLE_ID,
        app_apple_id=int(app_apple_id) if app_apple_id else None,
    )


def verify_notification(signed_payload: str):
    """Verify and decode a ``signedPayload``. Raises :class:`AssnVerificationError`.

    ★ Distinguishes our-fault from payload-fault, because the two need different
    HTTP responses and only one of them should make Apple retry.
    """
    from appstoreserverlibrary.signed_data_verifier import VerificationException

    healthy, reason = roots_healthy()
    if not healthy:
        # Nothing will verify until this is fixed. Tell Apple to retry.
        raise AssnVerificationError(f"Apple trust roots unusable: {reason}", our_fault=True)

    try:
        verifier = build_verifier()
    except AppleRootCertificateError as exc:
        raise AssnVerificationError(str(exc), our_fault=True) from exc

    try:
        return verifier.verify_and_decode_notification(signed_payload)
    except VerificationException as exc:
        status = getattr(getattr(exc, "status", None), "name", "") or str(exc)
        # INVALID_ENVIRONMENT is the sandbox-hitting-production case: not ours to
        # serve, and retrying cannot fix it. Handled as payload-fault, and the
        # endpoint maps it to 200 rather than 400 so we do not induce a retry
        # storm from a sender we simply do not serve.
        raise AssnVerificationError(
            f"Notification verification failed: {status}", our_fault=False, status=status
        ) from exc


# ---------------------------------------------------------------------------
# Application
# ---------------------------------------------------------------------------


def _dt(ms: int | None) -> datetime | None:
    """Apple timestamps are epoch **milliseconds**."""
    if ms is None:
        return None
    return datetime.fromtimestamp(ms / 1000, tz=UTC)


def _token(raw: Any) -> UUID | None:
    if not raw:
        return None
    try:
        return UUID(str(raw))
    except (ValueError, AttributeError, TypeError):
        # A malformed token is a hint we simply drop — it is never the key.
        return None


def _environment_str(raw: Any) -> str:
    """The environment Apple ACTUALLY signed, never the one we expected.

    ★ This function exists because reading it from the payload used to be
    unnecessary, and "unnecessary" quietly became "load-bearing". While the
    verifier was pinned to one environment for everybody, a successful
    verification *proved* the payload matched ``_expected_environment()``, so
    stamping the expectation was correct by construction. ``build_verifier``'s
    per-household Sandbox pin removes that construction: verification can now
    succeed on a Sandbox transaction while the deployment still expects
    Production. Stamping the expectation there would persist
    ``apple_environment="Production"`` for a Sandbox purchase, which sails
    through ``apple_entitled``'s FIRST branch without ever consulting the
    allow-list or the window — and, because the stamp is durable, keeps
    entitling that household long after the window shuts. That is the
    free-subscription hole the environment check exists to close, re-opened from
    the inside.

    ★ Anything absent or unrecognised maps to ``UNKNOWN`` (the empty string),
    which ``apple_entitled`` refuses for everyone — allow-listed or not, window
    open or not. Fail closed: we do not grant access on an environment we could
    not read.
    """
    value = getattr(raw, "value", raw)
    text = str(value or "")
    valid = {
        HouseholdSubscription.AppleEnvironment.SANDBOX.value,
        HouseholdSubscription.AppleEnvironment.PRODUCTION.value,
    }
    return text if text in valid else HouseholdSubscription.AppleEnvironment.UNKNOWN.value


def to_verified_transaction(txn_info: Any, renewal_info: Any = None) -> VerifiedAppleTransaction:
    """Map Apple's decoded transaction onto our provider-agnostic shape.

    ★ ``revocationDate`` is the refund/revoke signal and is independent of
    ``expiresDate`` — a refunded subscription keeps a future expiry, which is
    exactly why ``apple_entitled`` checks both.
    """
    # ★ D12 / #739. This defaulted to **True**, and that default was the defect:
    # `renewalInfo` only exists in a NOTIFICATION payload, while the client-sync
    # path presents a bare `JWSTransaction` that carries none. So every client
    # sync asserted "auto-renew is on" on zero evidence — and worse, OVERWROTE a
    # correct `False` that a notification had previously established. The field
    # was not merely stuck True; the sync path actively destroyed good data.
    #
    # `None` now means "this payload says nothing about renewal", and
    # `_bind_locked` leaves the stored value untouched in that case. Absence of
    # evidence stops being recorded as evidence of renewal.
    #
    # ★ This does NOT make the sync path learn auto-renew — it cannot; the data
    # is not in the payload. That still needs either the client to send the
    # renewal JWS or a Get-All-Subscription-Statuses poll, and #739 stays open
    # for it. What this closes is the fabrication.
    auto_renew: bool | None = None
    if renewal_info is not None:
        raw = getattr(renewal_info, "autoRenewStatus", None)
        # Apple: 0 = off, 1 = on. Absent means "no opinion", so stay unknown.
        if raw is not None:
            auto_renew = bool(getattr(raw, "value", raw))

    return VerifiedAppleTransaction(
        original_transaction_id=str(getattr(txn_info, "originalTransactionId", "") or ""),
        product_id=str(getattr(txn_info, "productId", "") or ""),
        expires_at=_dt(getattr(txn_info, "expiresDate", None)),
        environment=_environment_str(getattr(txn_info, "environment", None)),
        app_account_token=_token(getattr(txn_info, "appAccountToken", None)),
        is_revoked=getattr(txn_info, "revocationDate", None) is not None,
        auto_renew=auto_renew,
    )


def _summary(txn: VerifiedAppleTransaction) -> dict[str, Any]:
    """Decoded summary for the audit row. No PII, never the signed payload."""
    return {
        "product_id": txn.product_id,
        "expires_at": txn.expires_at.isoformat() if txn.expires_at else None,
        "is_revoked": txn.is_revoked,
        "auto_renew": txn.auto_renew,
    }


def apply_notification(decoded: Any) -> AssnOutcome:
    """Record and (if the type calls for it) apply one verified notification.

    ★ **Durable record before any side effect, and the conflict audit outside the
    state-change transaction.** This is the acceptance criterion carried over
    from item 2: ``bind_transaction`` records a refusal in whatever transaction
    is current, so wrapping this whole function in an ``atomic`` that then rolls
    back would lose the conflict row exactly as it did before. Hence the
    structure below — the notification row is committed on its own, and the
    binding call sits *outside* it.
    """
    notification_uuid = str(getattr(decoded, "notificationUUID", "") or "")
    raw_type = getattr(decoded, "notificationType", None)
    ntype = str(getattr(raw_type, "value", raw_type) or "")
    raw_sub = getattr(decoded, "subtype", None)
    subtype = str(getattr(raw_sub, "value", raw_sub) or "") if raw_sub else ""

    if not notification_uuid:
        # Cannot dedupe it, so cannot safely act on it.
        return AssnOutcome(http_status=400, detail="Notification carries no notificationUUID.")

    data = getattr(decoded, "data", None)
    txn_info = getattr(data, "signedTransactionInfo", None) if data else None
    renewal_info = getattr(data, "signedRenewalInfo", None) if data else None

    txn = to_verified_transaction(txn_info, renewal_info) if txn_info is not None else None
    action = classify(ntype)

    # ---- 1. The durable record, first, on its own. -------------------------
    #
    # If this INSERT collides, Apple has retried and we already handled it —
    # return 200 so the retry stops, and do NOT re-run the side effect.
    try:
        with transaction.atomic():
            note = AppleNotification.objects.create(
                notification_uuid=notification_uuid,
                notification_type=ntype,
                subtype=subtype,
                original_transaction_id=txn.original_transaction_id if txn else "",
                # ★ D11. Was `_expected_environment()` — the deployment's
                # EXPECTATION, stamped onto a record of what Apple actually
                # sent. Audit-only, but it is the field triage reads first, and
                # a column that always agrees with config cannot ever reveal a
                # mismatch with reality. Same tautology `_environment_str` was
                # written to close on the entitlement path; closing it here too
                # so the two cannot disagree.
                environment=txn.environment if txn else _expected_environment(),
                result=AppleNotification.Result.RECORDED,
                metadata=_summary(txn) if txn else {},
            )
    except IntegrityError:
        logger.info("Duplicate App Store notification %s (%s) — already handled", notification_uuid, ntype)
        return AssnOutcome(http_status=200, detail="Already processed.")

    if action == "record" or txn is None:
        return AssnOutcome(http_status=200, detail=f"Recorded {ntype}.", notification=note)

    # ---- 2. Resolve the household. ----------------------------------------
    household = resolve_household(txn)
    if household is None:
        # Legitimate and common: the purchase notification can beat the client's
        # own sync, so we have no binding yet and no authenticated caller here.
        # Recorded, not applied; the client's sync will bind it.
        note.result = AppleNotification.Result.UNMATCHED
        note.save(update_fields=["result"])
        logger.info("App Store notification %s unmatched (type=%s)", notification_uuid, ntype)
        return AssnOutcome(http_status=200, detail="No household resolved; recorded.", notification=note)

    # ---- 3. Apply. Outside the record's transaction, deliberately. ---------
    try:
        bind_transaction(txn=txn, household=household, source=AppleBindingConflict.Source.NOTIFICATION)
    except AppleSubscriptionAlreadyBoundError:
        # bind_transaction has already written the conflict row and alerted.
        note.result = AppleNotification.Result.REFUSED
        note.save(update_fields=["result"])
        return AssnOutcome(http_status=200, detail="Binding refused; recorded.", notification=note)

    note.household = household
    note.result = AppleNotification.Result.APPLIED
    note.save(update_fields=["household", "result"])

    sub = HouseholdSubscription.objects.filter(household=household).first()
    logger.info(
        "Applied App Store notification %s (%s/%s) — entitled=%s",
        notification_uuid,
        ntype,
        subtype or "-",
        bool(sub and sub.is_entitled),
    )
    return AssnOutcome(http_status=200, detail=f"Applied {ntype}.", notification=note)


def verify_signed_transaction(
    signed_transaction: str, *, household: Household | None = None
) -> VerifiedAppleTransaction:
    """Verify a client-presented ``JWSTransaction`` and map it to our shape.

    ★ The client-sync counterpart to ``verify_notification``, and it applies the
    SAME trust chain — Apple's roots, our bundle id, our environment. That is the
    point: a transaction the client hands us is not more trusted for having come
    from our own app. The only thing that makes it evidence is the signature.

    ★ ``household`` is the AUTHENTICATED caller's, and it is available here only
    because this path has one — unlike the webhook, where Apple is the caller and
    the household is not known until the transaction has already been decoded.
    That asymmetry is why the App Review exception can be applied at the verifier
    on this path and not on that one. Passing ``None`` keeps the Production pin.

    Raises :class:`AssnVerificationError` exactly as the notification path does,
    so the endpoint's fault-attribution (500 ours / 400 theirs) is identical.
    """
    from appstoreserverlibrary.signed_data_verifier import VerificationException

    healthy, reason = roots_healthy()
    if not healthy:
        raise AssnVerificationError(f"Apple trust roots unusable: {reason}", our_fault=True)

    try:
        verifier = build_verifier(sandbox_for_household=household.id if household is not None else None)
    except AppleRootCertificateError as exc:
        raise AssnVerificationError(str(exc), our_fault=True) from exc

    try:
        txn_info = verifier.verify_and_decode_signed_transaction(signed_transaction)
    except VerificationException as exc:
        status = getattr(getattr(exc, "status", None), "name", "") or str(exc)
        # ★ H4(a) — the production→sandbox fallback.
        #
        # Verification used to be a SINGLE PINNED ATTEMPT, which made the
        # environment an INPUT to verification rather than an output of it. When
        # the pin was wrong the JWS failed to decode outright, and the caller
        # could not tell "this is a sandbox transaction" from "this signature is
        # bad" — so `APPLE_IAP_SANDBOX_HOUSEHOLD_IDS` and the
        # `APPLE_IAP_SANDBOX_UNTIL` window became load-bearing for correctness
        # instead of merely being a review convenience.
        #
        # Apple's documented shape is the opposite: try production, and on the
        # documented not-found/invalid-environment fall back to sandbox. The
        # environment is then whatever actually verified, and
        # `_environment_str` still reads it from the PAYLOAD — so this widens
        # what we can DECODE without widening what we ENTITLE. `apple_entitled`
        # remains the independent second gate and still refuses a Sandbox
        # transaction for a household outside the allow-list and window.
        if status != "INVALID_ENVIRONMENT":
            raise AssnVerificationError(
                f"Transaction verification failed: {status}", our_fault=False, status=status
            ) from exc

        try:
            fallback = build_verifier(sandbox_for_household=_FORCE_SANDBOX)
            txn_info = fallback.verify_and_decode_signed_transaction(signed_transaction)
        except VerificationException as retry_exc:
            retry_status = getattr(getattr(retry_exc, "status", None), "name", "") or str(retry_exc)
            raise AssnVerificationError(
                f"Transaction verification failed: {retry_status}",
                our_fault=False,
                status=retry_status,
            ) from retry_exc
        logger.info("Transaction verified against Sandbox after a Production miss")

    return to_verified_transaction(txn_info)


def sync_signed_transaction(*, signed_transaction: str, household: Household) -> HouseholdSubscription:
    """Verify a client-presented transaction and bind it to the CALLER's household.

    ★ ``household`` is the authenticated caller's, resolved server-side — it is
    the ``fallback`` in Gate A's resolution order, used only when the series and
    the token both fail to resolve. If the series is already bound elsewhere,
    ``bind_client_sync`` refuses and records; the caller never wins by asking.

    ★ **#773.** That sentence was previously false, and the code beneath it was
    what made it false: this function resolved the series to its EXISTING owner
    and passed that household to ``bind_transaction``, whose collision check
    then compared the incumbent against itself and passed. The refusal was
    unreachable, the caller got 200, and the app finished the transaction with
    Apple on the strength of it. The resolve-then-bind pair now lives in
    ``bind_client_sync``, where the caller is the household under test.

    ★ Deliberately NOT wrapped in an outer ``atomic``: the conflict row is
    written in whatever transaction is current, so a rollback here would
    discard the refusal audit. Same placement rule as items 2–4.
    """
    txn = verify_signed_transaction(signed_transaction, household=household)
    bind_client_sync(txn=txn, household=household)
    sub, _ = HouseholdSubscription.objects.get_or_create(household=household)
    sub.refresh_from_db()
    return sub


def handle_signed_payload(signed_payload: str) -> AssnOutcome:
    """Full path: verify → record → apply. The endpoint is a thin wrapper on this."""
    try:
        decoded = verify_notification(signed_payload)
    except AssnVerificationError as exc:
        if exc.our_fault:
            # Ours to fix, and nothing verifies until we do. 500 so Apple keeps
            # retrying; loud so we find out before the retries run out.
            logger.error("App Store notification verification blocked: %s", exc)
            sentry_sdk.capture_message(f"Apple notification verification blocked: {exc}", level="error")
            return AssnOutcome(http_status=500, detail=str(exc))
        if exc.status == "INVALID_ENVIRONMENT":
            # Not ours to serve. Fail closed on entitlement, but 200 so a sandbox
            # sender does not retry against us forever.
            logger.warning("App Store notification for the wrong environment — ignored")
            return AssnOutcome(http_status=200, detail="Wrong environment; ignored.")
        logger.warning("App Store notification rejected: %s", exc)
        sentry_sdk.capture_message(f"Apple notification rejected: {exc}", level="warning")
        return AssnOutcome(http_status=400, detail=str(exc))

    return apply_notification(decoded)
