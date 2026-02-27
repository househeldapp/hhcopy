import React, { useMemo } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  format,
  parseISO,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameDay,
  getDate,
} from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import { useCalendarStore, useChoreStore } from '../../stores';
import type { ChoreInstance } from '../../types';

const PROFILE_COLORS: Record<string, string> = {
  'p-001': '#ec4899',
  'p-002': '#2563EB',
  'p-003': '#f59e0b',
  'p-004': '#22c55e',
};

const DAY_ABBREVS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const CalendarWeek: React.FC = () => {
  const router = useRouter();
  const selectedDate = useCalendarStore(s => s.selectedDate);
  const navigateWeek = useCalendarStore(s => s.navigateWeek);
  const getInstancesForDate = useChoreStore(s => s.getInstancesForDate);

  const today = new Date();
  const anchorDate = selectedDate ? parseISO(selectedDate) : today;

  const weekDays = useMemo(() => {
    const weekStart = startOfWeek(anchorDate);
    const weekEnd = endOfWeek(anchorDate);
    return eachDayOfInterval({ start: weekStart, end: weekEnd });
  }, [selectedDate]);

  const weekRangeLabel = useMemo(() => {
    const start = weekDays[0];
    const end = weekDays[6];
    if (start.getMonth() === end.getMonth()) {
      return `${format(start, 'MMM d')} - ${format(end, 'd, yyyy')}`;
    }
    return `${format(start, 'MMM d')} - ${format(end, 'MMM d, yyyy')}`;
  }, [weekDays]);

  const formatTime = (time: string) => {
    const [h, m] = time.split(':');
    const hour = parseInt(h, 10);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const display = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
    return `${display}:${m} ${ampm}`;
  };

  const handleChorePress = (instance: ChoreInstance) => {
    router.push(`/(app)/chores/${instance.choreId}` as Href);
  };

  return (
    <View style={styles.container}>
      {/* Week navigation header */}
      <View style={styles.navRow}>
        <Pressable
          onPress={() => navigateWeek(-1)}
          style={styles.navButton}
          accessibilityRole="button"
          accessibilityLabel="Previous week"
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.rangeLabel}>{weekRangeLabel}</Text>
        <Pressable
          onPress={() => navigateWeek(1)}
          style={styles.navButton}
          accessibilityRole="button"
          accessibilityLabel="Next week"
          hitSlop={8}
        >
          <Ionicons name="chevron-forward" size={24} color={Colors.textPrimary} />
        </Pressable>
      </View>

      {/* Week columns */}
      <ScrollView horizontal={false} showsVerticalScrollIndicator={false}>
        <View style={styles.columnsRow}>
          {weekDays.map((day, index) => {
            const isToday = isSameDay(day, today);
            const dateStr = format(day, 'yyyy-MM-dd');
            const instances = getInstancesForDate(dateStr);

            return (
              <View key={index} style={styles.column}>
                {/* Column header */}
                <View style={[styles.colHeader, isToday && styles.colHeaderToday]}>
                  <Text style={[styles.dayAbbrev, isToday && styles.dayAbbrevToday]}>
                    {DAY_ABBREVS[index]}
                  </Text>
                  <Text style={[styles.dateNumber, isToday && styles.dateNumberToday]}>
                    {getDate(day)}
                  </Text>
                </View>

                {/* Chore cards stacked */}
                <View style={styles.cardsContainer}>
                  {instances.map(instance => {
                    const profileColor = PROFILE_COLORS[instance.assignedTo] || Colors.textTertiary;
                    return (
                      <Pressable
                        key={instance.id}
                        style={[styles.choreCard, { borderLeftColor: profileColor }]}
                        onPress={() => handleChorePress(instance)}
                        accessibilityRole="button"
                        accessibilityLabel={`${instance.choreName}, ${formatTime(instance.dueTime)}`}
                      >
                        <Text style={styles.choreCardName} numberOfLines={1}>
                          {instance.choreName}
                        </Text>
                        <Text style={styles.choreCardTime}>{formatTime(instance.dueTime)}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.sm,
    ...Shadows.sm,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  navButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rangeLabel: {
    ...Typography.h4,
    color: Colors.textPrimary,
    textAlign: 'center',
    flex: 1,
  },
  columnsRow: {
    flexDirection: 'row',
    gap: 2,
  },
  column: {
    flex: 1,
    minWidth: 0,
  },
  colHeader: {
    alignItems: 'center',
    paddingVertical: 4,
    borderRadius: BorderRadius.sm,
    marginBottom: 4,
  },
  colHeaderToday: {
    backgroundColor: `${Colors.primary}1A`,
  },
  dayAbbrev: {
    ...Typography.caption,
    color: Colors.textSecondary,
    textTransform: 'uppercase',
  },
  dayAbbrevToday: {
    color: Colors.primary,
  },
  dateNumber: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  dateNumberToday: {
    color: Colors.primary,
    fontFamily: Typography.fontFamily.bold,
  },
  cardsContainer: {
    gap: 3,
    minHeight: 120,
  },
  choreCard: {
    backgroundColor: Colors.surfaceSecondary,
    borderLeftWidth: 3,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 4,
    paddingVertical: 4,
    minHeight: 44,
    justifyContent: 'center',
  },
  choreCardName: {
    fontSize: 10,
    fontFamily: Typography.fontFamily.medium,
    color: Colors.textPrimary,
    lineHeight: 13,
  },
  choreCardTime: {
    fontSize: 9,
    fontFamily: Typography.fontFamily.regular,
    color: Colors.textSecondary,
    lineHeight: 12,
    marginTop: 1,
  },
});
