import React, { useEffect, useMemo } from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, subDays } from 'date-fns';
import { Colors, Spacing, BorderRadius } from '../../../src/constants';
import { Card, ProgressRing, Avatar, Text, ScreenHero } from '../../../src/components/ui';
import { EffortDots, ChoreStatusBadge } from '../../../src/components/chores';
import { useChoreStore, useProfileStore } from '../../../src/stores';
import type { ChoreInstance } from '../../../src/types';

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

function sortByTime(a: ChoreInstance, b: ChoreInstance): number {
  return a.dueTime.localeCompare(b.dueTime);
}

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

const TodayTaskRow: React.FC<{
  instance: ChoreInstance;
  profileName: string;
}> = ({ instance, profileName }) => {
  const isCompleted = instance.status === 'approved';

  return (
    <View style={taskRowStyles.container}>
      <Text
        variant="bodySmall"
        weight="medium"
        color={Colors.textSecondary}
        style={taskRowStyles.time}
      >
        {formatDueTime(instance.dueTime)}
      </Text>
      <View style={taskRowStyles.middle}>
        <Text
          variant="body"
          weight="semiBold"
          color={isCompleted ? Colors.textTertiary : Colors.textPrimary}
          style={isCompleted ? taskRowStyles.nameCompleted : undefined}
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
    width: 68,
  },
  middle: {
    flex: 1,
    gap: 4,
  },
  nameCompleted: {
    textDecorationLine: 'line-through',
  },
  right: {
    alignItems: 'flex-end',
    gap: 4,
  },
});

const YesterdayRow: React.FC<{ instance: ChoreInstance }> = ({ instance }) => {
  const isCompleted = instance.status === 'approved' || instance.status === 'awaiting_approval';
  const isMissed = instance.status === 'incomplete' || instance.status === 'rejected';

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
        variant="body"
        color={isCompleted ? Colors.textSecondary : Colors.textPrimary}
        style={yesterdayRowStyles.name}
        numberOfLines={1}
      >
        {instance.choreName}
      </Text>
      <Text variant="caption" weight="semiBold" color={Colors.secondary}>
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
    flex: 1,
  },
});

const StreakRow: React.FC<{ streak: StreakItem }> = ({ streak }) => (
  <View style={streakStyles.row}>
    <Ionicons name={streak.icon} size={18} color={Colors.primary} />
    <Text variant="body" style={streakStyles.label} numberOfLines={1}>
      {streak.label}
    </Text>
    <Text variant="bodySmall" weight="semiBold" color={Colors.primary}>
      🔥 {streak.days}
    </Text>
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
    flex: 1,
  },
});

export default function DailyOverviewScreen() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const profiles = useProfileStore(s => s.profiles);
  const load = useChoreStore(s => s.load);
  const chores = useChoreStore(s => s.chores);
  const getTodayInstances = useChoreStore(s => s.getTodayInstances);
  const getInstancesForDate = useChoreStore(s => s.getInstancesForDate);

  useEffect(() => {
    if (chores.length === 0) {
      load();
    }
  }, [chores.length, load]);

  const today = new Date();
  const formattedDate = format(today, 'EEEE, MMM d');
  const yesterdayStr = format(subDays(today, 1), 'yyyy-MM-dd');

  const profileNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of profiles) {
      map[p.id] = p.name;
    }
    return map;
  }, [profiles]);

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

  const motivationMessage =
    todayCompleted > 0 || yesterdayCompleted >= yesterdayTotal * 0.8
      ? "Great job! You're on a roll!"
      : "Let's get back on track today!";

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScreenHero title="Daily Overview" subtitle={formattedDate} onBack={() => router.back()} />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Card style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.cardHeaderLeft}>
              <Ionicons name="today-outline" size={20} color={Colors.primary} />
              <Text variant="h4">Today&apos;s Tasks</Text>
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

          <Text variant="body" color={Colors.textSecondary} style={styles.cardSummarySpacing}>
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
            <Text variant="body" color={Colors.textTertiary} style={styles.noTasksText}>
              No chores scheduled for today.
            </Text>
          )}
        </Card>

        <Card style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.cardHeaderLeft}>
              <Ionicons name="time-outline" size={20} color={Colors.secondary} />
              <Text variant="h4">Yesterday&apos;s Recap</Text>
            </View>
          </View>

          <View style={styles.statsRow}>
            <View style={styles.statItem}>
              <Text variant="bodyLarge" weight="bold">
                {yesterdayCompleted}/{yesterdayTotal}
              </Text>
              <Text variant="caption" color={Colors.textSecondary} style={styles.statLabelSpacing}>
                Completed
              </Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statItem}>
              <Text variant="bodyLarge" weight="bold">
                {yesterdayPoints}
              </Text>
              <Text variant="caption" color={Colors.textSecondary} style={styles.statLabelSpacing}>
                Points Earned
              </Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statItem}>
              <Text variant="bodyLarge" weight="bold">
                🔥 3
              </Text>
              <Text variant="caption" color={Colors.textSecondary} style={styles.statLabelSpacing}>
                Streak
              </Text>
            </View>
          </View>

          {yesterdayInstances.length > 0 ? (
            <View style={styles.taskList}>
              {yesterdayInstances.map(instance => (
                <YesterdayRow key={instance.id} instance={instance} />
              ))}
            </View>
          ) : (
            <Text variant="body" color={Colors.textTertiary} style={styles.noTasksText}>
              No chores yesterday.
            </Text>
          )}
        </Card>

        <Card style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.cardHeaderLeft}>
              <Ionicons name="flame-outline" size={20} color={Colors.warning} />
              <Text variant="h4">Active Streaks</Text>
            </View>
          </View>

          {MOCK_STREAKS.map((streak, index) => (
            <StreakRow key={index} streak={streak} />
          ))}

          <View style={styles.motivationBanner}>
            <Ionicons name="sparkles" size={18} color={Colors.primary} />
            <Text
              variant="body"
              weight="medium"
              color={Colors.primary}
              style={styles.motivationText}
            >
              {motivationMessage}
            </Text>
          </View>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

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
  cardSummarySpacing: {
    marginBottom: Spacing.sm,
  },
  taskList: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: Spacing.xs,
  },
  noTasksText: {
    textAlign: 'center',
    paddingVertical: Spacing.md,
  },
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
  statLabelSpacing: {
    marginTop: 2,
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: Colors.border,
  },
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
    flex: 1,
  },
});
