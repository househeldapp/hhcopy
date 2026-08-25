/**
 * Notch/Dynamic-Island guard for TOP-ANCHORED overlays.
 *
 * ---------------------------------------------------------------------------
 * WHAT THIS CAN AND CANNOT PROVE — read before trusting it.
 * ---------------------------------------------------------------------------
 * jest does not run Yoga layout: there is no frame, no window, no device
 * geometry. Nothing here can assert "the banner clears the Dynamic Island."
 * What it CAN assert is the one thing that actually regressed: that the
 * component READS the safe-area inset and COMPOSES IT INTO its own top
 * offset, rather than hardcoding a number. We prove that by mocking
 * useSafeAreaInsets with a distinctive top value and asserting the rendered
 * style carries `inset + token`, not a constant.
 *
 * PROVES:
 *   - the component subscribes to useSafeAreaInsets (a hardcoded offset fails)
 *   - the inset lands on the TOP offset specifically, and additively — the
 *     token spacing is preserved on top of it, not replaced by it
 *   - the offset is not either pre-fix literal (12 / 32) under a 59pt inset
 *
 * DOES NOT PROVE:
 *   - the resulting pixel position clears any particular device's cutout
 *   - the component is inside a SafeAreaProvider at runtime (a missing
 *     provider yields zero insets and this test would still pass — that is a
 *     tree-shape fact, and the root provider is asserted by app/_layout)
 *   - that nothing else occludes it (z-order, native modal windows)
 * Those three remain Leke's device gate. There is no jest assertion for them.
 *
 * WHY NOT A STATIC SCAN (the keyboardDoneWall pattern):
 * A source scan cannot tell a window-anchored overlay from a badge pinned to
 * its own parent — `top: -4` on a notification badge and `top: 32` on a
 * full-window close button are the same token to a regex. Such a wall would
 * be ~all allowlist and would fail on correct code. Note also that the
 * existing INSETS_ALLOWLIST in keyboardDoneWall.test.ts is NOT the mechanism
 * for this class: that wall is about insets.BOTTOM on text-input screens
 * (the ScreenFooter keyboard-gap class). Neither surface here belongs in it.
 */
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Spacing } from '../../src/constants';

const MOCK_TOP = 59; // a distinctive value no token in the app equals

jest.mock('react-native-safe-area-context', () => {
  const actual = jest.requireActual('react-native-safe-area-context');
  const ReactNative = jest.requireActual('react-native');
  return {
    ...actual,
    SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
    SafeAreaView: ReactNative.View,
    useSafeAreaInsets: () => ({ top: MOCK_TOP, bottom: 0, left: 0, right: 0 }),
  };
});

import { SubscriptionLapsedBanner } from '../../src/components/subscription/SubscriptionLapsedBanner';
import { ProofPhotoViewer } from '../../src/components/approvals/ProofPhotoViewer';
import { useEntitlementStore } from '../../src/stores/entitlementStore';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';

const flatten = (style: unknown) => StyleSheet.flatten(style) as Record<string, number>;

describe('top-anchored overlays consume the safe-area top inset', () => {
  afterEach(() => {
    useEntitlementStore.setState({ isEntitled: null, lapsedDetail: null });
    useSubscriptionStore.setState({ subscription: null });
  });

  it('SubscriptionLapsedBanner offsets its card by the top inset', () => {
    useEntitlementStore.setState({ isEntitled: false });
    render(<SubscriptionLapsedBanner />);

    const card = screen.getByTestId('subscription-lapsed-banner');
    // Additive, not a replacement: the token spacing survives on top of the
    // inset, so the card sits below the cutout with its normal breathing room.
    expect(flatten(card.props.style).marginTop).toBe(MOCK_TOP + Spacing.sm);
  });

  it('ProofPhotoViewer offsets its close button by the top inset', () => {
    render(<ProofPhotoViewer photos={['a.jpg']} onClose={jest.fn()} />);

    const close = screen.getByLabelText('Close photo');
    expect(flatten(close.props.style).top).toBe(MOCK_TOP + Spacing.sm);
  });

  it('the offsets are derived, not constants (regression lock)', () => {
    // The pre-fix code produced a fixed 12 / 32 regardless of device. If
    // either offset ever equals its old literal under a 59pt inset, the
    // inset has been dropped again.
    useEntitlementStore.setState({ isEntitled: false });
    render(<SubscriptionLapsedBanner />);
    expect(
      flatten(screen.getByTestId('subscription-lapsed-banner').props.style).marginTop
    ).not.toBe(Spacing.sm);

    screen.unmount();

    render(<ProofPhotoViewer photos={['a.jpg']} onClose={jest.fn()} />);
    expect(flatten(screen.getByLabelText('Close photo').props.style).top).not.toBe(Spacing.lg);
  });
});
