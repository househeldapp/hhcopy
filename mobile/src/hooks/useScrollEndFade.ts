/**
 * useScrollEndFade — "there is more below" state for a ScrollView whose content
 * is clipped by a pinned footer sibling.
 *
 * ★ The defect this exists for: on (setup)/payment.tsx the scroll content is
 * taller than its viewport, so the clip boundary lands mid-card directly above
 * the pay CTA. iOS's scroll indicator is invisible until touch, so a clipped
 * plan card reads as "cut off behind the button" rather than "scroll for more" —
 * which is what App Review saw on iPad in iPhone compatibility mode.
 *
 * Returns `visible` (content overflows AND we are not at the end) plus the
 * ScrollView props that feed it. Pair with <ScrollFadeEdge visible={...} />.
 *
 * Perf: geometry is kept in a ref and only the derived boolean is state, so a
 * scroll gesture re-renders at most twice (fade on, fade off) instead of once
 * per frame.
 */
import { useCallback, useRef, useState } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/** Slack (pt) for float drift and rubber-banding at the end of the list. */
const END_EPSILON = 8;

export function useScrollEndFade() {
  const [visible, setVisible] = useState(false);
  const geometry = useRef({ content: 0, viewport: 0, offset: 0 });

  const recompute = useCallback(() => {
    const { content, viewport, offset } = geometry.current;
    const overflowing = content > viewport + 1;
    const atEnd = offset >= content - viewport - END_EPSILON;
    setVisible(overflowing && !atEnd);
  }, []);

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      geometry.current.viewport = e.nativeEvent.layout.height;
      recompute();
    },
    [recompute]
  );

  const onContentSizeChange = useCallback(
    (_width: number, height: number) => {
      geometry.current.content = height;
      recompute();
    },
    [recompute]
  );

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      geometry.current.offset = e.nativeEvent.contentOffset.y;
      recompute();
    },
    [recompute]
  );

  return {
    visible,
    scrollProps: { onLayout, onContentSizeChange, onScroll, scrollEventThrottle: 32 },
  };
}
