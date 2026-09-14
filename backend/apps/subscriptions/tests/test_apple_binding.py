"""Apple StoreKit binding policy — the anti-bleed surface.

Design a1, docs/sweeps/APPLE_IAP_STOREKIT_SCOPE_RECON.md §10.1.

★ What these tests are really guarding: one Apple subscription must entitle at
most ONE household, forever. `Household.owner` is a OneToOne so a user owns one
household, but one *Apple ID* can sign into unlimited HouseHeld accounts — so
the only thing standing between a single $7.99 subscription and unlimited free
households is the policy in `apple.py` and the DB constraint behind it.

This is the `#672` entitlement-bleed surface doubled: there, a stale client flag
was overridden by a correct server; here a bad bind makes the SERVER wrong, and
no client fix can recover it.
"""

from __future__ import annotations

import uuid
from datetime import timedelta

import pytest
from django.db import IntegrityError, transaction
from django.test import override_settings
from django.utils import timezone

from apps.subscriptions.apple import (
    AppleSubscriptionAlreadyBoundError,
    VerifiedAppleTransaction,
    bind_transaction,
    ensure_account_token,
    release_binding_for_household,
    resolve_household,
)
from apps.subscriptions.models import AppleBindingConflict, HouseholdSubscription
from factories.subscriptions import HouseholdSubscriptionFactory
from factories.users import HouseholdFactory

pytestmark = pytest.mark.django_db

PROD = "Production"
SANDBOX = "Sandbox"

# Apple's originalTransactionId for the series under test. A constant rather
# than a repeated literal partly for readability and partly for formatter
# stability: the pre-commit ruff (0.4.4) and the CI ruff (0.15.2) disagree about
# wrapping in the ~100-120 char band, so long lines get reformatted back and
# forth forever (reference_ruff_precommit_ci_skew). Short lines sidestep it.
SERIES = "2000000111111111"


def _txn(
    *,
    original_transaction_id: str = SERIES,
    product_id: str = "com.benmore.househeld.sub.monthly",
    # Days from now, so the default is computed at CALL time rather than import
    # time. `None` means "no expiry recorded at all", which is a distinct state
    # from "expired" and has its own test.
    expires_in_days: float | None = 30,
    environment: str = PROD,
    app_account_token: uuid.UUID | None = None,
    is_revoked: bool = False,
    auto_renew: bool = True,
) -> VerifiedAppleTransaction:
    return VerifiedAppleTransaction(
        original_transaction_id=original_transaction_id,
        product_id=product_id,
        expires_at=(None if expires_in_days is None else timezone.now() + timedelta(days=expires_in_days)),
        environment=environment,
        app_account_token=app_account_token,
        is_revoked=is_revoked,
        auto_renew=auto_renew,
    )


# ---------------------------------------------------------------------------
# Entitlement resolution
# ---------------------------------------------------------------------------


class TestAppleEntitled:
    def test_a_live_apple_subscription_entitles(self):
        sub = HouseholdSubscriptionFactory()
        bind_transaction(txn=_txn(), household=sub.household)
        sub.refresh_from_db()

        assert sub.apple_entitled is True
        assert sub.is_entitled is True

    def test_expired_does_not_entitle(self):
        sub = HouseholdSubscriptionFactory()
        bind_transaction(
            txn=_txn(expires_in_days=-1),
            household=sub.household,
        )
        sub.refresh_from_db()

        assert sub.apple_entitled is False
        assert sub.is_entitled is False

    def test_revoked_does_not_entitle_even_with_a_future_expiry(self):
        """A refund revokes immediately; the expiry date does not move."""
        sub = HouseholdSubscriptionFactory()
        bind_transaction(
            txn=_txn(is_revoked=True, expires_in_days=30),
            household=sub.household,
        )
        sub.refresh_from_db()

        assert sub.apple_expires_at > timezone.now(), "precondition: expiry is still future"
        assert sub.apple_entitled is False

    def test_no_expiry_recorded_does_not_entitle(self):
        """Never-verified is not entitled. Fail closed."""
        sub = HouseholdSubscriptionFactory()
        bind_transaction(txn=_txn(expires_in_days=None), household=sub.household)
        sub.refresh_from_db()

        assert sub.apple_entitled is False

    def test_auto_renew_off_still_entitles_until_expiry(self):
        """Cancelling keeps access to the end of the paid period."""
        sub = HouseholdSubscriptionFactory()
        bind_transaction(txn=_txn(auto_renew=False), household=sub.household)
        sub.refresh_from_db()

        assert sub.apple_auto_renew is False
        assert sub.apple_entitled is True

    # ★ The pk_test trap, in a new costume.

    def test_a_sandbox_transaction_never_entitles_on_production(self):
        """★ THE environment guard. Sandbox purchases are free and anyone can
        make one — without this, a sandbox transaction aimed at the production
        webhook is a free subscription for whoever asked.
        """
        sub = HouseholdSubscriptionFactory()
        bind_transaction(txn=_txn(environment=SANDBOX), household=sub.household)
        sub.refresh_from_db()

        assert sub.apple_expires_at > timezone.now(), "precondition: otherwise live"
        assert sub.apple_is_revoked is False, "precondition: not revoked"
        assert sub.apple_entitled is False, "a Sandbox transaction must not entitle on Production"

    @override_settings(APPLE_IAP_ENVIRONMENT=SANDBOX)
    def test_the_same_sandbox_transaction_does_entitle_on_a_sandbox_deployment(self):
        """Positive control for the guard above.

        Without this, `apple_entitled is False` in the previous test could be
        passing for any unrelated reason and the guard could be inert.
        """
        sub = HouseholdSubscriptionFactory()
        bind_transaction(txn=_txn(environment=SANDBOX), household=sub.household)
        sub.refresh_from_db()

        assert sub.apple_entitled is True

    def test_an_unreadable_environment_never_entitles(self):
        sub = HouseholdSubscriptionFactory()
        bind_transaction(txn=_txn(environment=""), household=sub.household)
        sub.refresh_from_db()

        assert sub.apple_entitled is False


