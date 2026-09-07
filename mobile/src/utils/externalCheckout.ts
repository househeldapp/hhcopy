/**
 * Path A link-out helpers (docs/sweeps/PATH_A_RETURN_HANDOFF_RECON.md).
 *
 * Stripe Checkout opens in the REAL external browser (Apple 3.1.1 compliant
 * link-out), not the in-app openAuthSessionAsync sheet. The return handoff:
 * Stripe redirects to the hosted bounce page below, which attempts
 * `househeld://payment-return?…` and shows a tappable "Open HouseHeld"
 * button (real-browser auto-redirects to custom schemes can be blocked; the
 * user-gesture button is the guarantee).
 */
import { Linking } from 'react-native';
import { useExternalCheckoutStore, type CheckoutFlow } from '../stores/externalCheckoutStore';

// Hosted on the existing web property (prod PAYMENT_WEBSITE_URL, which
// already serves the VPC flow's return pages). The page MUST be live on
// Vercel before any build using these URLs ships — a paying user must never
// land on a 404.
export const PAYMENT_RETURN_BOUNCE_BASE = 'https://househeld-web.vercel.app/payment-return';

/**
 * ★ Where the app sends a parent to MANAGE an existing subscription
 * (plan changes, resume). Apple 3.1.1: plan changes used to be executed
 * in-app — `Switch to Annual` charged the saved card immediately via
 * `stripe.Subscription.modify(proration_behavior="always_invoice")` with no
 * browser hand-off at all, which is the literal text of the third rejection
 * ("can be purchased in the app using payment mechanisms other than
 * In-App Purchase"). See docs/sweeps/APPLE_311_THIRD_REJECTION_RECON.md.
 *
 * ★ This is OUR OWN WEB APP, not Stripe's Customer Portal. The Portal cannot
 * reproduce our tuned semantics: `always_invoice` errors when combined with
 * the Portal's cancellation feature, and its period-end downgrades require
 * both prices to share one Stripe product while ours are one product per
 * interval. Linking to the web build instead means the BROWSER calls the same
 * tested switch-plan / resume endpoints — zero money-path behaviour change —
 * and gives one consistent 3.1.1 story: payment happens on our website.
 *
 * ★ Single constant by design: this is the Path A bounce host, which is
 * scruffy in shipping copy. Swapping in the branded subdomain is this one
 * line plus an OTA — do not inline this URL at call sites.
 */
export const WEB_APP_SUBSCRIPTION_URL = 'https://househeld-web.vercel.app/(admin)/subscription';

/**
 * Open the hosted subscription-management page in the real external browser.
 *
 * Unlike {@link openExternalCheckout} this arms no return coordinator: there
 * is no checkout session to settle and no deep-link bounce. The local mirror
 * refreshes on the next `load()` when the screen regains focus, which is the
 * same path a webhook-driven change already relies on.
 */
export async function openExternalSubscriptionManagement(): Promise<void> {
  await Linking.openURL(WEB_APP_SUBSCRIPTION_URL);
}

// {CHECKOUT_SESSION_ID} is Stripe's literal template placeholder — it must
// NOT be URL-encoded.
export function buildBounceSuccessUrl(flow: CheckoutFlow): string {
  return `${PAYMENT_RETURN_BOUNCE_BASE}?flow=${flow}&status=success&session_id={CHECKOUT_SESSION_ID}`;
}

export function buildBounceCancelUrl(flow: CheckoutFlow): string {
  return `${PAYMENT_RETURN_BOUNCE_BASE}?flow=${flow}&status=cancel`;
}

/**
 * Open Stripe Checkout in the external browser and arm the return
 * coordinator. From here the app is backgrounded — there is no promise; the
 * return arrives via the deep link (app/payment-return.tsx) and/or the
 * originating screen's AppState fallback.
 */
export async function openExternalCheckout(checkoutUrl: string, flow: CheckoutFlow): Promise<void> {
  useExternalCheckoutStore.getState().begin(flow);
  await Linking.openURL(checkoutUrl);
}
