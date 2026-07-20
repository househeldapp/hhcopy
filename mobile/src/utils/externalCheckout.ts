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