class TestIsEntitledStaysOneDefinition:
    def test_stripe_only_household_is_unaffected_by_the_apple_columns(self):
        """The whole point of extending this model rather than adding another."""
        sub = HouseholdSubscriptionFactory(active=True)

        assert sub.apple_entitled is False
        assert sub.stripe_entitled is True
        assert sub.is_entitled is True

    def test_apple_entitles_a_household_whose_stripe_status_is_none(self):
        sub = HouseholdSubscriptionFactory(status=HouseholdSubscription.Status.NONE)
        bind_transaction(txn=_txn(), household=sub.household)
        sub.refresh_from_db()

        assert sub.stripe_entitled is False
        assert sub.is_entitled is True

    def test_both_providers_live_is_or_not_xor(self):
        """Double-billed is a remediation ticket, not a reason to deny access."""
        sub = HouseholdSubscriptionFactory(active=True)
        bind_transaction(txn=_txn(), household=sub.household)
        sub.refresh_from_db()

        assert sub.stripe_entitled is True
        assert sub.apple_entitled is True
        assert sub.is_entitled is True


# ---------------------------------------------------------------------------
# The collision policy
# ---------------------------------------------------------------------------


class TestBindingCollision:
    def test_first_bind_wins(self):
        a = HouseholdSubscriptionFactory().household
        bind_transaction(txn=_txn(), household=a)

        held = HouseholdSubscription.objects.get(apple_original_transaction_id=SERIES)
        assert held.household_id == a.pk

    def test_rebinding_the_same_series_to_the_same_household_is_an_idempotent_no_op(self):
        """The renewal path — and it must still move the expiry forward."""
        sub = HouseholdSubscriptionFactory()
        bind_transaction(txn=_txn(), household=sub.household)

        later = timezone.now() + timedelta(days=60)
        bind_transaction(txn=_txn(expires_in_days=60), household=sub.household)

        sub.refresh_from_db()
        assert sub.apple_expires_at.date() == later.date()
        assert AppleBindingConflict.objects.count() == 0, "a renewal is not a conflict"

    def test_a_second_household_presenting_the_same_series_is_refused(self):
        a = HouseholdSubscriptionFactory().household
        b = HouseholdSubscriptionFactory().household
        bind_transaction(txn=_txn(), household=a)

        with pytest.raises(AppleSubscriptionAlreadyBoundError):
            bind_transaction(txn=_txn(), household=b)

    def test_the_refused_household_gains_no_entitlement(self):
        a = HouseholdSubscriptionFactory().household
        b_sub = HouseholdSubscriptionFactory()
        bind_transaction(txn=_txn(), household=a)

        with pytest.raises(AppleSubscriptionAlreadyBoundError):
            bind_transaction(txn=_txn(), household=b_sub.household)

        b_sub.refresh_from_db()
        assert b_sub.apple_original_transaction_id == ""
        assert b_sub.apple_entitled is False
        assert b_sub.is_entitled is False

    def test_the_incumbent_keeps_its_entitlement(self):
        """★ The reason we refuse instead of transferring: a paying family must
        not lose access because someone else presented their receipt.
        """
        a_sub = HouseholdSubscriptionFactory()
        b = HouseholdSubscriptionFactory().household
        bind_transaction(txn=_txn(), household=a_sub.household)

        with pytest.raises(AppleSubscriptionAlreadyBoundError):
            bind_transaction(txn=_txn(), household=b)

        a_sub.refresh_from_db()
        assert a_sub.apple_original_transaction_id == SERIES
        assert a_sub.apple_entitled is True

    def test_a_refusal_records_a_conflict_row(self):
        a = HouseholdSubscriptionFactory().household
        b = HouseholdSubscriptionFactory().household
        bind_transaction(txn=_txn(), household=a)

        with pytest.raises(AppleSubscriptionAlreadyBoundError):
            bind_transaction(txn=_txn(), household=b, source=AppleBindingConflict.Source.RESTORE)

        conflict = AppleBindingConflict.objects.get()
        assert conflict.apple_original_transaction_id == SERIES
        assert conflict.incumbent_household_id == a.pk
        assert conflict.claimant_household_id == b.pk
        assert conflict.source == AppleBindingConflict.Source.RESTORE

    def test_the_refusal_message_points_at_account_recovery_not_accusation(self):
        """★ The likeliest cause is a duplicate signup, not subscription sharing.

        Pinned as an assertion because this is user-facing copy on a money path:
        accusatory wording would insult the majority to address a minority who
        are blocked either way.
        """
        a = HouseholdSubscriptionFactory().household
        b = HouseholdSubscriptionFactory().household
        bind_transaction(txn=_txn(), household=a)

        with pytest.raises(AppleSubscriptionAlreadyBoundError) as exc:
            bind_transaction(txn=_txn(), household=b)

        message = str(exc.value)
        assert "sign in" in message.lower(), "must offer the recovery path"
        assert "not be charged twice" in message.lower(), "must defuse the billing fear"
        for accusation in ("fraud", "abuse", "not allowed", "violation"):
            assert accusation not in message.lower(), f"accusatory wording: {accusation!r}"


