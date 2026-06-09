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
  it('keeps the headline, trial copy, and both CTAs intact', () => {
    render(<SetupWelcome />);
    expect(screen.getByText('Welcome to HouseHeld')).toBeTruthy();
    // Conversion-critical client copy must remain verbatim.
    expect(
      screen.getByText(/Start your\s+7-day trial for \$1 — you can cancel anytime/)
    ).toBeTruthy();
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
