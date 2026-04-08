import React, { useMemo } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { addDays, format, getDay, getDate } from 'date-fns';
import { Colors, Typography, Spacing } from '../../constants';
import type { MonthlyRule } from '../../types';

interface SchedulePreviewProps {
  scheduleType: 'recurring' | 'on_request';
  recurrencePattern: string | null;
  recurrenceDays: number[];
  recurrenceInterval: number;
  monthlyDays?: number[];
  monthlyRules?: MonthlyRule[];
}

const PREVIEW_DAYS = 14;

/**
 * Determine whether a given date is the Nth occurrence of a specific
 * day-of-week within its month (e.g. "2nd Tuesday").
 */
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
      const dayOfWeek = getDay(d); // 0=Sun..6=Sat

      let isScheduled = false;

      if (scheduleType === 'recurring' && recurrencePattern) {
        switch (recurrencePattern) {
          case 'daily':
            // Every N days from today
            isScheduled = recurrenceInterval > 0 && i % recurrenceInterval === 0;
            break;
          case 'weekly':
          case 'bi_weekly':
            isScheduled = recurrenceDays.includes(dayOfWeek);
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

  const biWeeklyDescription =
    recurrencePattern === 'bi_weekly' && recurrenceDays.length > 0
      ? `Every other ${recurrenceDays.map(d => DAY_NAMES[d]).join(', ')}`
      : null;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Schedule Preview</Text>
        {biWeeklyDescription && <Text style={styles.subtitle}>{biWeeklyDescription}</Text>}
        <Text style={styles.subtitle}>
          {scheduledCount} occurrence{scheduledCount !== 1 ? 's' : ''} in next 14 days
        </Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {days.map((day, index) => (
          <View key={index} style={styles.dayColumn}>
            <Text style={styles.dayLabel}>{day.dayLabel}</Text>
            <Text style={styles.dateLabel}>{day.label}</Text>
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
  title: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  subtitle: {
    ...Typography.caption,
    color: Colors.textTertiary,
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
  dayLabel: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  dateLabel: {
    ...Typography.caption,
    color: Colors.textTertiary,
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
