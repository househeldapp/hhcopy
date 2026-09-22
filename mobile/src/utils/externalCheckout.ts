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
import {
  isPlayLinkOutSupported,
  launchPlayLinkOut,
  type LinkOutFailure,
} from '../services/playLinkOut';

/**
 * Whether the browser actually opened, and if not, why.
 *
 * ★ A caller MUST render something on `opened: false`. Every failure here is a
 * deliberate fail-closed: we refused to link out because doing so would either
 * breach Play policy or produce a purchase we could never report. Swallowing
 * that turns a considered refusal into a dead button.
 */
export type LinkOutOutcome = { opened: true } | { opened: false; reason: LinkOutFailure };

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
 * ★ Where Android link-outs to CHECKOUT point, instead of at Stripe directly.
 *
 * Play's external content links programme shows the `linkUri` to the parent on
 * its own user-choice screen, beside "the developer will be responsible for all
 * aspects of payments including refunds". A raw
 * `checkout.stripe.com/c/pay/cs_live_…` there is a wall of characters that
 * differs every attempt, so it can never become familiar — on the most
 * trust-sensitive screen in the funnel. This page is our host, forwarding to
 * Stripe on arrival.
 *
 * ★ ON THE BRANDED DOMAIN, and it is the ONLY constant here that is. The
 * branded-domain swap is otherwise held pending Apple's response on 1.0.23 —
 * but this one is safe to move ahead of it because it is unreachable from iOS:
 * `buildCheckoutHandoffUrl` has a single call site, inside the
 * `isPlayLinkOutSupported()` branch below. That is verified, not assumed —
 * see `__tests__/utils/checkoutHandoffIosUnreachable.test.ts`, which pins the
 * gate and drives both checkout flows on iOS with a code present.
 *
 * ★ `PAYMENT_RETURN_BOUNCE_BASE` and `WEB_APP_SUBSCRIPTION_URL` above STAY on
 * the Vercel host: both are read by iOS, and the latter also feeds the Play
 * fallback copy's hostname. Moving them is the held swap; moving this one is
 * not.
 *
 * ★ `app.househeld.app` serves the identical Vercel deployment (same entry
 * bundle hash) and is in the backend's `CORS_ALLOWED_ORIGINS` — the redeem is a
 * cross-origin POST from this page, so an unlisted host would fail the
 * preflight and break checkout exactly as #754 did.
 */
export const CHECKOUT_HANDOFF_BASE = 'https://app.househeld.app/checkout';

export function buildCheckoutHandoffUrl(code: string): string {
  return `${CHECKOUT_HANDOFF_BASE}?c=${encodeURIComponent(code)}`;
}

/**
 * Whether this platform needs a handoff code minted alongside the Checkout
 * Session. Android only — iOS links out to Stripe directly under Apple 3.1.1
 * and has no Play screen to reassure.
 */
export const shouldRequestCheckoutHandoff = (): boolean => isPlayLinkOutSupported();

/**
 * Open the hosted subscription-management page in the real external browser.
 *
 * Unlike {@link openExternalCheckout} this arms no return coordinator: there
 * is no checkout session to settle and no deep-link bounce. The local mirror
 * refreshes on the next `load()` when the screen regains focus, which is the
 * same path a webhook-driven change already relies on.
 *
 * ★ ANDROID TAKES A DIFFERENT ROUTE, and it is not optional. A plain
 * `Linking.openURL` to an external payment surface is the form Play's policy
 * prohibits; enrolling in the external content links programme does not permit
 * it, it REPLACES it. On Android the link-out goes through
 * `launchPlayLinkOut`, which mints a Play reporting token and persists it to
 * our backend before the browser opens — without that token any resulting
 * purchase is permanently unreportable.
 *
 * iOS keeps `Linking.openURL`: Apple's 3.1.1 requirement is the opposite shape
 * (a real external browser, no in-app sheet) and there is no token to mint.
 */
export async function openExternalSubscriptionManagement(): Promise<LinkOutOutcome> {
  if (isPlayLinkOutSupported()) {
    const result = await launchPlayLinkOut(WEB_APP_SUBSCRIPTION_URL);
    return result.ok ? { opened: true } : { opened: false, reason: result.reason };
  }

  await Linking.openURL(WEB_APP_SUBSCRIPTION_URL);
  return { opened: true };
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
 *
 * ★ Android routes through the Play programme, same reasoning as
 * {@link openExternalSubscriptionManagement} — and this is the path that
 * matters most, because it is where a first subscription is actually bought.
 *
 * ★ The return coordinator is armed only once the browser is genuinely
 * opening. Arming it first and then failing closed would leave the store
 * expecting a return that can never arrive, and the originating screen's
 * AppState fallback would sit waiting on a checkout that never started.
 *
 * ★ `handoffCode` (Android only) redirects the link-out through our own
 * `/checkout` page rather than at Stripe — see {@link CHECKOUT_HANDOFF_BASE}.
 *
 * ★★ A MISSING handoff code fails OPEN to the Stripe URL, and that deliberately
 * inverts the fail-CLOSED rule everywhere else on this path. The asymmetry that
 * decides it is not the same asymmetry: the Play reporting token is minted
 * separately inside `launchPlayLinkOut`, so a missing handoff code costs us no
 * compliance and no attribution — it costs a scruffy URL on Play's screen,
 * which is exactly what shipped before this change and is a trust problem, not
 * a breach. Failing closed here would block a real purchase to avoid an ugly
 * hostname. That trade only ever runs one way.
 *
 * ★ Which makes this DEPLOY-BEFORE-OTA: a bundle that asks for `with_handoff`
 * against a backend that does not yet know the field gets no code back, and
 * degrades quietly to today's behaviour instead of breaking checkout.
 */
export async function openExternalCheckout(
  checkoutUrl: string,
  flow: CheckoutFlow,
  handoffCode?: string | null
): Promise<LinkOutOutcome> {
  if (isPlayLinkOutSupported()) {
    const linkUri = handoffCode ? buildCheckoutHandoffUrl(handoffCode) : checkoutUrl;
    const result = await launchPlayLinkOut(linkUri);
    if (!result.ok) return { opened: false, reason: result.reason };
    useExternalCheckoutStore.getState().begin(flow);
    return { opened: true };
  }

  // ★ iOS and web are untouched by the handoff entirely. Apple 3.1.1 wants a
  // real external browser landing on the payment page; an interstitial of ours
  // in between is unrequested risk on a path that is already approved.
  useExternalCheckoutStore.getState().begin(flow);
  await Linking.openURL(checkoutUrl);
  return { opened: true };
}
