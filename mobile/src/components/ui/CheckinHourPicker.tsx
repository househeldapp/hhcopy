/**
 * CheckinHourPicker — a pure-JS hour-only dial (Bryson #5).
 *
 * A single 24-entry snap wheel "12 AM … 11 PM"; index === stored 24h hour
 * (0-23), so no Date/timezone ever enters the mapping (the daily_checkin_hour
 * landmine, CHECKIN_HOUR_DIAL_RECON §2). Built on core RN primitives only —
 * the native datetimepicker has no hour-only mode (minuteInterval caps at 30)
 * and no wheel lib is in the binary, so this is the OTA-safe shape. Entries
 * are also Pressable (tap-to-select) for accessibility and web, where scroll
 * snapping isn't reliable.
 *
 * Controlled: `hour` must be the caller's LOCAL echo state (never the store
 * value mid-gesture — the #451 snap-back root cause lives with the caller).
 */
import React, { useRef } from 'react';
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius } from '../../constants';
import { Text } from './Text';
import { HOUR_LABELS } from '../../utils/checkinHour';

const ITEM_HEIGHT = 40;
const VISIBLE_ROWS = 3; // selected row centered, one neighbor above/below

interface CheckinHourPickerProps {
  /** Stored 24h hour (0-23) — the caller's local-echo state. */
  hour: number;
  onChange: (hour: number) => void;
  label: string;
}

export function CheckinHourPicker({ hour, onChange, label }: CheckinHourPickerProps) {
  const scrollRef = useRef<ScrollView>(null);
  // Distinguish tap-driven programmatic scrolls from finger gestures so a
  // scrollTo doesn't re-fire onChange through onMomentumScrollEnd.
  const suppressMomentum = useRef(false);

  const clampHour = (h: number) => Math.min(23, Math.max(0, h));

  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (suppressMomentum.current) {
      suppressMomentum.current = false;
      return;
    }
    const next = clampHour(Math.round(e.nativeEvent.contentOffset.y / ITEM_HEIGHT));
    if (next !== hour) onChange(next);
  };

  const selectHour = (next: number) => {
    suppressMomentum.current = true;
    scrollRef.current?.scrollTo({ y: next * ITEM_HEIGHT, animated: true });
    if (next !== hour) onChange(next);
  };

  return (
    <View>
      <View style={styles.labelRow}>
        <Ionicons name="time-outline" size={20} color={Colors.textSecondary} />
        <Text variant="bodySmall" color={Colors.textSecondary}>
          {label}
        </Text>
      </View>
      <View style={styles.wheelFrame}>
        <View pointerEvents="none" style={styles.selectionBand} />
        <ScrollView
          ref={scrollRef}
          style={styles.wheel}
          showsVerticalScrollIndicator={false}
          snapToInterval={ITEM_HEIGHT}
          decelerationRate="fast"
          contentOffset={{ x: 0, y: hour * ITEM_HEIGHT }}
          contentContainerStyle={styles.wheelContent}
          onMomentumScrollEnd={settle}
          // Web + Android edge: slow drags can end without momentum; settle
          // on drag end too (settle() no-ops when the hour didn't change).
          onScrollEndDrag={settle}
        >
          {HOUR_LABELS.map((entry, h) => (
            <Pressable
              key={entry}
              onPress={() => selectHour(h)}
              style={styles.item}
              accessibilityRole="button"
              accessibilityLabel={`Check-in hour ${entry}`}
              accessibilityState={{ selected: h === hour }}
            >
              <Text
                variant="body"
                weight={h === hour ? 'bold' : 'regular'}
                color={h === hour ? Colors.textPrimary : Colors.textTertiary}
              >
                {entry}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  wheelFrame: {
    height: ITEM_HEIGHT * VISIBLE_ROWS,
    justifyContent: 'center',
  },
  selectionBand: {
    position: 'absolute',
    top: ITEM_HEIGHT,
    left: 0,
    right: 0,
    height: ITEM_HEIGHT,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
  },
  wheel: {
    height: ITEM_HEIGHT * VISIBLE_ROWS,
  },
  wheelContent: {
    // Pad one row top/bottom so hour 0 and hour 23 can center in the band.
    paddingVertical: ITEM_HEIGHT,
  },
  item: {
    height: ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
