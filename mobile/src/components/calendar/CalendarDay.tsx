import React, { useMemo } from 'react';
import { View, Pressable, ScrollView, StyleSheet } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO, addDays, subDays } from 'date-fns';
import { Colors, Spacing, BorderRadius, Shadows } from '../../constants';
import { useCalendarStore, useChoreStore, useProfileStore } from '../../stores';
import { getDisplayStatus } from '../../stores/choreStore';
import { EffortDots, ChoreStatusBadge, getChoreStatusColor } from '../chores';
import { Avatar, Text } from '../ui';
import type { ChoreInstance } from '../../types';

const PROFILE_COLORS: Record<string, string> = {
  'p-001': Colors.badgeElite,
  'p-002': Colors.primary,
  'p-003': Colors.warning,
  'p-004': Colors.success,
};

const TIMELINE_START = 6;
const TIMELINE_END = 23;

const formatHourLabel = (hour: number): string => {
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const display = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
  return `${display} ${ampm}`;
};

export const CalendarDay: React.FC = () => {
  const router = useRouter();
  const selectedDate = useCalendarStore(s => s.selectedDate);
  const setSelectedDate = useCalendarStore(s => s.setSelectedDate);
  const getInstancesForDate = useChoreStore(s => s.getInstancesForDate);
  const profiles = useProfileStore(s => s.profiles);

  const dateObj = selectedDate ? parseISO(selectedDate) : new Date();
  const dateLabel = format(dateObj, 'EEEE, MMMM d, yyyy');
  const instances = getInstancesForDate(selectedDate || format(new Date(), 'yyyy-MM-dd'));

  const getProfile = (profileId: string) => profiles.find(p => p.id === profileId);

  const { anytimeChores, timedChores } = useMemo(() => {
    const anytime: ChoreInstance[] = [];
    const timed: ChoreInstance[] = [];

    for (const inst of instances) {
      const hour = parseInt(inst.dueTime.split(':')[0], 10);
      if (!inst.dueTime || hour < TIMELINE_START) {
        anytime.push(inst);
      } else {
        timed.push(inst);
      }
    }

    timed.sort((a, b) => a.dueTime.localeCompare(b.dueTime));
    return { anytimeChores: anytime, timedChores: timed };
  }, [instances]);

  const totalChores = instances.length;
  const completedCount = instances.filter(
    i => i.status === 'approved' || i.status === 'awaiting_approval'
  ).length;
  const totalPoints = instances.reduce((sum, i) => sum + i.rewardPoints, 0);

  const timelineHours = useMemo(() => {
    const hours: number[] = [];
    for (let h = TIMELINE_START; h <= TIMELINE_END; h++) {
      hours.push(h);
    }
    return hours;
  }, []);

  const getChoresForHour = (hour: number): ChoreInstance[] => {
    return timedChores.filter(inst => {
      const h = parseInt(inst.dueTime.split(':')[0], 10);
      return h === hour;
    });
  };

  const navigateDay = (delta: number) => {
    const newDate = delta > 0 ? addDays(dateObj, delta) : subDays(dateObj, Math.abs(delta));
    setSelectedDate(format(newDate, 'yyyy-MM-dd'));
  };

  const handleChorePress = (instance: ChoreInstance) => {
    router.push(`/(app)/chores/${instance.id}` as Href);
  };

  const renderChoreBlock = (instance: ChoreInstance) => {
    const profile = getProfile(instance.assignedTo);
    const profileColor = PROFILE_COLORS[instance.assignedTo] || Colors.textTertiary;
    // Phase 2 quick-win #4: border colour-codes the chore state, not the
    // assignee — at-a-glance distinction between Pending / Approved /
    // Rejected. Avatar pill at the right still carries the assignee colour.
    const stateColor = getChoreStatusColor(getDisplayStatus(instance));

    return (
      <Pressable
        key={instance.id}
        style={[styles.choreBlock, { borderLeftColor: stateColor }]}
        onPress={() => handleChorePress(instance)}
        accessibilityRole="button"
        accessibilityLabel={`${instance.choreName}, ${instance.status}`}
      >
        <View style={styles.choreBlockMain}>
          <Text variant="body" weight="semiBold" style={styles.choreBlockName} numberOfLines={1}>
            {instance.choreName}
          </Text>
          <View style={styles.choreBlockMeta}>
            <EffortDots level={instance.effortLevel} size={6} />
            <ChoreStatusBadge status={instance.status} />
          </View>
        </View>
        <Avatar name={profile?.name || '?'} size="sm" backgroundColor={profileColor} />
      </Pressable>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.navRow}>
        <Pressable
          onPress={() => navigateDay(-1)}
          style={styles.navButton}
          accessibilityRole="button"
          accessibilityLabel="Previous day"
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text variant="h4" style={styles.dateLabel}>
          {dateLabel}
        </Text>
        <Pressable
          onPress={() => navigateDay(1)}
          style={styles.navButton}
          accessibilityRole="button"
          accessibilityLabel="Next day"
          hitSlop={8}
        >
          <Ionicons name="chevron-forward" size={24} color={Colors.textPrimary} />
        </Pressable>
      </View>

      <View style={styles.statsRow}>
        <Text variant="caption" color={Colors.textSecondary}>
          {totalChores} chore{totalChores !== 1 ? 's' : ''}
        </Text>
        <View style={styles.statDivider} />
        <Text variant="caption" color={Colors.textSecondary}>
          {completedCount} complete
        </Text>
        <View style={styles.statDivider} />
        <Text variant="caption" color={Colors.textSecondary}>
          {totalPoints} pts available today
        </Text>
      </View>

      <ScrollView
        style={styles.scrollContainer}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
      >
        {anytimeChores.length > 0 && (
          <View style={styles.anytimeSection}>
            <View style={styles.anytimeLabelRow}>
              <Ionicons name="time-outline" size={16} color={Colors.textSecondary} />
              <Text
                variant="bodySmall"
                weight="semiBold"
                color={Colors.textSecondary}
                style={styles.anytimeLabel}
              >
                Anytime
              </Text>
            </View>
            {anytimeChores.map(inst => renderChoreBlock(inst))}
          </View>
        )}

        <View style={styles.timeline}>
          {timelineHours.map(hour => {
            const hourChores = getChoresForHour(hour);
            return (
              <View key={hour} style={styles.timelineRow}>
                <View style={styles.hourLabelCol}>
                  <Text variant="caption" color={Colors.textTertiary}>
                    {formatHourLabel(hour)}
                  </Text>
                </View>
                <View style={styles.timelineLine} />
                <View style={styles.hourContent}>
                  {hourChores.length > 0 ? (
                    hourChores.map(inst => renderChoreBlock(inst))
                  ) : (
                    <View style={styles.emptyHourSlot} />
                  )}
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
};

const HOUR_ROW_MIN_HEIGHT = 56;

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.sm,
    flex: 1,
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
  dateLabel: {
    textAlign: 'center',
    flex: 1,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.sm,
    marginBottom: Spacing.sm,
    gap: Spacing.xs,
  },
  statDivider: {
    width: 1,
    height: 12,
    backgroundColor: Colors.border,
  },
  scrollContainer: {
    flex: 1,
  },
  anytimeSection: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  anytimeLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: Spacing.xs,
  },
  anytimeLabel: {
    textTransform: 'uppercase',
  },
  timeline: {
    paddingBottom: Spacing.lg,
  },
  timelineRow: {
    flexDirection: 'row',
    minHeight: HOUR_ROW_MIN_HEIGHT,
    alignItems: 'flex-start',
  },
  hourLabelCol: {
    width: 56,
    paddingTop: 2,
    alignItems: 'flex-end',
    paddingRight: Spacing.xs,
  },
  timelineLine: {
    width: 1,
    backgroundColor: Colors.border,
    alignSelf: 'stretch',
  },
  hourContent: {
    flex: 1,
    paddingLeft: Spacing.xs,
    paddingVertical: 2,
  },
  emptyHourSlot: {
    height: HOUR_ROW_MIN_HEIGHT - 4,
  },
  choreBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceSecondary,
    borderLeftWidth: 3,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    marginBottom: 4,
    minHeight: 48,
  },
  choreBlockMain: {
    flex: 1,
    marginRight: Spacing.xs,
  },
  choreBlockName: {
    marginBottom: 2,
  },
  choreBlockMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
});
