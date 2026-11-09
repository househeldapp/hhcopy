import { useWindowDimensions } from 'react-native';

import { Layout } from '../constants';

/**
 * Scale factor (Layout.compactMinScale…1) for fixed-size decorative art.
 *
 * 1 on a tall window at default text size. It shrinks with window height
 * (iPhone SE, Display Zoom) and with the user's text size, because larger text
 * needs the vertical room more than the art does. Text itself is never scaled
 * by this; it only frees space for it.
 *
 * Reads useWindowDimensions, so it tracks rotation, split-screen and a Text
 * Size change made while the app is running.
 */
export function useCompactScale(): number {
  const { height, fontScale } = useWindowDimensions();
  const textFactor = Math.sqrt(Math.max(1, fontScale));
  const raw = height / (Layout.compactReferenceHeight * textFactor);
  return Math.min(1, Math.max(Layout.compactMinScale, raw));
}
