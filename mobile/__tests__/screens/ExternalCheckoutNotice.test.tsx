/**
 * Apple 3.1.1 — the pre-tap external-purchase disclosure on BOTH link-out
 * CTAs, and the parity guarantees that come with adding copy to the signup
 * funnel's money step.
 *
 * 1.0.12 was rejected under 3.1.1. `Pay $1 to continue` is a full-width
 * blue primary CTA and the word "browser" appeared only AFTER the tap, so the
 * button was visually indistinguishable from an IAP button. This pins:
 *
 *   A. the notice renders pre-tap on (setup)/payment.tsx,
 *   B. the notice renders pre-tap on (admin)/subscription/subscribe.tsx —
 *      the app's other openExternalCheckout caller, which had the same gap,
 *   C. the SAME string on both (one component, no drift),
 *   D. the CTA carries the screen-reader equivalent as accessibilityHint,
 *   E. ★ NEGATIVE PARITY: the new copy moved no pinned $1 literal, and
 *      /free/i still matches nothing on the payment screen. The first week
 *      costs $1 — see SetupFunnelChargeDisclosure.test.tsx, which owns those
 *      invariants for the whole funnel and must stay green alongside this file.
 *   F. ★ S-37 / D-8: ANDROID never mentions Apple or the App Store, anywhere
 *      on either screen or the hand-off screen. iOS keeps its copy unchanged.
 */
import React from 'react';
import { Platform } from 'react-native';
import { render, screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  // subscribe.tsx's S-28 focus guard; inert here.
  useFocusEffect: jest.fn(),
  useRouter: () => ({
    replace: jest.fn(),
    push: jest.fn(),
    back: jest.fn(),
    navigate: jest.fn(),
    canGoBack: () => false,
  }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('../../src/services/subscriptions', () => ({
  __esModule: true,
  listPlans: jest.fn(() => Promise.resolve([])),
  getMySubscription: jest.fn(() =>
    Promise.resolve({ isEntitled: false, status: 'none', plan: null })
  ),
  listTransactions: jest.fn(() => Promise.resolve([])),
  createCheckout: jest.fn(),
  cancelSubscription: jest.fn(),
}));

import SetupPayment from '../../app/(setup)/payment';
import SubscribeScreen from '../../app/(admin)/subscription/subscribe';
import {
  EXTERNAL_CHECKOUT_NOTICE,
  EXTERNAL_CHECKOUT_NOTICE_ANDROID,
  EXTERNAL_CHECKOUT_HINT,
} from '../../src/components/subscription/ExternalCheckoutNotice';
import { ExternalCheckoutInterstitial } from '../../src/components/subscription/ExternalCheckoutInterstitial';
import { useAuthStore } from '../../src/stores';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';

const monthlyPlan = {
  id: 'plan-m',
  name: 'Monthly',
  monthlyPrice: 7.99,
  yearlyPrice: 0,
  maxMembers: 0,
  maxChoresPerWeek: 0,
  features: ['Unlimited chores'],
  isRecommended: false,
};

const annualPlan = {
  ...monthlyPlan,
  id: 'plan-y',
  name: 'Annual',
  monthlyPrice: 0,
  yearlyPrice: 39.99,
  isRecommended: true,
};

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({
    isAuthenticated: true,
    user: { id: 'u1', email: 'p@example.com' } as never,
  });
  useSubscriptionStore.setState({
    plans: [monthlyPlan, annualPlan],
    subscription: null,
    loading: false,
    load: jest.fn(() => Promise.resolve()),
  });
});

describe('the disclosure is present BEFORE the tap', () => {
  it('(setup)/payment — the $1 CTA discloses that it opens a browser', async () => {
    render(<SetupPayment />);

    expect(await screen.findByText(EXTERNAL_CHECKOUT_NOTICE)).toBeTruthy();
    // Pre-tap: the button still reads as the pay CTA, and the disclosure sits
    // with it rather than replacing it.
    expect(screen.getByText('Pay $1 to continue')).toBeTruthy();
  });

  it('(admin)/subscription/subscribe — the re-subscribe CTA discloses it too', async () => {
    render(<SubscribeScreen />);

    expect(await screen.findByText(EXTERNAL_CHECKOUT_NOTICE)).toBeTruthy();
    expect(screen.getByText('Subscribe on the web')).toBeTruthy();
  });

  it('names the browser, the venue, and negates the App Store reading', () => {
    // Substance check on the approved copy, not a second byte-pin (the
    // literal lives in the component and is asserted via the export above).
    expect(EXTERNAL_CHECKOUT_NOTICE).toMatch(/web browser/);
    expect(EXTERNAL_CHECKOUT_NOTICE).toMatch(/not an App Store purchase/);
    expect(EXTERNAL_CHECKOUT_NOTICE).toMatch(/Apple doesn’t process it/);
  });
});

describe('screen-reader parity', () => {
  it('(setup)/payment — the CTA carries the hint', async () => {
    render(<SetupPayment />);
    await screen.findByText('Pay $1 to continue');

    expect(screen.getByRole('button', { name: 'Pay $1 to continue' }).props.accessibilityHint).toBe(
      EXTERNAL_CHECKOUT_HINT
    );
  });

  it('(admin)/subscription/subscribe — the CTA carries the hint', async () => {
    render(<SubscribeScreen />);
    await screen.findByText('Subscribe on the web');

    expect(
      screen.getByRole('button', { name: 'Subscribe on the web' }).props.accessibilityHint
    ).toBe(EXTERNAL_CHECKOUT_HINT);
  });

  it('the hint is not a substitute for the visible caption', () => {
    // A hint is announced after the label and can be disabled in iOS
    // settings — the sighted-user disclosure has to be on screen too.
    expect(EXTERNAL_CHECKOUT_HINT).not.toBe(EXTERNAL_CHECKOUT_NOTICE);
    expect(EXTERNAL_CHECKOUT_HINT).toMatch(/web browser/);
  });
});

