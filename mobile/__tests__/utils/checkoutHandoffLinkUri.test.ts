/**
 * What string reaches Play's `linkUri` — the one claim this whole change makes.
 *
 * ★ Play DISPLAYS the `linkUri` to the parent on its user-choice screen, beside
 * "the developer will be responsible for all aspects of payments including
 * refunds". Handing it `checkout.stripe.com/c/pay/cs_live_…` puts a wall of
 * characters there that differs every attempt, so it can never become familiar.
 * Everything in this feature exists to make that string ours instead.
 *
 * ★ The central assertion has an ABLATION at the bottom of this file. "linkUri
 * is our host" would pass against a build that never links out at all, and it
 * would keep passing if someone later "simplified" the handoff away while the
 * happy path still worked in their simulator. The ablation is the only thing
 * that proves the test can fail.
 */
import { Platform } from 'react-native';

jest.mock('../../src/services/playLinkOut', () => ({
  isPlayLinkOutSupported: jest.fn(),
  launchPlayLinkOut: jest.fn(),
}));
import { Linking } from 'react-native';
import { isPlayLinkOutSupported, launchPlayLinkOut } from '../../src/services/playLinkOut';
import {
  CHECKOUT_HANDOFF_BASE,
  PAYMENT_RETURN_BOUNCE_BASE,
  WEB_APP_SUBSCRIPTION_URL,
  buildCheckoutHandoffUrl,
  openExternalCheckout,
  shouldRequestCheckoutHandoff,
} from '../../src/utils/externalCheckout';
import { useExternalCheckoutStore } from '../../src/stores/externalCheckoutStore';

const STRIPE_URL = 'https://checkout.stripe.com/c/pay/cs_live_a1b2c3d4e5f6g7h8';
const CODE = 'R7K2M9PQ4XTV3WN8';

const mockSupported = isPlayLinkOutSupported as jest.Mock;
const mockLaunch = launchPlayLinkOut as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  mockLaunch.mockResolvedValue({ ok: true });
  useExternalCheckoutStore.getState().reset();
});

describe('handoff URL construction', () => {
  it('points at our own host, not Stripe', () => {
    const url = buildCheckoutHandoffUrl(CODE);
    expect(url.startsWith(CHECKOUT_HANDOFF_BASE)).toBe(true);
    expect(url).not.toContain('stripe.com');
  });

  it('carries the code as the `c` param', () => {
    expect(buildCheckoutHandoffUrl(CODE)).toBe(`${CHECKOUT_HANDOFF_BASE}?c=${CODE}`);
  });

  it('encodes a code that would otherwise break the query string', () => {
    expect(buildCheckoutHandoffUrl('a&b=c')).toBe(`${CHECKOUT_HANDOFF_BASE}?c=a%26b%3Dc`);
  });

  it('★ is on the branded domain, while the iOS-visible hosts are not', () => {
    // This divergence is DELIBERATE and is the point of the split, so it is
    // pinned rather than left to drift. The handoff base is unreachable from
    // iOS (see checkoutHandoffIosUnreachable.test.ts), so it could move ahead
    // of the swap that is held for Apple; the other two are read by iOS and
    // must not move until Apple responds on 1.0.23.
    expect(CHECKOUT_HANDOFF_BASE).toBe('https://app.househeld.app/checkout');
    expect(PAYMENT_RETURN_BOUNCE_BASE).toContain('househeld-web.vercel.app');
    expect(WEB_APP_SUBSCRIPTION_URL).toContain('househeld-web.vercel.app');
  });
});

describe('platform gate', () => {
  it('requests a handoff on Android only', () => {
    mockSupported.mockReturnValue(true);
    expect(shouldRequestCheckoutHandoff()).toBe(true);
    mockSupported.mockReturnValue(false);
    expect(shouldRequestCheckoutHandoff()).toBe(false);
  });
});

