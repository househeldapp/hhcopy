import React, { useEffect, useMemo } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, subDays } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { Card, ProgressRing, Avatar } from '../../../src/components/ui';
import { EffortDots, ChoreStatusBadge } from '../../../src/components/chores';
import { useChoreStore, useProfileStore } from '../../../src/stores';
import type { ChoreInstance } from '../../../src/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Convert "HH:mm" to "h:mm a" (e.g. "18:00" -> "6:00 PM"). */
function formatDueTime(time: string): string {
  if (!time) return '';
  const [hStr, mStr] = time.split(':');
  let h = parseInt(hStr, 10);
  const m = mStr ?? '00';
  if (Number.isNaN(h)) return time;
  const period = h >= 12 ? 'PM' : 'AM';
  if (h === 0) h = 12;
  else if (h > 12) h -= 12;
  return `${h}:${m} ${period}`;
}

/** Sort instances by dueTime ascending. */
function sortByTime(a: ChoreInstance, b: ChoreInstance): number {
  return a.dueTime.localeCompare(b.dueTime);
}

// ---------------------------------------------------------------------------
// Mock Streak Data
// ---------------------------------------------------------------------------

interface StreakItem {
  label: string;
  days: number;
  icon: React.ComponentProps<typeof Ionicons>['name'];
}

const MOCK_STREAKS: StreakItem[] = [
  { label: 'Make Bed', days: 5, icon: 'bed-outline' },
  { label: 'Clean Kitchen', days: 3, icon: 'restaurant-outline' },
  { label: 'Take Out Trash', days: 2, icon: 'trash-outline' },
];

// ---------------------------------------------------------------------------
// Today's Task Row
// ---------------------------------------------------------------------------

const TodayTaskRow: React.FC<{
  instance: ChoreInstance;
  profileName: string;
}> = ({ instance, profileName }) => {
  const isCompleted = instance.status === 'approved';

  return (
    <View style={taskRowStyles.container}>
      <Text style={taskRowStyles.time}>{formatDueTime(instance.dueTime)}</Text>
      <View style={taskRowStyles.middle}>
        <Text
          style={[taskRowStyles.name, isCompleted && taskRowStyles.nameCompleted]}
          numberOfLines={1}
        >
          {instance.choreName}
        </Text>
        <EffortDots level={instance.effortLevel} size={6} />
      </View>
      <View style={taskRowStyles.right}>
        <Avatar name={profileName || instance.assignedTo} size="sm" />
        <ChoreStatusBadge status={instance.status} />
      </View>
    </View>
  );
};

const taskRowStyles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 48,
    gap: Spacing.xs,
  },
  time: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.medium,
    color: Colors.textSecondary,
    width: 68,
  },
  middle: {
    flex: 1,
    gap: 4,
  },
  name: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  nameCompleted: {
    textDecorationLine: 'line-through',
    color: Colors.textTertiary,
  },
  right: {
    alignItems: 'flex-end',
    gap: 4,
  },
});

// ---------------------------------------------------------------------------
// Yesterday Chore Row
// ---------------------------------------------------------------------------

const YesterdayRow: React.FC<{ instance: ChoreInstance }> = ({ instance }) => {
  const isCompleted = instance.status === 'approved' || instance.status === 'awaiting_approval';
  const isMissed = instance.status === 'pending' || instance.status === 'rejected';

  return (
    <View style={[yesterdayRowStyles.container, isMissed && yesterdayRowStyles.missed]}>
      <View style={yesterdayRowStyles.iconWrap}>
        {isCompleted ? (
          <Ionicons name="checkmark-circle" size={20} color={Colors.success} />
        ) : (
          <Ionicons name="close-circle" size={20} color={Colors.error} />
        )}
      </View>
      <Text
        style={[yesterdayRowStyles.name, isCompleted && yesterdayRowStyles.nameCompleted]}
        numberOfLines={1}
      >
        {instance.choreName}
      </Text>
      <Text style={yesterdayRowStyles.points}>
        {isCompleted ? `+${instance.rewardPoints} pts` : 'Missed'}
      </Text>
    </View>
  );
};

