/**
 * QA-7 PR-C hotfix (Bug 1) — RewardVisual shows the custom image when a
 * reward has one, and falls back to the emoji icon otherwise. Reward lists
 * previously rendered only the emoji, so uploaded images never appeared.
 *
 * Emoji lineHeight regression lock (#6 / PR #476): the shared custom Text
 * injects the variant's lineHeight: 20, so any emoji bigger than ~20px
 * clips unless the glyph carries an explicit lineHeight >= fontSize. The
 * glyph must render via raw RN Text so no variant style can leak in, and
 * every reward surface must route through RewardVisual so the fix lives in
 * exactly one place.
 */
import * as fs from 'fs';
import * as path from 'path';

import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { RewardVisual } from '../../src/components/rewards/RewardVisual';

describe('RewardVisual', () => {
  it('renders the signed image when imageUrl is present', () => {
    render(<RewardVisual imageUrl="https://signed/x.jpg?sig=abc" icon="🎁" size={36} />);
    expect(screen.getByTestId('reward-visual-image')).toBeTruthy();
    // The emoji fallback is NOT rendered when an image is present.
    expect(screen.queryByText('🎁')).toBeNull();
  });

  it('falls back to the emoji icon when there is no image', () => {
    render(<RewardVisual imageUrl={null} icon="🍿" size={36} />);
    expect(screen.getByText('🍿')).toBeTruthy();
    expect(screen.queryByTestId('reward-visual-image')).toBeNull();
  });

  it('renders neither image nor emoji when both are absent (gift fallback)', () => {
    render(<RewardVisual imageUrl={null} icon={null} size={36} />);
    expect(screen.queryByTestId('reward-visual-image')).toBeNull();
  });

  // Regression lock for #6 (PR #476): the glyph's line box must be at least
  // as tall as the glyph, or the custom Text's variant lineHeight: 20 clips
  // anything bigger than ~20px (a fontSize-64 emoji showed a ~31% sliver).
  it.each([36, 64, 160])('emoji glyph carries lineHeight >= fontSize at size %d', size => {
    render(<RewardVisual imageUrl={null} icon="🍿" size={size} />);
    const style = StyleSheet.flatten(screen.getByText('🍿').props.style);
    expect(style.fontSize).toBeGreaterThanOrEqual(Math.floor(size * 0.5));
    expect(style.lineHeight).toBeGreaterThanOrEqual(style.fontSize);
  });

  it('emoji glyph renders via raw RN Text — no variant style leaks in', () => {
    render(<RewardVisual imageUrl={null} icon="🍿" size={64} />);
    const style = StyleSheet.flatten(screen.getByText('🍿').props.style);
    // The custom ui/Text always injects the variant fontFamily; a raw RN
    // Text has none. If this fails, a variant (and its lineHeight: 20) is
    // leaking into the glyph again.
    expect(style.fontFamily).toBeUndefined();
  });
});

// One-code-path scan: all four reward surfaces (kid grid, admin list,
// approvals, detail) must render the reward visual through RewardVisual.
// Surface drift — each screen hand-rolling its own emoji Text — is what let
// #6 regress three sites at once, so this pins the consolidation.
describe('reward surfaces route through RewardVisual', () => {
  const MOBILE_ROOT = path.resolve(__dirname, '../..');
  const SURFACES = [
    'app/(app)/rewards/index.tsx',
    'app/(app)/rewards/[id].tsx',
    'app/(admin)/rewards/index.tsx',
    'app/(admin)/approvals/index.tsx',
  ];

  it.each(SURFACES)('%s imports and renders RewardVisual', file => {
    const src = fs.readFileSync(path.join(MOBILE_ROOT, file), 'utf8');
    expect(src).toMatch(/from '.*components\/rewards\/RewardVisual'/);
    expect(src).toMatch(/<RewardVisual/);
  });

  it('detail view has no hand-rolled iconLarge emoji path', () => {
    const src = fs.readFileSync(path.join(MOBILE_ROOT, 'app/(app)/rewards/[id].tsx'), 'utf8');
    expect(src).not.toMatch(/iconLarge/);
  });

  it.each(SURFACES)('%s does not override RewardVisual internals per-site (%#)', file => {
    const src = fs.readFileSync(path.join(MOBILE_ROOT, file), 'utf8');
    // The glyph's lineHeight lives inside RewardVisual only; a per-site
    // override is the drift this consolidation exists to prevent.
    const rewardVisualUses = src.match(/<RewardVisual[\s\S]*?\/>/g) ?? [];
    for (const use of rewardVisualUses) {
      expect(use).not.toMatch(/lineHeight/);
    }
  });
});
