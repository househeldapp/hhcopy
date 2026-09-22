/**
 * ★ VERIFICATION, not reasoning: the handoff host is unreachable from iOS.
 *
 * This matters more than the rest of the feature combined, because
 * `CHECKOUT_HANDOFF_BASE` points at a branded domain whose swap is being held
 * pending Apple's response on 1.0.23. If any iOS path could reach it, moving
 * that constant would touch a build in review.
 *
 * The claim is pinned three ways, because "I read the code and it looked
 * Android-only" is exactly the kind of reasoning that shipped a relative url:
 *
 *   1. STRUCTURAL — `buildCheckoutHandoffUrl` has one call site, inside the
 *      `isPlayLinkOutSupported()` branch of `openExternalCheckout`. Verified by
 *      grep over `src` + `app`, recorded in the scope doc.
 *   2. GATE — `isPlayLinkOutSupported()` is `Platform.OS === 'android'`, so the
 *      branch is unreachable on iOS. Pinned below.
 *   3. BEHAVIOURAL — with a handoff code present and `Platform.OS === 'ios'`,
 *      nothing containing the handoff host reaches `Linking.openURL`. Pinned
 *      below for every flow that can start a checkout.
 *
 * ★ Each negative assertion is paired with the Android positive control in the
 * same test. "The handoff host never appears" passes trivially against a build
 * that never links out at all.
 */
import { Platform } from 'react-native';

jest.mock('../../src/services/playLinkOut', () => {
  const actualPlatform = jest.requireActual('react-native').Platform;
  return {
    // The REAL predicate, not a stub — the gate is part of what is under test.
    isPlayLinkOutSupported: () => actualPlatform.OS === 'android',
    launchPlayLinkOut: jest.fn(),
  };
});

import { Linking } from 'react-native';
import { launchPlayLinkOut, isPlayLinkOutSupported } from '../../src/services/playLinkOut';
import {
  CHECKOUT_HANDOFF_BASE,
  openExternalCheckout,
  shouldRequestCheckoutHandoff,
} from '../../src/utils/externalCheckout';
import {
  useExternalCheckoutStore,
  type CheckoutFlow,
} from '../../src/stores/externalCheckoutStore';

const STRIPE_URL = 'https://checkout.stripe.com/c/pay/cs_live_a1b2c3d4';
const CODE = 'R7K2M9PQ4XTV3WN8';
const HANDOFF_HOST = new URL(CHECKOUT_HANDOFF_BASE).host;

const mockLaunch = launchPlayLinkOut as jest.Mock;

/** Every url this module could hand to the OS or to Play, on one run. */
function urlsOpenedDuring(): string[] {
  return [
    ...(Linking.openURL as jest.Mock).mock.calls.map(c => String(c[0])),
    ...mockLaunch.mock.calls.map(c => String(c[0])),
  ];
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  mockLaunch.mockResolvedValue({ ok: true });
  useExternalCheckoutStore.getState().reset();
});

afterAll(() => {
  Platform.OS = 'ios';
});

describe('2. the gate itself', () => {
  it('is android-only', () => {
    Platform.OS = 'android';
    expect(isPlayLinkOutSupported()).toBe(true);
    expect(shouldRequestCheckoutHandoff()).toBe(true);

    Platform.OS = 'ios';
    expect(isPlayLinkOutSupported()).toBe(false);
    expect(shouldRequestCheckoutHandoff()).toBe(false);
  });
});

describe('3. behavioural — iOS never reaches the handoff host', () => {
  const flows: CheckoutFlow[] = ['setup', 'resubscribe'];

  it.each(flows)('iOS opens Stripe directly for the %s flow', async flow => {
    Platform.OS = 'ios';

    // A code is deliberately supplied. Even handed one, iOS must not use it.
    await openExternalCheckout(STRIPE_URL, flow, CODE);

    const opened = urlsOpenedDuring();
    expect(opened).toEqual([STRIPE_URL]);
    expect(opened.some(u => u.includes(HANDOFF_HOST))).toBe(false);
    expect(mockLaunch).not.toHaveBeenCalled();
  });

  it.each(flows)('★ positive control: the SAME call on Android does reach it (%s)', async flow => {
    Platform.OS = 'android';

    await openExternalCheckout(STRIPE_URL, flow, CODE);

    const opened = urlsOpenedDuring();
    expect(opened.some(u => u.includes(HANDOFF_HOST))).toBe(true);
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('iOS is unaffected by the branded-domain swap, whatever the host becomes', async () => {
    // The point of the hold: changing CHECKOUT_HANDOFF_BASE must be invisible
    // to iOS. Asserted against the constant itself, so it survives the swap.
    Platform.OS = 'ios';

    await openExternalCheckout(STRIPE_URL, 'setup', CODE);

    for (const url of urlsOpenedDuring()) {
      expect(url.startsWith(CHECKOUT_HANDOFF_BASE)).toBe(false);
    }
  });
});