const yesterdayRowStyles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 44,
    gap: Spacing.xs,
  },
  missed: {
    backgroundColor: `${Colors.error}0A`,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.xs,
  },
  iconWrap: {
    width: 24,
    alignItems: 'center',
  },
  name: {
    ...Typography.body,
    color: Colors.textPrimary,
    flex: 1,
  },
  nameCompleted: {
    color: Colors.textSecondary,
  },
  points: {
    ...Typography.caption,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.secondary,
  },
});

// ---------------------------------------------------------------------------
// Streak Row
// ---------------------------------------------------------------------------

const StreakRow: React.FC<{ streak: StreakItem }> = ({ streak }) => (
  <View style={streakStyles.row}>
    <Ionicons name={streak.icon} size={18} color={Colors.primary} />
    <Text style={streakStyles.label} numberOfLines={1}>
      {streak.label}
    </Text>
    <Text style={streakStyles.days}>{streak.days} days</Text>
  </View>
);

const streakStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 44,
    gap: Spacing.xs,
  },
  label: {
    ...Typography.body,
    color: Colors.textPrimary,
    flex: 1,
  },
  days: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.primary,
  },
});

// ---------------------------------------------------------------------------
// Main Screen
// ---------------------------------------------------------------------------

export default function DailyOverviewScreen() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const profiles = useProfileStore(s => s.profiles);
  const loadMockData = useChoreStore(s => s.loadMockData);
  const chores = useChoreStore(s => s.chores);
  const getTodayInstances = useChoreStore(s => s.getTodayInstances);
  const getInstancesForDate = useChoreStore(s => s.getInstancesForDate);

  useEffect(() => {
    if (chores.length === 0) {
      loadMockData();
    }
  }, [chores.length, loadMockData]);

  const today = new Date();
  const formattedDate = format(today, 'EEEE, MMM d');
  const yesterdayStr = format(subDays(today, 1), 'yyyy-MM-dd');

  // Profile name lookup
  const profileNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of profiles) {
      map[p.id] = p.name;
    }
    return map;
  }, [profiles]);

  // Today's instances (optionally filtered by active profile)
  const isAdmin = activeProfile?.role === 'admin';
  const profileFilter = isAdmin ? undefined : activeProfile?.id;

  const todayInstances = useMemo(() => {
    const instances = getTodayInstances(profileFilter);
    return [...instances].sort(sortByTime);
  }, [getTodayInstances, profileFilter]);

  const todayCompleted = useMemo(
    () => todayInstances.filter(i => i.status === 'approved').length,
    [todayInstances]
  );
  const todayTotal = todayInstances.length;
  const todayProgress = todayTotal > 0 ? todayCompleted / todayTotal : 0;

  // Yesterday's instances
  const yesterdayInstances = useMemo(() => {
    const all = getInstancesForDate(yesterdayStr);
    if (profileFilter) {
      return all.filter(i => i.assignedTo === profileFilter);
    }
    return all;
  }, [getInstancesForDate, yesterdayStr, profileFilter]);

  const yesterdayCompleted = useMemo(
    () =>
      yesterdayInstances.filter(i => i.status === 'approved' || i.status === 'awaiting_approval')
        .length,
    [yesterdayInstances]
  );
  const yesterdayTotal = yesterdayInstances.length;
  const yesterdayPoints = useMemo(
    () => yesterdayInstances.reduce((sum, i) => sum + i.xpAwarded, 0),
    [yesterdayInstances]
  );

  // Motivation message
  const motivationMessage =
    todayCompleted > 0 || yesterdayCompleted >= yesterdayTotal * 0.8
      ? "Great job! You're on a roll!"
      : "Let's get back on track today!";

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
          </Pressable>
          <View style={styles.headerText}>
            <Text style={styles.headerTitle}>Daily Overview</Text>
            <Text style={styles.headerDate}>{formattedDate}</Text>
          </View>
        </View>

        {/* Today's Schedule Card */}
        <Card style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.cardHeaderLeft}>
              <Ionicons name="today-outline" size={20} color={Colors.primary} />
              <Text style={styles.cardTitle}>Today's Tasks</Text>
            </View>
            <ProgressRing
              progress={todayProgress}
              size={52}
              strokeWidth={5}
              color={Colors.primary}
              centerColor={Colors.surface}
              numerator={todayCompleted}
              denominator={todayTotal}
            />
          </View>

          <Text style={styles.cardSummary}>
            {todayTotal} {todayTotal === 1 ? 'Chore' : 'Chores'} today
          </Text>

          {todayInstances.length > 0 ? (
            <View style={styles.taskList}>
              {todayInstances.map(instance => (
                <TodayTaskRow
                  key={instance.id}
                  instance={instance}
                  profileName={profileNameMap[instance.assignedTo] || instance.assignedTo}
                />
              ))}
            </View>
          ) : (
            <Text style={styles.noTasksText}>No chores scheduled for today.</Text>
          )}
        </Card>

        {/* Yesterday's Recap Card */}
        <Card style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.cardHeaderLeft}>
              <Ionicons name="time-outline" size={20} color={Colors.secondary} />
              <Text style={styles.cardTitle}>Yesterday's Recap</Text>
            </View>
          </View>

          {/* Stats row */}
          <View style={styles.statsRow}>
            <View style={styles.statItem}>
              <Text style={styles.statValue}>
                {yesterdayCompleted}/{yesterdayTotal}
              </Text>
              <Text style={styles.statLabel}>Completed</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statItem}>
              <Text style={styles.statValue}>{yesterdayPoints}</Text>
              <Text style={styles.statLabel}>Points Earned</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statItem}>
              <Text style={styles.statValue}>🔥 3 days</Text>
              <Text style={styles.statLabel}>Streak</Text>
            </View>
          </View>

          {/* Yesterday's chore list */}
          {yesterdayInstances.length > 0 ? (
            <View style={styles.taskList}>
              {yesterdayInstances.map(instance => (
                <YesterdayRow key={instance.id} instance={instance} />
              ))}
            </View>
          ) : (
            <Text style={styles.noTasksText}>No chores yesterday.</Text>
          )}
        </Card>

        {/* Streak & Motivation Section */}
        <Card style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.cardHeaderLeft}>
              <Ionicons name="flame-outline" size={20} color={Colors.warning} />
              <Text style={styles.cardTitle}>Active Streaks</Text>
            </View>
          </View>

          {MOCK_STREAKS.map((streak, index) => (
            <StreakRow key={index} streak={streak} />
          ))}

          <View style={styles.motivationBanner}>
            <Ionicons name="sparkles" size={18} color={Colors.primary} />
            <Text style={styles.motivationText}>{motivationMessage}</Text>
          </View>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: Spacing.sm,
    gap: Spacing.sm,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: BorderRadius.circle,
  },
  headerText: {
    flex: 1,
    paddingTop: 2,
  },
  headerTitle: {
    ...Typography.h2,
    color: Colors.textPrimary,
  },
  headerDate: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginTop: 2,
  },

  // Cards
  card: {
    marginTop: Spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.xs,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  cardTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
  },
  cardSummary: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginBottom: Spacing.sm,
  },

  // Task list
  taskList: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: Spacing.xs,
  },

  noTasksText: {
    ...Typography.body,
    color: Colors.textTertiary,
    textAlign: 'center',
    paddingVertical: Spacing.md,
  },

  // Stats row
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
  },
  statValue: {
    ...Typography.bodyLarge,
    fontFamily: Typography.fontFamily.bold,
    color: Colors.textPrimary,
  },
  statLabel: {
    ...Typography.caption,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: Colors.border,
  },

  // Motivation
  motivationBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: `${Colors.primary}10`,
    borderRadius: BorderRadius.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    marginTop: Spacing.sm,
    gap: Spacing.xs,
  },
  motivationText: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.medium,
    color: Colors.primary,
    flex: 1,
  },
});