/**
 * ★ The reason this block exists: the new caption sits in the same footer as
 * approved legal copy that has been through several review rounds. Adding it
 * must not have displaced or reworded any of it.
 *
 * ★ The literals below were REVISED (not displaced) in item 4 of design a1, by
 * approval: the $1 no longer buys the first week once the subscription is an
 * Apple IAP, so copy saying it did had become both untrue and a 3.1.1 liability.
 * The block's PURPOSE is unchanged — it still asserts the ExternalCheckoutNotice
 * has not disturbed the approved copy around it. If you are here because this
 * failed, check whether the copy changed by approval (update both pins together,
 * here and in SetupFunnelChargeDisclosure) or by accident (fix the screen).
 *
 * ★ Two files pin these strings. That is deliberate — they guard different
 * things — but it means a copy change must update BOTH. Missing this one is
 * exactly how item 4 first went red in CI.
 */
describe('negative parity — the approved $1 copy is untouched', () => {
  it('the hero disclosure still renders byte-for-byte', async () => {
    render(<SetupPayment />);

    expect(
      await screen.findByText(
        "We charge a non-refundable $1 today to verify your card and confirm parental consent. It does not pay for your subscription. Your 7-day trial costs nothing more, then you're billed $7.99/month through the HouseHeld website — manage your subscription in HouseHeld."
      )
    ).toBeTruthy();
  });

  it('the Today · $1.00 line and its non-refundable caption still render', async () => {
    render(<SetupPayment />);

    expect(await screen.findByText('Today')).toBeTruthy();
    expect(screen.getByText('$1.00')).toBeTruthy();
    expect(
      screen.getByText('Non-refundable · parental consent only · not a subscription payment')
    ).toBeTruthy();
  });

  it('nothing on the screen calls the paid first week free — including the new copy', async () => {
    render(<SetupPayment />);
    await screen.findByText(EXTERNAL_CHECKOUT_NOTICE);

    expect(screen.queryByText(/free/i)).toBeNull();
  });

  it('the notice string itself contains no form of "free"', () => {
    // Guards the next edit of this copy: SetupFunnelChargeDisclosure asserts
    // queryByText(/free/i) is null across the funnel, so "hassle-free" or
    // "fee-free" here would break a legal pin three files away.
    expect(EXTERNAL_CHECKOUT_NOTICE).not.toMatch(/free/i);
    expect(EXTERNAL_CHECKOUT_HINT).not.toMatch(/free/i);
  });
});

/**
 * ★ S-37 / Leke's decision D-8 (2026-10-14). A Google Play user was told "this
 * is not an App Store purchase. Apple doesn't process it". The negative checks
 * search the WHOLE rendered screen, not just the caption, and each is paired
 * with the same search on iOS finding the Apple wording, so "no Apple text" is
 * a real absence and not a query that can't match.
 */
describe('S-37 — Android never mentions Apple or the App Store', () => {
  const APPLE = /Apple|App Store/;
  const originalOS = Platform.OS;
  afterEach(() => {
    Platform.OS = originalOS;
  });

  const screens: [string, React.ComponentType][] = [
    ['(setup)/payment', SetupPayment],
    ['(admin)/subscription/subscribe', SubscribeScreen],
  ];

  it.each(screens)(
    '%s on Android: the Android notice, and no Apple wording',
    async (_n, Screen) => {
      Platform.OS = 'android';
      render(<Screen />);

      expect(await screen.findByText(EXTERNAL_CHECKOUT_NOTICE_ANDROID)).toBeTruthy();
      expect(screen.queryByText(EXTERNAL_CHECKOUT_NOTICE)).toBeNull();
      expect(screen.queryByText(APPLE)).toBeNull();
    }
  );

  it.each(screens)(
    'control — %s on iOS: the approved iOS notice, unchanged',
    async (_n, Screen) => {
      Platform.OS = 'ios';
      render(<Screen />);

      expect(await screen.findByText(EXTERNAL_CHECKOUT_NOTICE)).toBeTruthy();
      expect(screen.getAllByText(APPLE).length).toBeGreaterThan(0);
      expect(screen.queryByText(EXTERNAL_CHECKOUT_NOTICE_ANDROID)).toBeNull();
    }
  );

  it('the hand-off screen follows the platform too', () => {
    const props = { visible: true, onContinue: jest.fn(), onCancel: jest.fn() };

    Platform.OS = 'android';
    const android = render(<ExternalCheckoutInterstitial {...props} />);
    expect(screen.getByText(EXTERNAL_CHECKOUT_NOTICE_ANDROID)).toBeTruthy();
    expect(screen.queryByText(APPLE)).toBeNull();
    android.unmount();

    Platform.OS = 'ios';
    render(<ExternalCheckoutInterstitial {...props} />);
    expect(screen.getByText(EXTERNAL_CHECKOUT_NOTICE)).toBeTruthy();
  });

  it('the Android string keeps the substance and the funnel rules', () => {
    expect(EXTERNAL_CHECKOUT_NOTICE_ANDROID).toMatch(/web browser/);
    expect(EXTERNAL_CHECKOUT_NOTICE_ANDROID).toMatch(
      /manage or cancel the subscription in HouseHeld/
    );
    expect(EXTERNAL_CHECKOUT_NOTICE_ANDROID).not.toMatch(APPLE);
    expect(EXTERNAL_CHECKOUT_NOTICE_ANDROID).not.toMatch(/free/i);
  });
});
