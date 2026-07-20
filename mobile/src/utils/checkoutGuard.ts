import type { SubscriptionStatus } from '../types';

/**
 * Client mirror of the backend's CHECKOUT_BLOCKING_STATUSES
 * (apps/subscriptions/views.py: TRIALING / ACTIVE / PAST_DUE — all of
 * which POST /subscriptions/checkout/ rejects with 409). The store maps
 * those server statuses onto exactly two UI statuses: trialing → 'trial',
 * active and past_due → 'active' (see mapSubscriptionToUi in
 * subscriptionStore.ts), so this two-value check is the complete set.
 */
export function isAlreadySubscribed(status: SubscriptionStatus | null | undefined): boolean {
  return status === 'trial' || status === 'active';
}

export const ALREADY_SUBSCRIBED_MESSAGE = 'You already have an active subscription.';

const CHECKOUT_FALLBACK_MESSAGE = 'Could not start checkout. Please try again.';

/** Duck-typed rather than axios.isAxiosError — the shape check is all we need. */
export function checkoutErrorStatus(err: unknown): number | undefined {
  return (err as { response?: { status?: number } } | null)?.response?.status;
}

/**
 * Human copy for a failed POST /subscriptions/checkout/. A 409 means the
 * household already holds a live subscription — say that, instead of
 * axios's raw "Request failed with status code 409". Every other failure
 * keeps its own message so real errors aren't swallowed.
 */
export function checkoutErrorMessage(err: unknown): string {
  if (checkoutErrorStatus(err) === 409) return ALREADY_SUBSCRIBED_MESSAGE;
  return err instanceof Error ? err.message : CHECKOUT_FALLBACK_MESSAGE;
}