describe('★ what reaches Play', () => {
  beforeEach(() => {
    Platform.OS = 'android';
    mockSupported.mockReturnValue(true);
  });

  it('hands Play OUR url and never the Stripe one', async () => {
    await openExternalCheckout(STRIPE_URL, 'setup', CODE);

    expect(mockLaunch).toHaveBeenCalledTimes(1);
    const linkUri = mockLaunch.mock.calls[0][0] as string;

    expect(linkUri).toBe(buildCheckoutHandoffUrl(CODE));
    expect(linkUri).not.toContain('checkout.stripe.com');
    expect(linkUri).not.toContain('cs_live_');
  });

  it('arms the return coordinator once the browser is opening', async () => {
    await openExternalCheckout(STRIPE_URL, 'setup', CODE);
    expect(useExternalCheckoutStore.getState().phase).not.toBe('idle');
  });

  it('reports a fail-closed launch without arming the coordinator', async () => {
    mockLaunch.mockResolvedValue({ ok: false, reason: 'unavailable' });

    const outcome = await openExternalCheckout(STRIPE_URL, 'setup', CODE);

    expect(outcome).toEqual({ opened: false, reason: 'unavailable' });
    expect(useExternalCheckoutStore.getState().phase).toBe('idle');
  });
});

describe('★ a missing code fails OPEN, inverting the rule beside it', () => {
  /**
   * The fail-CLOSED rule next door is justified by an asymmetry that does not
   * hold here. A missing Play reporting token means a purchase we can never
   * attribute — silent and permanent. A missing handoff code means a scruffy
   * URL on Play's screen: visible, harmless, and exactly what shipped before.
   * Blocking a real purchase to avoid an ugly hostname trades the wrong way.
   */
  beforeEach(() => {
    Platform.OS = 'android';
    mockSupported.mockReturnValue(true);
  });

  it('links out to Stripe directly when no code was minted', async () => {
    const outcome = await openExternalCheckout(STRIPE_URL, 'setup', null);

    expect(outcome).toEqual({ opened: true });
    expect(mockLaunch).toHaveBeenCalledWith(STRIPE_URL);
  });

  it('does the same when the field is absent entirely (older backend)', async () => {
    const outcome = await openExternalCheckout(STRIPE_URL, 'setup');

    expect(outcome).toEqual({ opened: true });
    expect(mockLaunch).toHaveBeenCalledWith(STRIPE_URL);
  });
});

describe('★ iOS is untouched', () => {
  /**
   * Pinned deliberately. Apple 3.1.1 wants a real external browser landing on
   * the payment page, there is no Play screen to reassure, and 1.0.23 is in
   * review. A later pass that "unifies the two paths" must fail here.
   */
  beforeEach(() => {
    Platform.OS = 'ios';
    mockSupported.mockReturnValue(false);
  });

  it('opens the Stripe URL directly even when a code is present', async () => {
    await openExternalCheckout(STRIPE_URL, 'setup', CODE);

    expect(Linking.openURL).toHaveBeenCalledWith(STRIPE_URL);
    expect(mockLaunch).not.toHaveBeenCalled();
  });

  it('never routes iOS through the handoff page', async () => {
    await openExternalCheckout(STRIPE_URL, 'setup', CODE);

    const opened = (Linking.openURL as jest.Mock).mock.calls[0][0] as string;
    expect(opened).not.toContain('/checkout?c=');
  });
});

describe('★ the central assertion discriminates', () => {
  /**
   * ★ This is a SENSITIVITY check, not the ablation — be precise about the
   * difference, because conflating them is how a suite ends up trusted for
   * something it never proved. This shows the assertion set rejects a Stripe
   * URL. The ablation itself was run by hand: reverting the branch to
   * `const linkUri = checkoutUrl` and running this file fails exactly one test,
   * "hands Play OUR url and never the Stripe one", and no others. Recorded in
   * docs/sweeps/ANDROID_CHECKOUT_HANDOFF_PAGE.md.
   */
  it('rejects a linkUri that is the raw Stripe URL', async () => {
    Platform.OS = 'android';
    mockSupported.mockReturnValue(true);

    // The reverted branch: handoff code ignored, Stripe URL handed to Play.
    await openExternalCheckout(STRIPE_URL, 'setup', null);
    const linkUri = mockLaunch.mock.calls[0][0] as string;

    // The exact assertions the happy-path test makes — all three must fail.
    expect(linkUri).not.toBe(buildCheckoutHandoffUrl(CODE));
    expect(linkUri).toContain('checkout.stripe.com');
    expect(linkUri).toContain('cs_live_');
  });
});
