/**
 * QA-10 #1 — decorative-only welcome background (hybrid concept B: soft
 * gradient + geometric accents + low-opacity playful emoji). Must not block
 * the CTAs (pointerEvents none) and must not disturb the existing copy.
 */
import { render, screen } from '@testing-library/react-native';

import { WelcomeDecor } from '../../src/components/setup/WelcomeDecor';
import SetupWelcome from '../../app/(setup)/welcome';

describe('WelcomeDecor (QA-10 #1)', () => {
  it('renders the playful emoji accents (decorative — a11y-hidden)', () => {
    render(<WelcomeDecor />);
    // Emoji are accessibilityElementsHidden (decorative), so include hidden.
    const opts = { includeHiddenElements: true };
    expect(screen.getByText('🏠', opts)).toBeTruthy();
    expect(screen.getByText('⭐', opts)).toBeTruthy();
    expect(screen.getByText('🎁', opts)).toBeTruthy();
  });

  it('is a non-interactive decorative layer (cannot block the CTAs)', () => {
    render(<WelcomeDecor testID="welcome-decor" />);
    expect(screen.getByTestId('welcome-decor').props.pointerEvents).toBe('none');
  });
});

describe('SetupWelcome — decoration does not disturb the screen', () => {
  it('keeps the headline + CTAs and adds the decoration', () => {
    render(<SetupWelcome />);
    expect(screen.getByText('Welcome to HouseHeld')).toBeTruthy();
    expect(screen.getByText('Get Started')).toBeTruthy();
    expect(screen.getByText('Log in')).toBeTruthy();
    // decoration present behind the content (decorative → a11y-hidden)
    expect(screen.getByText('🏠', { includeHiddenElements: true })).toBeTruthy();
  });
});
