import React, { useMemo } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameDay,
  getDate,
  isSameMonth,
} from 'date-fns';
import { Colors, Spacing, BorderRadius, Shadows } from '../../constants';
import { useCalendarStore, useChoreStore, useProfileStore } from '../../stores';
import { DateCell, type DateCellAssignee } from './DateCell';
import { DayDetailPanel } from './DayDetailPanel';
import { Text } from '../ui';

const DAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const CalendarMonth: React.FC = () => {
  const currentMonth = useCalendarStore(s => s.currentMonth);
  const selectedDate = useCalendarStore(s => s.selectedDate);
  const navigateMonth = useCalendarStore(s => s.navigateMonth);
  const setSelectedDate = useCalendarStore(s => s.setSelectedDate);
  const getInstancesForDate = useChoreStore(s => s.getInstancesForDate);
  const selectedProfileIds = useCalendarStore(s => s.selectedProfileIds);
  const profiles = useProfileStore(s => s.profiles);

  const monthDate = new Date(currentMonth.year, currentMonth.month - 1, 1);
  const monthLabel = format(monthDate, 'MMMM yyyy');
  const today = new Date();

  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(monthDate);
    const monthEnd = endOfMonth(monthDate);
    const gridStart = startOfWeek(monthStart);
    const gridEnd = endOfWeek(monthEnd);
    return eachDayOfInterval({ start: gridStart, end: gridEnd });
  }, [currentMonth.year, currentMonth.month]);

  // Phase 3 hotfix 8 Item 2 (Option B): cell rendering is avatar cluster
  // + total count instead of one color dot per unique assignee. Compute
  // both the deduped assignee list (for the visible avatars + overflow
  // chip) and the raw instance count (for the trailing number) in one
  // pass through the day's instances.
  const getDayCellData = (day: Date): { assignees: DateCellAssignee[]; totalCount: number } => {
    const dateStr = format(day, 'yyyy-MM-dd');
    let instances = getInstancesForDate(dateStr);
    if (selectedProfileIds.length > 0) {
      instances = instances.filter(ci => selectedProfileIds.includes(ci.assignedTo));
    }
    const seen = new Set<string>();
    const assignees: DateCellAssignee[] = [];
    for (const inst of instances) {
      if (seen.has(inst.assignedTo)) continue;
      seen.add(inst.assignedTo);
      const profile = profiles.find(p => p.id === inst.assignedTo);
      assignees.push({
        id: inst.assignedTo,
        name: profile?.name ?? '?',
        color: profile?.avatarColor ?? Colors.textTertiary,
        avatarUrl: profile?.avatarUrl ?? null,
      });
    }
    return { assignees, totalCount: instances.length };
  };

  const handleDayPress = (day: Date) => {
    const dateStr = format(day, 'yyyy-MM-dd');
    setSelectedDate(dateStr);
  };

  const weeks: Date[][] = [];
  for (let i = 0; i < calendarDays.length; i += 7) {
    weeks.push(calendarDays.slice(i, i + 7));
  }

  return (
    <View style={styles.container}>
      <View style={styles.navRow}>
        <Pressable
          onPress={() => navigateMonth(-1)}
          style={styles.navButton}
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text variant="h3">{monthLabel}</Text>
        <Pressable
          onPress={() => navigateMonth(1)}
          style={styles.navButton}
          accessibilityRole="button"
          accessibilityLabel="Next month"
          hitSlop={8}
        >
          <Ionicons name="chevron-forward" size={24} color={Colors.textPrimary} />
        </Pressable>
      </View>

      <View style={styles.headerRow}>
        {DAY_HEADERS.map(day => (
          <View key={day} style={styles.headerCell}>
            <Text variant="caption" color={Colors.textSecondary} style={styles.headerText}>
              {day}
            </Text>
          </View>
        ))}
      </View>

      {weeks.map((week, wi) => (
        <View key={wi} style={styles.weekRow}>
          {week.map((day, di) => {
            const { assignees, totalCount } = getDayCellData(day);
            return (
              <DateCell
                key={di}
                date={getDate(day)}
                isToday={isSameDay(day, today)}
                isSelected={selectedDate === format(day, 'yyyy-MM-dd')}
                isCurrentMonth={isSameMonth(day, monthDate)}
                assignees={assignees}
                totalCount={totalCount}
                onPress={() => handleDayPress(day)}
              />
            );
          })}
        </View>
      ))}

      {selectedDate && (
        <DayDetailPanel dateString={selectedDate} onClose={() => setSelectedDate('')} />
      )}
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
  },
  navButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  headerCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
  },
  headerText: {
    textTransform: 'uppercase',
  },
  weekRow: {
    flexDirection: 'row',
  },
});
