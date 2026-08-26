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
 * The `detail` string the server sent, or null. Checkout's failure bodies are
 * all `{detail, code?}` (apps/subscriptions/views.py), so this covers every
 * case the user can actually be in — "You already have an active
 * subscription.", "User has no household yet." A DRF field-validation 400
 * (`{field: [msg]}`) is a malformed client payload, not a user situation, and
 * correctly falls through to the generic fallback.
 */
function serverDetail(err: unknown): string | null {
  const data = (err as { response?: { data?: unknown } } | null | undefined)?.response?.data;
  if (data && typeof data === 'object') {
    const detail = (data as { detail?: unknown }).detail;
    if (typeof detail === 'string' && detail.trim() !== '') return detail;
  }
  return null;
}

/**
 * Human copy for a failed POST /subscriptions/checkout/. A 409 means the
 * household already holds a live subscription — say that, instead of
 * axios's raw "Request failed with status code 409". Every other failure
 * keeps the server's own message so real errors aren't swallowed.
 *
 * ★ ERROR_MESSAGE_SWEEP #3 — this used to end in `err.message`, which
 * defeated the sentence above: `AxiosError` IS an `Error`, and its `.message`
 * is precisely axios's own "Request failed with status code 500" /
 * "Network Error". The intent was always to surface the SERVER's message;
 * `err.message` never was one. Read `response.data.detail` instead, and fall
 * back to plain copy when the server said nothing usable (opaque 5xx, HTML
 * error page, dropped connection) — this is the signup path a reviewer walks.
 */
export function checkoutErrorMessage(err: unknown): string {
  if (checkoutErrorStatus(err) === 409) return ALREADY_SUBSCRIBED_MESSAGE;
  return serverDetail(err) ?? CHECKOUT_FALLBACK_MESSAGE;
}
