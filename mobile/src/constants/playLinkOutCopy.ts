/**
 * Copy for the Android link-out fallback — shown when Play's external content
 * links programme is unavailable, or when we cannot mint/persist a reporting
 * token for the link-out.
 *
 * ★ This is a MONEY screen string and carries the same care as the Apple
 * external-purchase disclosure. Three constraints, all load-bearing:
 *
 * 1. **Text only, never a link.** When the billing programme is unavailable we
 *    are not permitted to link out to an external payment method at all — that
 *    is the plain `Linking.openURL` form Play's policy prohibits. A *text
 *    reference* to our website is the documented escape hatch ("Go to our
 *    website to upgrade"), so this copy names a host and deliberately provides
 *    nothing tappable. Do not add a button, a `Linking.openURL`, or a
 *    copy-to-clipboard affordance here; each of those re-creates the link.
 *
 * 2. **It must NOT name `househeld.app`.** That host is the Django marketing
 *    site and has no checkout. It is also where the in-app password-reset link
 *    lands, and Play's administrative-links exemption holds only while that
 *    chain never "eventually leads to an alternate payment method" — so telling
 *    parents to buy there would break the exemption as well as being untrue.
 *    The purchase surface is the Expo web build, and the host below is derived
 *    from the single constant that already owns it so the two cannot drift.
 *
 * 3. **No price, no "free", no billing promises.** The web page states the
 *    price; restating it here creates a second surface to keep in sync and the
 *    project already bans `/free/i` on purchase copy because day-one
 *    out-of-pocket is $1. Say where to go and which account to use — nothing
 *    about what it costs.
 *
 * ★ "sign in with the same email" is not politeness. A parent who signs up
 * fresh on the web creates a SECOND household and pays for an entitlement their
 * phone will never see.
 */
import { WEB_APP_SUBSCRIPTION_URL } from '../utils/externalCheckout';

/**
 * Bare host for display, derived rather than typed.
 *
 * ★ Derived on purpose: the branded-domain swap is meant to be one constant
 * plus an OTA, and a hand-typed host in shipping copy is exactly the thing that
 * gets missed and leaves parents typing a dead address.
 */
export const WEB_APP_DISPLAY_HOST = WEB_APP_SUBSCRIPTION_URL.replace(/^https?:\/\//, '').split(
  '/'
)[0];

export const PLAY_LINK_OUT_FALLBACK_TITLE = 'Manage your plan on the web';

/**
 * Covers both link-out paths — first subscribe and later plan changes — because
 * the failure is the same and a parent should not have to know which flow they
 * were in.
 */
export const PLAY_LINK_OUT_FALLBACK_BODY =
  `We can't open the subscription page from the app on this device. ` +
  `To subscribe or change your plan, visit ${WEB_APP_DISPLAY_HOST} in your browser ` +
  `and sign in with the same email you use here.`;