class TestTheDatabaseConstraintIsTheRealGuard:
    """★ The service-layer check can lose a race; the constraint cannot.

    Apple delivers notifications AT LEAST ONCE and may deliver concurrently, so
    two racing deliveries could both pass a read-then-write existence check.
    These tests bypass `bind_transaction` deliberately to prove the DB refuses
    on its own — if the constraint were dropped, the policy tests above would
    still pass and this class is the only thing that would fail.
    """

    def test_two_rows_cannot_share_an_original_transaction_id(self):
        a = HouseholdSubscriptionFactory()
        b = HouseholdSubscriptionFactory()
        a.apple_original_transaction_id = SERIES
        a.save(update_fields=["apple_original_transaction_id"])

        b.apple_original_transaction_id = SERIES
        with pytest.raises(IntegrityError), transaction.atomic():
            b.save(update_fields=["apple_original_transaction_id"])

    def test_blank_does_not_collide_so_stripe_only_households_coexist(self):
        """Negative control. If the constraint were not partial, the second
        Stripe-only household in the system would fail to save.
        """
        HouseholdSubscriptionFactory()
        HouseholdSubscriptionFactory()
        HouseholdSubscriptionFactory()

        assert HouseholdSubscription.objects.filter(apple_original_transaction_id="").count() == 3

    def test_two_rows_cannot_share_an_account_token(self):
        a = HouseholdSubscriptionFactory()
        b = HouseholdSubscriptionFactory()
        token = uuid.uuid4()
        a.apple_account_token = token
        a.save(update_fields=["apple_account_token"])

        b.apple_account_token = token
        with pytest.raises(IntegrityError), transaction.atomic():
            b.save(update_fields=["apple_account_token"])

    def test_null_tokens_do_not_collide(self):
        """Negative control for the nullable-unique constraint."""
        HouseholdSubscriptionFactory()
        HouseholdSubscriptionFactory()

        assert HouseholdSubscription.objects.filter(apple_account_token__isnull=True).count() == 2


# ---------------------------------------------------------------------------
# Resolution order (policy rule 4)
# ---------------------------------------------------------------------------


class TestResolutionOrder:
    def test_original_transaction_id_wins_over_a_contradicting_token(self):
        """★ StoreKit has a documented defect where `appAccountToken` reports a
        stale FIRST value on later purchases. If the token outranked the series
        id, that defect would silently move entitlements between households.
        """
        bound = HouseholdSubscriptionFactory()
        other = HouseholdSubscriptionFactory()
        bind_transaction(txn=_txn(), household=bound.household)

        stale_token = ensure_account_token(other)

        resolved = resolve_household(_txn(app_account_token=stale_token))

        assert resolved == bound.household, "the series id must outrank the token"

    def test_token_resolves_when_the_series_is_unknown(self):
        sub = HouseholdSubscriptionFactory()
        token = ensure_account_token(sub)

        resolved = resolve_household(_txn(original_transaction_id="2000000999999999", app_account_token=token))

        assert resolved == sub.household

    def test_falls_back_to_the_caller_when_nothing_else_resolves(self):
        caller = HouseholdFactory()

        resolved = resolve_household(_txn(original_transaction_id="2000000999999999"), fallback=caller)

        assert resolved == caller

    def test_returns_none_rather_than_guessing(self):
        """ "Cannot bind" must never degrade into "bind to anyone"."""
        assert resolve_household(_txn(original_transaction_id="2000000999999999")) is None


