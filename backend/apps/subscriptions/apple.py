"""Apple StoreKit binding — which household an Apple subscription entitles.

Scope: ``docs/sweeps/APPLE_IAP_STOREKIT_SCOPE_RECON.md`` §10.1 (design a1).

This module owns exactly one question: **given a server-verified Apple
transaction, which household — if any — does it entitle?** It does not verify
signatures (that is the App Store Server library, item 3), does not talk to
Apple, and does not decide product/pricing.

★ Why this is its own module and not part of ``services.py``: ``services.py`` is
the Stripe lifecycle. Binding is the one piece of Apple handling that is pure
policy with no network, which makes it the piece worth testing exhaustively and
keeping legible. Same split as ``reporting.py`` for the Play side.

---

## The threat this module exists to stop

Apple's durable key, ``originalTransactionId``, is scoped to an **Apple ID**.
Our durable key is a **household** (``Household.owner`` is a OneToOne, so one
user owns exactly one household). One Apple ID can sign into any number of
HouseHeld accounts. So without a binding policy, one purchased subscription
could entitle unlimited households.

★ This is the ``#672`` entitlement-bleed surface again and it is **worse**:
``#672`` was a stale in-memory flag on the client that the server correctly
overrode. Here, a bad bind makes the **server itself** wrong, and no client fix
can recover it.

## The policy — first bind wins; transfer is explicit; never double-entitle

1. **Server-verified input only.** Every function here takes an already-verified
   transaction. A client may *trigger* a bind; it may never *assert* one. In
   particular a device-local ``Transaction.currentEntitlements`` read may only
   cause us to go and verify — it is never itself evidence.
2. **Bind on first verified transaction**, idempotently. Re-presenting the same
   series for the same household is the renewal path: silent no-op.
3. ★ **A collision REFUSES and RECORDS. It never auto-transfers.** Automatic
   transfer is both the abuse vector and a way to strip a paying family's access
   through no action of their own. Refusing is recoverable; silently moving an
   entitlement is not.
4. ★ **``appAccountToken`` is a hint, never the key.** Resolution order is
   ``originalTransactionId`` → ``appAccountToken`` → the authenticated caller.
   Never the reverse: StoreKit has a documented defect where the token reports a
   stale first value, and legitimate transactions arrive with no token at all
   (renewals predating the field, restores, some Ask-to-Buy paths).
5. **Unbinding is explicit.** Nothing here unbinds as a side effect.
   ``release_binding_for_household`` is the only primitive that does it.
6. ★ **Household deletion releases the binding — already, via the existing
   CASCADE.** ``HouseholdSubscription.household`` is
   ``OneToOneField(on_delete=CASCADE)``, so a full-account deletion drops the
   whole row and with it the claim on the ``originalTransactionId``. No extra
   wiring was added, because none is needed.

   ★ But it is load-bearing and invisible, so it is **pinned by a test**
   (``test_household_deletion_releases_the_apple_binding``). If that FK ever
   became ``SET_NULL`` or ``PROTECT``, a deleted household would keep its claim
   forever and that Apple ID could never subscribe again — the customer would be
   permanently locked out of the product by their own account deletion, with no
   self-service fix and nothing in the code to explain why.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import datetime

import sentry_sdk
from django.db import IntegrityError, transaction

from apps.users.models import Household

from .models import AppleBindingConflict, HouseholdSubscription

logger = logging.getLogger(__name__)


class AppleBindingError(Exception):
    """Base for binding refusals. Carries a client-safe ``code``."""

    code = "apple_binding_error"


class AppleSubscriptionAlreadyBoundError(AppleBindingError):
    """The series is bound to a different household — policy rule 3.

    ★ The message is user-facing and is deliberately written as an
    account-recovery prompt rather than an accusation. The commonest cause by
    far is a parent who forgot their password and made a second account, not
    someone sharing a subscription. Accusatory copy would insult the majority to
    address the minority — and the minority is already blocked either way.
    """

    code = "apple_subscription_already_bound"

    def __init__(self) -> None:
        super().__init__(
            "This Apple subscription is already active on another HouseHeld "
            "account. If that account is yours, sign in to it to keep using "
            "your subscription — you will not be charged twice. If you need "
            "help getting back in, contact support."
        )


@dataclass(frozen=True)
class VerifiedAppleTransaction:
    """A transaction whose signature has ALREADY been verified.

    ★ The type is the contract: constructing one asserts that the JWS was
    checked against Apple's root certificates. Item 3 builds the only
    constructor that is allowed to do that. Nothing in this module re-checks,
    and nothing outside the verifier should build one.
    """

    original_transaction_id: str
    product_id: str
    expires_at: datetime | None
    environment: str
    app_account_token: uuid.UUID | None = None
    is_revoked: bool = False
    # ★ D12: tri-state. `None` = "this payload carries no renewal info" (every
    # client-sync transaction), and must NOT be written over a value a
    # notification already established. See `to_verified_transaction`.
    auto_renew: bool | None = None


def ensure_account_token(subscription: HouseholdSubscription) -> uuid.UUID:
    """Return this household's ``appAccountToken``, minting it on first use.

    Stable per household by design — see the field docstring on the model for
    why a per-purchase token would be actively harmful given StoreKit's
    stale-token defect.
    """
    if subscription.apple_account_token is None:
        subscription.apple_account_token = uuid.uuid4()
        subscription.save(update_fields=["apple_account_token"])
    return subscription.apple_account_token


def resolve_household(
    txn: VerifiedAppleTransaction,
    *,
    fallback: Household | None = None,
) -> Household | None:
    """Policy rule 4 — which household does this transaction belong to?

    Order is ``originalTransactionId`` → ``appAccountToken`` → ``fallback``
    (the authenticated caller). Returns ``None`` when nothing resolves, which
    the caller must treat as "cannot bind", never as "bind to anyone".
    """
    if txn.original_transaction_id:
        bound = (
            HouseholdSubscription.objects.filter(apple_original_transaction_id=txn.original_transaction_id)
            .select_related("household")
            .first()
        )
        if bound is not None:
            return bound.household

    if txn.app_account_token is not None:
        by_token = (
            HouseholdSubscription.objects.filter(apple_account_token=txn.app_account_token)
            .select_related("household")
            .first()
        )
        if by_token is not None:
            return by_token.household

    return fallback


def _record_conflict(
    *,
    txn: VerifiedAppleTransaction,
    incumbent: Household | None,
    claimant: Household | None,
    source: str,
) -> AppleBindingConflict:
    conflict = AppleBindingConflict.objects.create(
        apple_original_transaction_id=txn.original_transaction_id,
        incumbent_household=incumbent,
        claimant_household=claimant,
        source=source,
        apple_environment=txn.environment,
        metadata={"product_id": txn.product_id},
    )
    # Surfaced, not just stored: a refusal turns away a real customer, so it
    # must reach someone. `capture_message` rather than an exception — this is
    # a policy outcome, not a crash.
    #
    # ★ No PII in the payload: household ids and an Apple product id only. No
    # email, no child data. (COPPA — apps/compliance, and CLAUDE.md security.)
    sentry_sdk.capture_message(
        "Apple subscription binding refused: already bound to another household",
        level="warning",
    )
    logger.warning(
        "Apple binding refused: series already bound (incumbent=%s claimant=%s source=%s)",
        getattr(incumbent, "pk", None),
        getattr(claimant, "pk", None),
        source,
    )
    return conflict


class _CollisionDetectedError(Exception):
    """Internal control flow only — never escapes this module.

    Exists so the collision can unwind the locked write block WITHOUT the
    conflict record being caught in the same rollback. See ``bind_transaction``.
    """

    def __init__(self, incumbent: Household | None) -> None:
        super().__init__("collision")
        self.incumbent = incumbent


def bind_transaction(
    *,
    txn: VerifiedAppleTransaction,
    household: Household,
    source: str = AppleBindingConflict.Source.NOTIFICATION,
) -> HouseholdSubscription:
    """Bind a verified Apple transaction to ``household`` and mirror its state.

    Policy rules 1–3. Raises :class:`AppleSubscriptionAlreadyBoundError` when the
    series already belongs to a different household.

    ★ **Why the write is in a nested helper instead of decorating this function.**
    The obvious shape — ``@transaction.atomic`` on this function, record the
    conflict, raise — is wrong in a way that tests catch and review would not:
    the exception unwinds the atomic block, so **the conflict row is rolled back
    by the very refusal it exists to record.** The audit would be silently empty
    exactly when it mattered. So the locked write lives in ``_bind_locked``, and
    the conflict is recorded out here, after that block has already unwound.

    ★ **Caller constraint that follows from this** (item 3, the ASSN endpoint):
    do NOT wrap this call in an outer ``atomic`` block that then rolls back. The
    conflict row is written in whatever transaction is current, so an outer
    rollback loses it again. Same family as the placement rule on
    ``reporting.py`` — durable record first, side effects after.

    ★ Row-locked AND constraint-backed, not merely checked: Apple delivers
    notifications **at least once** and may deliver concurrently, so two racing
    deliveries could both pass a bare existence check. ``select_for_update``
    handles the common case; ``unique_apple_original_transaction_id`` is what
    makes the race impossible rather than unlikely.
    """
    if not txn.original_transaction_id:
        raise AppleBindingError("Transaction carries no originalTransactionId.")

    try:
        return _bind_locked(txn=txn, household=household)
    except _CollisionDetectedError as collision:
        _record_conflict(
            txn=txn,
            incumbent=collision.incumbent,
            claimant=household,
            source=source,
        )
        raise AppleSubscriptionAlreadyBoundError() from None


def bind_client_sync(
    *,
    txn: VerifiedAppleTransaction,
    household: Household,
) -> HouseholdSubscription:
    """Bind on the CLIENT-SYNC path, where the caller must own the series.

    ★ **#773 — why this exists as a separate entry point.** The client-sync path
    used to do::

        resolved = resolve_household(txn, fallback=household)
        bind_transaction(txn=txn, household=resolved or household, ...)

    ``resolve_household`` returns the household the series is **already bound
    to**, and that value was then handed to ``bind_transaction`` as the
    household to bind to. Its collision check is ``incumbent.household_id !=
    household.pk`` — so it was comparing the incumbent against itself and could
    never fire. ``AppleSubscriptionAlreadyBoundError`` was unreachable on the
    one path that needed it most.

    The caller therefore got **200**. The app read 200 as delivery and called
    ``finishTransaction``, which tells Apple to stop re-presenting the
    transaction — permanently. A customer whose Apple ID was already attached to
    another HouseHeld account could pay, receive nothing, and have no way back.

    ★ The distinction this function draws: ``resolve_household`` answers *"whose
    series is this?"*, which is the right question for a NOTIFICATION (nobody is
    asking; we are attributing). It is the wrong question for a client sync,
    where someone specific IS asking and the answer must be about **them**. Same
    resolution, two different questions — conflating them is the whole defect.

    ★ The refused claimant is **not** bound, and the incumbent is **not**
    re-bound on their behalf. The rightful owner still gets there through their
    own sync or the notification, and a caller cannot trigger writes to another
    household's row by presenting a transaction.

    ★ ``bind_transaction`` below is passed the **caller**, which is what makes
    its own collision check meaningful here rather than tautological. It is
    defence in depth against a race between the check above and the write: two
    claimants arriving together both pass this check, and the row lock plus the
    unique constraint stop the second one.
    """
    resolved = resolve_household(txn, fallback=household)
    if resolved is not None and resolved.pk != household.pk:
        # ★ Recorded BEFORE the raise and outside any atomic block we control —
        # the same placement rule `bind_transaction` documents. A conflict row
        # rolled back by the refusal it exists to record is an audit that is
        # empty exactly when it matters.
        _record_conflict(
            txn=txn,
            incumbent=resolved,
            claimant=household,
            source=AppleBindingConflict.Source.CLIENT_SYNC,
        )
        raise AppleSubscriptionAlreadyBoundError()

    return bind_transaction(
        txn=txn,
        household=household,
        source=AppleBindingConflict.Source.CLIENT_SYNC,
    )


@transaction.atomic
def _bind_locked(
    *,
    txn: VerifiedAppleTransaction,
    household: Household,
) -> HouseholdSubscription:
    """The locked read-then-write. Raises ``_CollisionDetectedError``; records nothing."""
    incumbent = (
        HouseholdSubscription.objects.select_for_update()
        .filter(apple_original_transaction_id=txn.original_transaction_id)
        .select_related("household")
        .first()
    )

    if incumbent is not None and incumbent.household_id != household.pk:
        raise _CollisionDetectedError(incumbent.household)

    sub, _ = HouseholdSubscription.objects.select_for_update().get_or_create(household=household)

    # Rule 2: same household re-presenting the series is the renewal path. It
    # still refreshes the mirrored state below — a renewal is exactly how
    # `apple_expires_at` moves forward.
    sub.provider = HouseholdSubscription.Provider.APPLE
    sub.apple_original_transaction_id = txn.original_transaction_id
    sub.apple_product_id = txn.product_id
    sub.apple_expires_at = txn.expires_at
    sub.apple_environment = txn.environment
    sub.apple_is_revoked = txn.is_revoked
    # ★ D12. Only write what the payload actually told us. A bare JWSTransaction
    # (the client-sync path) carries no renewal info, and stamping the old
    # `True` default here is what silently reverted a customer who had genuinely
    # cancelled back to "renewing".
    fields = [
        "provider",
        "apple_original_transaction_id",
        "apple_product_id",
        "apple_expires_at",
        "apple_environment",
        "apple_is_revoked",
        "apple_account_token",
    ]
    if txn.auto_renew is not None:
        sub.apple_auto_renew = txn.auto_renew
        fields.append("apple_auto_renew")
    if txn.app_account_token is not None and sub.apple_account_token is None:
        # Adopt the token the purchase actually carried, but never overwrite one
        # we already minted — that would orphan every earlier transaction.
        sub.apple_account_token = txn.app_account_token

    try:
        sub.save(update_fields=fields)
    except IntegrityError:
        # The constraint caught a race the SELECT could not see (a concurrent
        # delivery bound the series between our lock and our write). Funnel it
        # into the same path as a detected collision so callers have exactly one
        # outcome to handle — and so the conflict is recorded outside this
        # rolled-back block, same as the checked case.
        raise _CollisionDetectedError(None) from None

    return sub


def release_binding_for_household(household: Household) -> bool:
    """Policy rule 5 — the EXPLICIT unbind. Returns True if a binding existed.

    ★ Deliberately NOT wired into account deletion: that path is already covered
    by the ``CASCADE`` on ``HouseholdSubscription.household`` (see rule 6 in the
    module docstring), and calling this there as well would be redundant code
    implying a guarantee it does not provide.

    This exists for the one case the policy does allow — a support-initiated
    transfer, where an Apple subscription legitimately needs to move households
    (a genuine second account, a family reorganisation). It is a primitive, not
    a flow: nothing calls it automatically, and whatever does call it owes an
    audit record of who authorised the move.

    ★ Does releasing bindings reopen the abuse vector? Bounded, and acceptably:
    each cycle costs an entire household, and Apple still bills one subscription
    which still entitles one household at a time. Permanent lockout of honest
    customers is the larger harm.
    """
    sub = HouseholdSubscription.objects.filter(household=household).first()
    if sub is None or not sub.apple_original_transaction_id:
        return False
    sub.apple_original_transaction_id = ""
    sub.apple_expires_at = None
    sub.apple_is_revoked = False
    sub.save(
        update_fields=[
            "apple_original_transaction_id",
            "apple_expires_at",
            "apple_is_revoked",
        ]
    )
    return True
