import React, { useMemo } from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { addDays, format, getDay, getDate } from 'date-fns';
import { Colors, Spacing } from '../../constants';
import { Text } from '../ui';
import type { MonthlyRule } from '../../types';

interface SchedulePreviewProps {
  scheduleType: 'recurring' | 'on_request';
  recurrencePattern: string | null;
  recurrenceDays: number[];
  recurrenceInterval: number;
  monthlyDays?: number[];
  monthlyRules?: MonthlyRule[];
}

// QA-9 #3: preview window widened from 14 → 60 days (Bryson).
const PREVIEW_DAYS = 60;

function isNthDayOfWeekInMonth(date: Date, ordinal: number, dow: number): boolean {
  if (getDay(date) !== dow) return false;
  const dayOfMonth = getDate(date);
  const weekIndex = Math.ceil(dayOfMonth / 7);
  return weekIndex === ordinal;
}

export const SchedulePreview: React.FC<SchedulePreviewProps> = ({
  scheduleType,
  recurrencePattern,
  recurrenceDays,
  recurrenceInterval,
  monthlyDays = [1],
  monthlyRules = [],
}) => {
  const days = useMemo(() => {
    const today = new Date();
    const result: { date: Date; label: string; dayLabel: string; isScheduled: boolean }[] = [];

    for (let i = 0; i < PREVIEW_DAYS; i++) {
      const d = addDays(today, i);
      const dayOfWeek = getDay(d);

      let isScheduled = false;

      if (scheduleType === 'recurring' && recurrencePattern) {
        switch (recurrencePattern) {
          case 'daily':
            isScheduled = recurrenceInterval > 0 && i % recurrenceInterval === 0;
            break;
          case 'weekly':
            // δ-3 #10: weekly + recurrenceInterval=2 replaces former
            // bi_weekly. Anchor on today + i, modulo interval-weeks.
            isScheduled =
              recurrenceDays.includes(dayOfWeek) &&
              (recurrenceInterval <= 1 || Math.floor(i / 7) % recurrenceInterval === 0);
            break;
          case 'monthly':
            isScheduled = monthlyDays.includes(getDate(d));
            break;
          case 'custom':
            isScheduled = monthlyRules.some(rule =>
              isNthDayOfWeekInMonth(d, rule.ordinal, rule.dayOfWeek)
            );
            break;
        }
      }

      result.push({
        date: d,
        label: format(d, 'MMM d'),
        dayLabel: format(d, 'EEE'),
        isScheduled,
      });
    }
    return result;
  }, [
    scheduleType,
    recurrencePattern,
    recurrenceDays,
    recurrenceInterval,
    monthlyDays,
    monthlyRules,
  ]);

  if (scheduleType !== 'recurring') return null;

  const scheduledCount = days.filter(d => d.isScheduled).length;

  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  // δ-3 #10: "Every other X" surfaces as weekly + recurrenceInterval=2.
  const everyOtherDescription =
    recurrencePattern === 'weekly' && recurrenceInterval === 2 && recurrenceDays.length > 0
      ? `Every other ${recurrenceDays.map(d => DAY_NAMES[d]).join(', ')}`
      : null;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text variant="bodySmall" weight="semiBold">
          Schedule Preview
        </Text>
        {everyOtherDescription && (
          <Text variant="caption" color={Colors.textTertiary}>
            {everyOtherDescription}
          </Text>
        )}
        <Text variant="caption" color={Colors.textTertiary}>
          {scheduledCount} occurrence{scheduledCount !== 1 ? 's' : ''} in next {PREVIEW_DAYS} days
        </Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {days.map((day, index) => (
          <View key={index} style={styles.dayColumn}>
            <Text variant="caption" color={Colors.textSecondary}>
              {day.dayLabel}
            </Text>
            <Text variant="caption" color={Colors.textTertiary}>
              {day.label}
            </Text>
            <View style={[styles.dot, day.isScheduled ? styles.dotActive : styles.dotInactive]} />
          </View>
        ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: Spacing.xs,
  },
  header: {
    gap: 2,
  },
  scrollContent: {
    paddingVertical: Spacing.xs,
    gap: 4,
  },
  dayColumn: {
    width: 54,
    alignItems: 'center',
    gap: 4,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  dotActive: {
    backgroundColor: Colors.primary,
  },
  dotInactive: {
    backgroundColor: Colors.border,
  },
});