class TestAccountToken:
    def test_is_minted_once_and_reused(self):
        """★ Stable per household, NOT per purchase — that is what makes
        StoreKit's stale-token defect harmless rather than dangerous.
        """
        sub = HouseholdSubscriptionFactory()

        first = ensure_account_token(sub)
        second = ensure_account_token(sub)

        assert first == second

    def test_is_not_the_household_id(self):
        """★ Reusing household.id would ship an internal identifier to Apple and
        could never be rotated to break a binding.
        """
        sub = HouseholdSubscriptionFactory()

        assert ensure_account_token(sub) != sub.household_id

    def test_binding_adopts_a_purchase_token_but_never_overwrites_one_we_minted(self):
        sub = HouseholdSubscriptionFactory()
        ours = ensure_account_token(sub)

        bind_transaction(txn=_txn(app_account_token=uuid.uuid4()), household=sub.household)

        sub.refresh_from_db()
        assert sub.apple_account_token == ours, "overwriting would orphan earlier transactions"


# ---------------------------------------------------------------------------
# Release paths
# ---------------------------------------------------------------------------


class TestReleasingABinding:
    def test_household_deletion_releases_the_apple_binding(self):
        """★ PINS AN INVISIBLE GUARANTEE — read this before changing the FK.

        `HouseholdSubscription.household` is `on_delete=CASCADE`, so deleting a
        household drops the row and frees the `originalTransactionId`. Nothing
        in `apple.py` does this explicitly; it is purely a property of the FK.

        If that FK became SET_NULL or PROTECT, a deleted household would keep
        its claim forever and that Apple ID could never subscribe again — the
        customer permanently locked out of the product by their own account
        deletion, with no self-service fix. This test is the only thing that
        would notice.
        """
        household = HouseholdSubscriptionFactory().household
        bind_transaction(txn=_txn(), household=household)
        claimed = HouseholdSubscription.objects.filter(apple_original_transaction_id=SERIES).exists()
        assert claimed, "precondition: the series is bound"

        household.delete()

        # ★ Split across two statements deliberately. As a single
        # `assert <long expr>, "msg"` the pre-commit ruff (0.4.4) and the CI
        # ruff (0.15.2) format it differently and reformat it back and forth
        # forever — see reference_ruff_precommit_ci_skew. Short statements are
        # the only shape both versions agree on.
        still_claimed = HouseholdSubscription.objects.filter(apple_original_transaction_id=SERIES).exists()
        assert not still_claimed, "the Apple ID would be locked out of the product forever"

    def test_after_deletion_the_same_apple_id_can_bind_to_a_new_household(self):
        """The consequence that actually matters to a customer."""
        old = HouseholdSubscriptionFactory().household
        bind_transaction(txn=_txn(), household=old)
        old.delete()

        fresh = HouseholdSubscriptionFactory().household
        bind_transaction(txn=_txn(), household=fresh)

        assert HouseholdSubscription.objects.get(apple_original_transaction_id=SERIES).household_id == fresh.pk

    def test_conflict_rows_survive_the_deletion_of_both_households(self):
        """SET_NULL on both FKs — the evidence of a refusal outlives the data."""
        a = HouseholdSubscriptionFactory().household
        b = HouseholdSubscriptionFactory().household
        bind_transaction(txn=_txn(), household=a)
        with pytest.raises(AppleSubscriptionAlreadyBoundError):
            bind_transaction(txn=_txn(), household=b)

        a.delete()
        b.delete()

        conflict = AppleBindingConflict.objects.get()
        assert conflict.incumbent_household_id is None
        assert conflict.claimant_household_id is None
        assert conflict.apple_original_transaction_id == SERIES

    def test_explicit_release_frees_the_series(self):
        sub = HouseholdSubscriptionFactory()
        bind_transaction(txn=_txn(), household=sub.household)

        assert release_binding_for_household(sub.household) is True

        sub.refresh_from_db()
        assert sub.apple_original_transaction_id == ""
        assert sub.apple_entitled is False

    def test_explicit_release_is_a_no_op_when_there_is_no_binding(self):
        sub = HouseholdSubscriptionFactory()

        assert release_binding_for_household(sub.household) is False
