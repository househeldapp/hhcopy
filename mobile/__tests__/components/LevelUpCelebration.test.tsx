/**
 * Level-up celebration.
 *
 * The load-bearing assertion here is the LAST one: no native dependency. Lottie
 * and react-native-svg are absent from the compiled binary and from
 * package.json, so either would force a binary cut and could not ship OTA. A
 * future "let's use Lottie for this" would pass a visual review and fail here.
 *
 * Also pinned: the copy does NOT promise a coupon/token unlock, because no
 * coupon or battle-pass concept exists in the app yet.
 */
import fs from 'fs';
import path from 'path';

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

import { LevelUpCelebration } from '../../src/components/gamification/LevelUpCelebration';

const SOURCE = fs.readFileSync(
  path.join(__dirname, '../../src/components/gamification/LevelUpCelebration.tsx'),
  'utf8'
);
// Import lines only. The component's docstring NAMES lottie and
// react-native-svg to explain why it avoids them, so grepping the whole file
// for those strings is a guaranteed false positive — the first version of this
// test failed on the very comment justifying the constraint.
const IMPORTS = SOURCE.split('\n')
  .filter(line => /^\s*import\b|^\s*}\s*from\b|^\s*from\b/.test(line))
  .join('\n');

describe('LevelUpCelebration', () => {
  it('announces the level reached', () => {
    render(<LevelUpCelebration visible level={7} onDismiss={jest.fn()} />);
    expect(screen.getByText('Level 7')).toBeTruthy();
  });

  it('renders nothing when not visible', () => {
    render(<LevelUpCelebration visible={false} level={7} onDismiss={jest.fn()} />);
    expect(screen.queryByText('Level 7')).toBeNull();
  });

  it('dismisses from the CTA', () => {
    const onDismiss = jest.fn();
    render(<LevelUpCelebration visible level={3} onDismiss={onDismiss} />);
    fireEvent.press(screen.getByText('Nice!'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('does NOT promise a coupon or token unlock', () => {
    // No coupon/battle-pass concept exists yet, so announcing an unlock the
    // app cannot grant would be worse than a plain celebration. Deferred, not
    // dropped — restore the line when a redemption surface ships.
    render(<LevelUpCelebration visible level={4} onDismiss={jest.fn()} />);
    expect(screen.queryByText(/coupon/i)).toBeNull();
    expect(screen.queryByText(/token/i)).toBeNull();
    expect(screen.queryByText(/unlock/i)).toBeNull();
  });

  it('★ uses NO native animation dependency', () => {
    // Reanimated is in the binary; Lottie and SVG are not even in
    // package.json. Adding either makes this component un-OTA-able.
    expect(IMPORTS).toContain("from 'react-native-reanimated'");
    expect(IMPORTS).not.toContain('lottie');
    expect(IMPORTS).not.toContain('react-native-svg');
    expect(IMPORTS).not.toContain('Svg');
  });

  it('honours reduced-motion via the shared hook', () => {
    expect(SOURCE).toContain('useReducedMotion');
  });
});
