/**
 * Responsive-layout tokens.
 *
 * The app's fixed-size decorative art (welcome hero, celebration heroes, logos)
 * was sized for a ~390pt × 844pt phone. On a short window — iPhone SE (667pt),
 * any iPhone with Display Zoom on (an iPhone 17 renders 320 × 693pt), or any
 * phone with larger Text Size — that art kept its full height and pushed the
 * screen's text and CTAs off the bottom. `useCompactScale` turns these tokens
 * into a single scale factor so decoration gives its height back first.
 */
export const Layout = {
  /** Window height (pt/dp) at or above which decorative art renders full size. */
  compactReferenceHeight: 820,
  /** The smallest scale decorative art shrinks to. */
  compactMinScale: 0.6,
  /**
   * Text-scale cap for large display headlines inside tight hero layouts.
   * At ~2× a 28pt headline's longest word ("HouseHeld") still fits a 320pt
   * window; past it, iOS breaks the word mid-letter. Body copy is never capped.
   */
  headlineMaxFontScale: 2,
  /**
   * Text-scale cap for CTAs in a pinned (non-scrolling) footer. The footer must
   * stay fully on screen at every Text Size, so its text stops growing at 2×
   * (iOS Accessibility Medium is ~1.8×); everything above it scrolls and keeps
   * scaling without limit.
   */
  pinnedFooterMaxFontScale: 2,
};
