// Humanized copy for Stripe PaymentSheet errors on the VPC (COPPA
// verification) path — Group D recon §4 / B5.
//
// PaymentSheet failures surface `{ code, message }` where `message` is
// whatever Stripe produced. Sometimes that is genuine end-user copy
// ("Your card was declined.", "Your card has insufficient funds.") — the
// most useful thing we can show, so keep it. Sometimes it is an internal
// ("Invalid client secret", "No payment sheet has been initialized yet") —
// that must never reach the UI; fall back to the call site's copy instead.
//
// `Canceled` is not an error and is handled by the call sites before this
// runs (user dismissed the sheet → back to ready, no message).

// Stripe's user-facing card copy is consistently addressed to the user
// ("Your card…", "Your postal code…"); internals never are.
const USER_FACING_STRIPE_MESSAGE = /^your (card|payment|postal)/i;

export function stripeSheetErrorMessage(
  error: { message?: string; code?: string },
  fallback: string
): string {
  if (error.code === 'Timeout') {
    return 'The payment screen timed out. Please try again.';
  }
  const message = error.message?.trim();
  if (message && USER_FACING_STRIPE_MESSAGE.test(message)) {
    return message;
  }
  return fallback;
}
