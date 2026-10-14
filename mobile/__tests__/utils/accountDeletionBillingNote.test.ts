/**
 * Sweep S-31 — the Delete Account confirm says what happens to billing.
 * Stripe: we cancel it as part of the deletion. Apple: we can't, so the
 * parent is told where to cancel before the account (and this app) is gone.
 */
import {
  accountDeletionBillingNote,
  DELETION_NOTE_APPLE,
  DELETION_NOTE_STRIPE,
} from '../../src/utils/accountDeletionBillingNote';

describe('accountDeletionBillingNote', () => {
  it('tells an Apple-billed family the subscription is NOT cancelled, and where to cancel', () => {
    expect(
      accountDeletionBillingNote({
        provider: 'apple',
        status: 'active',
        isEntitled: true,
        isBillingManaged: false,
      })
    ).toBe(DELETION_NOTE_APPLE);
  });

  it('tells a Stripe-billed family the subscription is cancelled with the account', () => {
    expect(
      accountDeletionBillingNote({
        provider: 'stripe',
        status: 'trialing',
        isEntitled: true,
        isBillingManaged: true,
      })
    ).toBe(DELETION_NOTE_STRIPE);
  });

  it('says nothing when there is nothing billing', () => {
    expect(
      accountDeletionBillingNote({
        provider: 'stripe',
        status: 'none',
        isEntitled: false,
        isBillingManaged: false,
      })
    ).toBeNull();
    expect(
      accountDeletionBillingNote({
        provider: 'stripe',
        status: 'canceled',
        isEntitled: false,
        isBillingManaged: true,
      })
    ).toBeNull();
  });
});
