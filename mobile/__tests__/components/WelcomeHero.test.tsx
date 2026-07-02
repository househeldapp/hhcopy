/**
 * UR — Animated Welcome Restyle (Tier 0, decorative). WelcomeHero replaces the
 * retired emoji/gradient WelcomeDecor with a View-composed animated house +
 * floating icon badges + drifting blobs. Tier-0 coverage: render + a11y +
 * "decoration does not disturb the screen's copy/CTAs". Motion itself (timing,
 * feel) is Leke's on-device gate, not asserted here.
 */
import { render, screen } from '@testing-library/react-native';

import { WelcomeHero } from '../../src/components/setup/WelcomeHero';
import SetupWelcome from '../../app/(setup)/welcome';

describe('WelcomeHero (UR animated welcome)', () => {
  it('renders as a non-interactive, a11y-hidden decorative layer', () => {
    render(<WelcomeHero testID="welcome-hero" />);
    // The layer is a11y-hidden by design, so include hidden elements.
    const layer = screen.getByTestId('welcome-hero', { includeHiddenElements: true });
    expect(layer.props.pointerEvents).toBe('none');
    // Purely decorative — kept out of the screen-reader tree.
    expect(layer.props.accessibilityElementsHidden).toBe(true);
    expect(layer.props.importantForAccessibility).toBe('no-hide-descendants');
  });
});

describe('SetupWelcome — hero does not disturb the screen', () => {
  it('keeps the headline, subhead copy, and both CTAs intact', () => {
    render(<SetupWelcome />);
    expect(screen.getByText('Welcome to HouseHeld')).toBeTruthy();
    // Bryson UR #9: subhead ends at "…a few minutes" — the 7-day-trial line
    // was explicitly cut and must NOT reappear.
    expect(
      screen.getByText('Set up chores, rewards, and allowance for your family in a few minutes.')
    ).toBeTruthy();
    expect(screen.queryByText(/7-day trial/)).toBeNull();
    expect(screen.getByText('Get Started')).toBeTruthy();
    expect(screen.getByText('Log in')).toBeTruthy();
  });
});

describe('WelcomeHero — sparkle bursts (concept gap-fill)', () => {
  it('renders the four one-shot sparkle dots inside the decorative layer', () => {
    render(<WelcomeHero testID="welcome-hero" />);
    const sparkles = screen.getAllByTestId(/welcome-hero-sparkle-/, {
      includeHiddenElements: true,
    });
    expect(sparkles).toHaveLength(4);
  });
});
