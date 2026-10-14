/**
 * In-period progress — the live feedback half of the XP engine.
 *
 * ★ Deliberately a SEPARATE component from `LevelProgress`, not a new prop on
 * it. LevelProgress renders its bar and its "{totalXp} / N XP to Level L"
 * label from the same XP-within-level source. Repointing that bar at the
 * period ratio would have shipped a contradiction — a kid at 50% of their week
 * but 90% of their level would see a half-full bar labelled "90 / 100 XP".
 *
 * So the two coexist and measure different things honestly:
 *   LevelProgress      — lifetime XP within the current level
 *   PeriodProgressCard — effort completed this week (this file)
 *
 * The numbers are effort-weighted, not chore counts: a High-effort chore moves
 * this further than a Low one. The copy says "effort" rather than "chores" for
 * exactly that reason — "3 of 7 chores" would be wrong whenever the list is
 * mixed.
 */
import { View, StyleSheet } from 'react-native';

import { Colors, Spacing, BorderRadius } from '../../constants';
import { Text } from '../ui';
import type { PeriodProgress } from '../../types';

interface Props {
  progress: PeriodProgress;
  /** Hide the explanatory caption where space is tight. */
  compact?: boolean;
}

/** 0..1, clamped. An empty denominator reads as full — see below. */
export function periodFraction({ numerator, denominator }: PeriodProgress): number {
  // denominator 0 means nothing was assigned, which settles as a FULL award
  // ("a profile with nothing assigned levels anyway"). Showing an empty bar
  // for a week that will pay in full would misinform, so it reads full.
  if (denominator <= 0) return 1;
  return Math.min(1, Math.max(0, numerator / denominator));
}

export function PeriodProgressCard({ progress, compact = false }: Props) {
  const fraction = periodFraction(progress);
  const pct = Math.round(fraction * 100);
  const nothingAssigned = progress.denominator <= 0;

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        {/* The label takes the row's free width. Sized to its own text in a
            space-between row, Android measured it a hair narrow and wrapped
            "week" onto a line that never showed, leaving just "This". */}
        <Text variant="bodySmall" color={Colors.textSecondary} style={styles.label}>
          This week
        </Text>
        <Text variant="bodySmall" weight="semiBold" color={Colors.primary} style={styles.value}>
          {nothingAssigned ? 'All clear' : `${pct}%`}
        </Text>
      </View>

      {/* The role lives on the TRACK, not the wrapper: `accessible` on the
          wrapper would collapse the heading, the percentage and the caption
          into one announcement. This way a screen reader reads them in order
          and the bar reports its own min/max/now. */}
      <View
        style={styles.barTrack}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Effort completed this week"
        accessibilityValue={
          nothingAssigned
            ? { text: 'No chores assigned this week' }
            : { min: 0, max: progress.denominator, now: progress.numerator }
        }
      >
        <View style={[styles.barFill, { width: `${pct}%` }]} />
      </View>

      {!compact && (
        <Text variant="caption" color={Colors.textSecondary} style={styles.caption}>
          {nothingAssigned
            ? 'Nothing assigned — your level still lands this week.'
            : `${progress.numerator} of ${progress.denominator} effort done`}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    marginBottom: Spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.xs,
  },
  label: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  value: {
    flexShrink: 0,
  },
  barTrack: {
    height: 8,
    width: '100%',
    backgroundColor: Colors.border,
    borderRadius: BorderRadius.full,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.full,
  },
  caption: {
    marginTop: Spacing.xs,
  },
});
