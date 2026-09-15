/**
 * SubscriptionLapsedBanner is suppressed on its own destination route, and
 * NOWHERE else.
 *
 * ★ Why both halves are asserted. The guard is a suffix match on
 * `usePathname()`, and the uncertain part is how expo-router represents the
 * `(admin)` group segment. A guard that matched nothing would leave the banner
 * rendering everywhere — a silent no-op indistinguishable from "no guard was
 * ever added". So the suppression assertion alone proves nothing without the
 * positive control below it: the same component, same lapsed state, on a
 * different admin route, MUST still render. If someone later widens the suffix
 * (say to `/subscription`), the control goes red instead of the banner quietly
 * disappearing from the manage screen too.
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { SubscriptionLapsedBanner } from '../../src/components/subscription/SubscriptionLapsedBanner';
import { useEntitlementStore } from '../../src/stores/entitlementStore';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';

const routerMock = jest.requireMock('expo-router') as { usePathname: () => string };
const realUsePathname = routerMock.usePathname;

const atRoute = (pathname: string) => {
  routerMock.usePathname = () => pathname;
};

describe('SubscriptionLapsedBanner route scoping', () => {
  beforeEach(() => {
    useEntitlementStore.setState({ isEntitled: false });
    useSubscriptionStore.setState({ subscription: null });
  });

  // Only the module mock needs restoring — beforeEach reseeds the stores.
  afterEach(() => {
    routerMock.usePathname = realUsePathname;
  });

  it('is suppressed on the subscribe screen (its own CTA destination)', () => {
    atRoute('/subscription/subscribe');
    render(<SubscriptionLapsedBanner />);
    expect(screen.queryByTestId('subscription-lapsed-banner')).toBeNull();
  });

  it('is suppressed when the group segment is present in the path', () => {
    atRoute('/(admin)/subscription/subscribe');
    render(<SubscriptionLapsedBanner />);
    expect(screen.queryByTestId('subscription-lapsed-banner')).toBeNull();
  });

  // ★ POSITIVE CONTROL — without this the two assertions above would pass
  // just as happily if the component had been broken outright.
  it('still renders on the subscription MANAGE screen', () => {
    atRoute('/subscription');
    render(<SubscriptionLapsedBanner />);
    expect(screen.getByTestId('subscription-lapsed-banner')).toBeTruthy();
  });

  it('still renders on an unrelated admin screen', () => {
    atRoute('/chores');
    render(<SubscriptionLapsedBanner />);
    expect(screen.getByTestId('subscription-lapsed-banner')).toBeTruthy();
  });

  // The entitlement guard must keep priority over the route guard.
  it('renders nothing when entitled, even off the subscribe route', () => {
    useEntitlementStore.setState({ isEntitled: true });
    atRoute('/chores');
    render(<SubscriptionLapsedBanner />);
    expect(screen.queryByTestId('subscription-lapsed-banner')).toBeNull();
  });
});
