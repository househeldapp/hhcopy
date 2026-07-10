import React, { useMemo } from 'react';
import { View, Pressable, ScrollView, StyleSheet } from 'react-native';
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
import { Colors, Spacing, BorderRadius, Shadows } from '../../constants';
import { useCalendarStore, useChoreStore } from '../../stores';
import { getDisplayStatus } from '../../stores/choreStore';
import { Text } from '../ui';
import { getChoreStatusColor } from '../chores';
import type { ChoreInstance } from '../../types';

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
    router.push(`/(app)/chores/${instance.id}` as Href);
  };

  return (
    <View style={styles.container}>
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
        <Text variant="h4" style={styles.rangeLabel}>
          {weekRangeLabel}
        </Text>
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

      <ScrollView horizontal={false} showsVerticalScrollIndicator={false}>
        <View style={styles.columnsRow}>
          {weekDays.map((day, index) => {
            const isToday = isSameDay(day, today);
            const dateStr = format(day, 'yyyy-MM-dd');
            const instances = getInstancesForDate(dateStr);

            return (
              <View key={index} style={styles.column}>
                <View style={[styles.colHeader, isToday && styles.colHeaderToday]}>
                  <Text
                    variant="caption"
                    color={isToday ? Colors.primary : Colors.textSecondary}
                    style={styles.dayAbbrev}
                  >
                    {DAY_ABBREVS[index]}
                  </Text>
                  <Text
                    variant="body"
                    weight={isToday ? 'bold' : 'semiBold'}
                    color={isToday ? Colors.primary : Colors.textPrimary}
                  >
                    {getDate(day)}
                  </Text>
                </View>

                <View style={styles.cardsContainer}>
                  {instances.map(instance => {
                    // Phase 2 quick-win #4: card border colour-codes the
                    // chore's state, not the assignee's avatar — at a glance
                    // a parent can see "X chores still pending vs Y rejected
                    // vs Z approved" without opening anything. Avatar
                    // colours remain on profiles + day-detail rows.
                    const stateColor = getChoreStatusColor(getDisplayStatus(instance));
                    return (
                      <Pressable
                        key={instance.id}
                        style={[styles.choreCard, { borderLeftColor: stateColor }]}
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
    textTransform: 'uppercase',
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
  // Dense week grid cards: use sub-caption sizes (10/9px) that fall below the
  // bodySmall/caption token tier. Kept inline to avoid adding a token for a
  // one-component density variant.
  choreCardName: {
    fontSize: 10,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textPrimary,
    lineHeight: 13,
  },
  choreCardTime: {
    fontSize: 9,
    fontFamily: 'Nunito_400Regular',
    // Bryson QA #3: due-by time reads in the error red so overdue-risk
    // stands out on the calendar cards specifically (not other surfaces).
    color: Colors.error,
    lineHeight: 12,
    marginTop: 1,
  },
});
