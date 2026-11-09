/**
 * Welcome screen layout on short windows / large text (Bryson's mom: iPhone 17
 * with Display Zoom renders 320 × 693pt, and with one step of larger text the
 * hero pushed "Get Started" and "Log in" off the bottom of the screen).
 *
 * Invariants:
 *   - The CTAs live OUTSIDE the ScrollView (a pinned footer), so no window size
 *     or Text Size can scroll or push them off screen.
 *   - Only the tight elements are text-capped: headline + footer CTAs. Body copy
 *     keeps unlimited Dynamic Type scaling.
 *   - Decorative art shrinks with the window (useCompactScale), never the copy.
 */
import { ScrollView, StyleSheet } from 'react-native';
import { render, renderHook, screen, within } from '@testing-library/react-native';

import SetupWelcome from '../../app/(setup)/welcome';
import { WelcomeHero } from '../../src/components/setup/WelcomeHero';
import { Layout } from '../../src/constants';
import { useCompactScale } from '../../src/hooks';

const mockDims = { width: 402, height: 874, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockDims,
}));

function setWindow(width: number, height: number, fontScale = 1) {
  Object.assign(mockDims, { width, height, fontScale });
}

afterEach(() => setWindow(402, 874, 1));

describe('SetupWelcome — CTAs are pinned, never scrolled away', () => {
  it('renders Get Started and Log in outside the ScrollView', () => {
    render(<SetupWelcome />);
    const scroll = screen.UNSAFE_getByType(ScrollView);
    // Copy scrolls…
    expect(within(scroll).getByText('Welcome to HouseHeld')).toBeTruthy();
    // …the CTAs do not.
    expect(within(scroll).queryByText('Get Started')).toBeNull();
    expect(within(scroll).queryByText('Log in')).toBeNull();
    expect(screen.getByText('Get Started')).toBeTruthy();
    expect(screen.getByText('Log in')).toBeTruthy();
  });

  it('caps text scaling only on the headline and the pinned footer', () => {
    render(<SetupWelcome />);
    expect(screen.getByText('Welcome to HouseHeld').props.maxFontSizeMultiplier).toBe(
      Layout.headlineMaxFontScale
    );
    expect(screen.getByText('Get Started').props.maxFontSizeMultiplier).toBe(
      Layout.pinnedFooterMaxFontScale
    );
    expect(screen.getByText('Log in').props.maxFontSizeMultiplier).toBe(
      Layout.pinnedFooterMaxFontScale
    );
    // Body copy keeps full Dynamic Type scaling.
    expect(
      screen.getByText('Set up chores, rewards, and allowance for your family in a few minutes.')
        .props.maxFontSizeMultiplier
    ).toBeUndefined();
  });
});

describe('useCompactScale', () => {
  const scaleFor = (w: number, h: number, f = 1) => {
    setWindow(w, h, f);
    return renderHook(() => useCompactScale()).result.current;
  };

  it('is 1 on a tall window at default text (iPhone 17, Pro Max)', () => {
    expect(scaleFor(402, 874)).toBe(1);
    expect(scaleFor(440, 956)).toBe(1);
  });

  it('shrinks on short windows (iPhone SE, Display Zoom)', () => {
    expect(scaleFor(375, 667)).toBeCloseTo(667 / 820, 3);
    expect(scaleFor(320, 693)).toBeLessThan(1);
  });

  it('shrinks further with larger text, but never below the floor', () => {
    expect(scaleFor(402, 874, 1.8)).toBeLessThan(scaleFor(402, 874, 1));
    expect(scaleFor(375, 667, 3.57)).toBe(Layout.compactMinScale);
  });
});

describe('WelcomeHero — scale prop', () => {
  it('gives back height proportionally, staying decorative + a11y-hidden', () => {
    render(<WelcomeHero testID="hero" scale={0.75} />);
    const frame = screen.getByTestId('hero', { includeHiddenElements: true });
    expect(StyleSheet.flatten(frame.props.style).height).toBe(260 * 0.75);
    expect(frame.props.accessibilityElementsHidden).toBe(true);
    expect(frame.props.pointerEvents).toBe('none');
  });
});
