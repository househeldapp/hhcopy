/**
 * UI polish — the three first-session illustrations (Tier 0, decorative):
 * NameTagHero (/(setup)/recover), CelebrationHero (/(setup)/complete) and
 * PendingConfirmationHero (subscribe.tsx's #770 "Still Confirming" state).
 *
 * Tier-0 coverage: render + a11y (hidden, non-interactive) + reduced-motion
 * render, plus the one invariant with consequences — the pending art must not
 * use success or error colours, because colour is a claim and the server has
 * confirmed neither. Motion feel is Leke's device gate, not asserted here.
 */
import { AccessibilityInfo } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';

import { CelebrationHero } from '../../src/components/setup/CelebrationHero';
import { NameTagHero } from '../../src/components/setup/NameTagHero';
import { PendingConfirmationHero } from '../../src/components/subscription/PendingConfirmationHero';
import { Colors } from '../../src/constants';

const HIDDEN = { includeHiddenElements: true } as const;

const HEROES = [
  ['NameTagHero', () => <NameTagHero name="" testID="hero" />],
  ['CelebrationHero', () => <CelebrationHero testID="hero" />],
  ['PendingConfirmationHero', () => <PendingConfirmationHero testID="hero" />],
] as const;

type RenderedTree = ReturnType<ReturnType<typeof render>['toJSON']>;
type RenderedNode = Exclude<RenderedTree, null | unknown[]>;

/** Every colour value any host node in the tree is painted with. */
function paintedColours(node: RenderedTree | RenderedNode[]): string[] {
  if (!node) return [];
  if (Array.isArray(node)) return node.flatMap(paintedColours);
  const out: string[] = [];
  const styles = [node.props.style].flat(Infinity).filter(Boolean) as Record<string, unknown>[];
  for (const style of styles) {
    for (const key of ['backgroundColor', 'borderColor', 'color', 'tintColor']) {
      if (typeof style[key] === 'string') out.push(style[key] as string);
    }
  }
  if (typeof node.props.color === 'string') out.push(node.props.color);
  for (const child of node.children ?? []) {
    if (typeof child !== 'string') out.push(...paintedColours(child as RenderedNode));
  }
  return out;
}

describe.each(HEROES)('%s', (_name, renderHero) => {
  it('is a non-interactive, a11y-hidden decorative layer', () => {
    render(renderHero());
    const layer = screen.getByTestId('hero', HIDDEN);
    expect(layer.props.pointerEvents).toBe('none');
    expect(layer.props.accessibilityElementsHidden).toBe(true);
    expect(layer.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('renders its resting state under Reduce Motion', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    render(renderHero());
    await act(async () => {});
    expect(screen.getByTestId('hero', HIDDEN)).toBeTruthy();
    jest.restoreAllMocks();
  });
});

describe('NameTagHero', () => {
  it('fills the tag in with the name being typed', () => {
    render(<NameTagHero name="  Leke " testID="hero" />);
    expect(screen.getByTestId('name-tag-name', HIDDEN).props.children).toBe('Leke');
    expect(screen.queryByTestId('name-tag-blank', HIDDEN)).toBeNull();
  });

  it('shows the blank line, not a name, before anything is typed', () => {
    render(<NameTagHero name="   " testID="hero" />);
    expect(screen.getByTestId('name-tag-blank', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('name-tag-name', HIDDEN)).toBeNull();
  });
});

describe('PendingConfirmationHero — colour is a claim (#770)', () => {
  const CLAIMS = [Colors.success, Colors.successLight, Colors.error, Colors.errorLight];

  it('paints nothing in success or error colours', () => {
    const { toJSON } = render(<PendingConfirmationHero testID="hero" />);
    const colours = paintedColours(toJSON());
    expect(colours.length).toBeGreaterThan(0);
    for (const claim of CLAIMS) expect(colours).not.toContain(claim);
  });

  it('positive control: the same collector DOES find success green in the celebration', () => {
    const { toJSON } = render(<CelebrationHero testID="hero" />);
    expect(paintedColours(toJSON())).toContain(Colors.success);
  });
});
