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
  /**
   * Text-scale cap for screen/section header titles (ScreenHero, TabHeader
   * greeting). Uncapped, an h2 title at iOS Accessibility XL (~2.6×) wrapped to
   * four lines and filled half an iPhone SE ("Household Settings" = 338pt), and
   * long words broke mid-letter ("Leaderbo / ard"). 1.5× keeps them to about
   * two lines on a 320pt window; the screen's body copy still scales fully.
   */
  headerTitleMaxFontScale: 1.5,
  /**
   * Text-scale cap for labels inside fixed-size controls: segmented-toggle
   * cells, quick-action captions, badges overlaid on a fixed avatar. These
   * also shrink-to-fit, so a label never truncates to "Lowe…" or spills into
   * its neighbour ("RequestCalendarRewards").
   */
  controlLabelMaxFontScale: 1.5,
  /**
   * Text-scale cap for bottom tab-bar labels. iOS's own tab bars don't grow
   * their labels with Dynamic Type at all; uncapped, ours broke mid-word
   * ("Ho / me") and the bar took a third of an iPhone SE.
   */
  tabLabelMaxFontScale: 1.3,
  /**
   * Narrowest a text column may get beside a trailing action button before the
   * row wraps the button onto its own line. Squeezed narrower, chore names broke
   * mid-word ("Org / aniz / e") at large text. Rows at default size on a 320pt
   * window still fit on one line.
   */
  minReadableTextWidth: 110,
  /**
   * Text-scale cap for a banner pinned above every screen (the lapsed-
   * subscription banner). It never scrolls away, so uncapped at Accessibility
   * XL it took more than half an iPhone SE and pushed the screen's own content
   * below the fold.
   */
  pinnedBannerMaxFontScale: 1.5,
  /**
   * Width (pt at 1×) the longest label in a 50/50 footer button pair needs —
   * "Save Changes" in the 16pt button face. `useStackedButtonPair` stacks the
   * pair when this, times the text scale, exceeds one half-button's width.
   */
  pairButtonLabelWidth: 106,
};
