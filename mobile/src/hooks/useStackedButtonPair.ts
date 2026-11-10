import { useWindowDimensions } from 'react-native';

import { Layout, Spacing } from '../constants';

/**
 * True when a 50/50 pair of footer buttons can't fit its labels side by side.
 *
 * Compares the inner width of one half-width button (window minus the footer's
 * padding and gap, halved, minus the button's own padding) with the width the
 * longest pair label needs at the user's text size. Side by side on a normal
 * phone at default size (unchanged); stacked on a 320pt window (Display Zoom)
 * or at large Text Sizes, where "Save Changes" otherwise broke mid-word.
 */
export function useStackedButtonPair(): boolean {
  const { width, fontScale } = useWindowDimensions();
  const halfInner = (width - 2 * Spacing.md - Spacing.sm) / 2 - 2 * Spacing.md;
  return Layout.pairButtonLabelWidth * Math.max(1, fontScale) > halfInner;
}
