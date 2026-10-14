import type { ApiSubscriptionDetail } from '../services/subscriptions';

/**
 * What deleting the account does to billing, for the Delete Account confirm
 * (sweep S-31). The server now cancels a Stripe subscription before it
 * deletes anything; an Apple subscription is Apple's, and only the parent can
 * cancel it — so they must be told before they confirm, not after the account
 * (and this app's subscription screen) is gone.
 *
 * Copy is PROPOSED in the S-31 PR for Leke's sign-off.
 */
export const DELETION_NOTE_STRIPE =
  "Your HouseHeld subscription is cancelled at the same time, so you won't be charged again.";
export const DELETION_NOTE_APPLE =
  "Your subscription is billed by Apple, so deleting your account doesn't cancel it. Cancel it in Settings → your name → Subscriptions.";

export function accountDeletionBillingNote(
  sub: Pick<ApiSubscriptionDetail, 'provider' | 'status' | 'isEntitled' | 'isBillingManaged'>
): string | null {
  if (sub.provider === 'apple') return sub.isEntitled ? DELETION_NOTE_APPLE : null;
  if (sub.isBillingManaged && sub.status !== 'canceled') return DELETION_NOTE_STRIPE;
  return null;
}
