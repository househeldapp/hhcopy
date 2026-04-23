import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, isSameDay, parseISO, subDays } from 'date-fns';

import { Colors, Spacing, BorderRadius, Shadows } from '../../src/constants';
import {
  Avatar,
  Chip,
  EmojiIcon,
  IconButton,
  QuickActionCircle,
  Text,
  WeekStrip,
} from '../../src/components/ui';
import {
  useProfileStore,
  useChoreStore,
  useGamificationStore,
  useNotificationStore,
  useAllowanceStore,
} from '../../src/stores';
import { useTodayStats, useTotalPendingApprovals } from '../../src/hooks';
import type { ChoreInstance, Profile } from '../../src/types';

function formatChoreTime(dueTime: string): string {
  // dueTime is "HH:mm"; render as "h:mm AM/PM".
  try {
    const parsed = parseISO(`1970-01-01T${dueTime}:00`);
    return format(parsed, 'h:mm a');
  } catch {
    return dueTime;
  }
}

export default function Home() {
  const router = useRouter();

  const activeProfile = useProfileStore(s => s.activeProfile);
  const profiles = useProfileStore(s => s.profiles);

  const choreInstances = useChoreStore(s => s.choreInstances);
  const loadChoreData = useChoreStore(s => s.load);
  const getInstancesForDate = useChoreStore(s => s.getInstancesForDate);

  const familyStreak = useGamificationStore(s => s.familyStreak);
  const loadGamificationData = useGamificationStore(s => s.load);

  const unreadCount = useNotificationStore(s => s.unreadCount);
  const loadAllowanceData = useAllowanceStore(s => s.load);

  useEffect(() => {
    if (choreInstances.length === 0) loadChoreData();
    loadGamificationData();
    loadAllowanceData();
  }, [choreInstances.length, loadChoreData, loadGamificationData, loadAllowanceData]);

  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [recapExpanded, setRecapExpanded] = useState(false);

  const isAdmin = activeProfile?.role === 'admin';
  const activeProfileId = activeProfile?.id;

  const todayStats = useTodayStats(activeProfileId);
  const pendingApprovals = useTotalPendingApprovals();

  const selectedDateStr = format(selectedDate, 'yyyy-MM-dd');
  const selectedIsToday = isSameDay(selectedDate, new Date());

  // Chores for the selected day, grouped by assignee.
  const choresByProfile = useMemo(() => {
    const map: Record<string, ChoreInstance[]> = {};
    for (const ci of getInstancesForDate(selectedDateStr)) {
      if (!map[ci.assignedTo]) map[ci.assignedTo] = [];
      map[ci.assignedTo].push(ci);
    }
    return map;
  }, [getInstancesForDate, selectedDateStr, choreInstances]);

  // Markers for the week strip: which upcoming days have any chore?
  const weekMarkers = useMemo(() => {
    const markers: Record<string, boolean> = {};
    for (const ci of choreInstances) {
      markers[ci.dueDate] = true;
    }
    return markers;
  }, [choreInstances]);

  // Yesterday's recap (unchanged scope).
  const yesterdayRecap = useMemo(() => {
    const yesterdayStr = format(subDays(new Date(), 1), 'yyyy-MM-dd');
    const all = getInstancesForDate(yesterdayStr).filter(
      ci => isAdmin || ci.assignedTo === activeProfileId
    );
    if (all.length === 0) return null;
    const completed = all.filter(ci => ci.status === 'approved');
    const pointsEarned = completed.reduce((sum, ci) => sum + (ci.rewardPoints ?? 0), 0);
    const xpEarned = completed.reduce((sum, ci) => sum + (ci.xpAwarded ?? 0), 0);
    const rate = completed.length / all.length;
    let message: string;
    if (rate >= 1) message = 'Perfect day! You crushed it!';
    else if (rate >= 0.8) message = 'Great job yesterday!';
    else if (rate >= 0.5) message = "Good effort — let's do even better today!";
    else message = "Tough day — today's a fresh start!";
    return { all, completed, pointsEarned, xpEarned, message };
  }, [getInstancesForDate, activeProfileId, isAdmin, choreInstances]);

  const toggleSection = (profileId: string) => {
    setCollapsedSections(prev => ({ ...prev, [profileId]: !prev[profileId] }));
  };

  const greetingName = activeProfile?.name ?? 'there';
  const todayLabel = format(selectedDate, 'EEEE, MMMM d');

  const handleSettings = () => {
    router.push((isAdmin ? '/(admin)' : '/(app)/profile') as Href);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero row */}
        <View style={styles.hero}>
          <Pressable
            onPress={() => router.push('/profile-select' as Href)}
            style={styles.heroLeft}
            accessibilityRole="button"
            accessibilityLabel="Switch profile"
          >
            <Avatar
              name={greetingName}
              imageUrl={activeProfile?.avatarUrl}
              size="md"
              backgroundColor={activeProfile?.avatarColor ?? undefined}
            />
            <View style={styles.heroText}>
              <Text variant="h3">Hi, {greetingName}</Text>
              <Text variant="bodySmall" color={Colors.textSecondary}>
                {todayLabel}
              </Text>
            </View>
          </Pressable>

          <View style={styles.heroRight}>
            {familyStreak.currentStreak > 0 && (
              <Chip
                variant="warning"
                size="sm"
                label={String(familyStreak.currentStreak)}
                trailing={<Text style={styles.streakEmoji}>🔥</Text>}
              />
            )}
            <View style={styles.bellWrap}>
              <IconButton
                icon="notifications-outline"
                size={40}
                color={Colors.textPrimary}
                onPress={() => router.push('/(app)/notifications' as Href)}
              />
              {unreadCount > 0 && <View style={styles.bellDot} />}
            </View>
            <IconButton
              icon="settings-outline"
              size={40}
              color={Colors.textPrimary}
              onPress={handleSettings}
            />
          </View>
        </View>

        {/* Daily summary pill */}
        <View style={styles.summaryRow}>
          <Text variant="bodyLarge" color={Colors.textPrimary}>
            {todayStats.completed}/{todayStats.total} chores today
          </Text>
          <Chip
            variant="warning"
            size="md"
            label={`+ ${todayStats.pointsEarnedToday} pts  ·  $${todayStats.dollarsEarnedToday.toFixed(2)}`}
          />
        </View>

        {/* Quick-action grid */}
        <View style={styles.quickRow}>
          {isAdmin && (
            <QuickActionCircle
              icon={<Ionicons name="add" size={28} color={Colors.white} />}
              label="Add chore"
              variant="primary"
              onPress={() => router.push('/(app)/chores/request' as Href)}
            />
          )}
          {isAdmin && (
            <QuickActionCircle
              icon={<Ionicons name="checkmark" size={26} color={Colors.primary} />}
              label="Approvals"
              tintColor={Colors.quickActionApprovalsBg}
              badgeCount={pendingApprovals}
              onPress={() => router.push('/(admin)/approvals' as Href)}
            />
          )}
          <QuickActionCircle
            icon={<Ionicons name="calendar-outline" size={26} color={Colors.primary} />}
            label="Calendar"
            tintColor={Colors.quickActionCalendarBg}
            onPress={() => router.push('/(app)/calendar' as Href)}
          />
          <QuickActionCircle
            icon={<Ionicons name="gift-outline" size={26} color={Colors.primary} />}
            label="Rewards"
            tintColor={Colors.quickActionRewardsBg}
            onPress={() => router.push('/(app)/rewards' as Href)}
          />
        </View>

        {/* Week strip */}
        <View style={styles.weekStripWrap}>
          <WeekStrip
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            markers={weekMarkers}
          />
        </View>

        {/* Section header */}
        <View style={styles.sectionHeader}>
          <Text variant="h4">
            {selectedIsToday ? "Today's chores" : `${format(selectedDate, 'EEEE')}'s chores`}
          </Text>
          <Pressable
            onPress={() => router.push('/(app)/chores' as Href)}
            accessibilityRole="button"
          >
            <Text variant="button" color={Colors.primary}>
              View all
            </Text>
          </Pressable>
        </View>

        {/* Grouped chore list */}
        {profiles.map((profile: Profile) => {
          const userChores = choresByProfile[profile.id] ?? [];
          const userCompleted = userChores.filter(c => c.status === 'approved').length;
          const userPoints = userChores
            .filter(c => c.status === 'approved')
            .reduce((sum, c) => sum + (c.rewardPoints ?? 0), 0);
          const hasAny = userChores.length > 0;
          const defaultCollapsed = !hasAny;
          const isCollapsed = collapsedSections[profile.id] ?? defaultCollapsed;

          return (
            <View key={profile.id} style={styles.groupCard}>
              <Pressable
                onPress={() => toggleSection(profile.id)}
                style={styles.groupHeader}
                accessibilityRole="button"
                accessibilityState={{ expanded: !isCollapsed }}
              >
                <Avatar
                  name={profile.name}
                  imageUrl={profile.avatarUrl}
                  size="md"
                  backgroundColor={profile.avatarColor ?? undefined}
                />
                <View style={styles.groupText}>
                  <Text variant="bodyLarge" weight="semiBold">
                    {profile.name}
                  </Text>
                  <View style={styles.groupMeta}>
                    <Text variant="bodySmall" color={Colors.textSecondary}>
                      {userCompleted} of {userChores.length} done
                    </Text>
                    <Text variant="bodySmall" color={Colors.primary} weight="semiBold">
                      {`+${userPoints} pts`}
                    </Text>
                  </View>
                </View>
                <Ionicons
                  name={isCollapsed ? 'chevron-forward' : 'chevron-down'}
                  size={20}
                  color={Colors.textTertiary}
                />
              </Pressable>

              {!isCollapsed && hasAny && (
                <View style={styles.choreList}>
                  {userChores.map(chore => {
                    const done = chore.status === 'approved';
                    const isOwn = chore.assignedTo === activeProfileId;
                    const canTap = isAdmin || isOwn;
                    return (
                      <Pressable
                        key={chore.id}
                        onPress={
                          canTap
                            ? () =>
                                router.push({
                                  pathname: '/(app)/chores/[id]',
                                  params: { id: chore.id },
                                } as Href)
                            : undefined
                        }
                        style={({ pressed }) => [
                          styles.choreRow,
                          pressed && canTap && styles.choreRowPressed,
                        ]}
                        accessibilityRole={canTap ? 'button' : undefined}
                        accessibilityLabel={chore.choreName}
                      >
                        <View style={[styles.checkbox, done && styles.checkboxDone]}>
                          {done && <Ionicons name="checkmark" size={14} color={Colors.white} />}
                        </View>
                        <EmojiIcon
                          emoji={chore.icon || '📋'}
                          size="sm"
                          containerBg={Colors.emojiTintNeutral}
                          containerRadius="md"
                        />
                        <View style={styles.choreInfo}>
                          <Text
                            variant="body"
                            weight="semiBold"
                            color={done ? Colors.textTertiary : Colors.textPrimary}
                            style={done ? styles.struck : undefined}
                          >
                            {chore.choreName}
                          </Text>
                          <Text variant="bodySmall" color={Colors.textSecondary}>
                            {formatChoreTime(chore.dueTime)} · {chore.room}
                          </Text>
                        </View>
                        <Chip variant="success" size="sm" label={`+${chore.rewardPoints}`} />
                      </Pressable>
                    );
                  })}
                </View>
              )}

              {!isCollapsed && !hasAny && (
                <View style={styles.choreList}>
                  <Text variant="bodySmall" color={Colors.textTertiary}>
                    No chores due {selectedIsToday ? 'today' : 'that day'}.
                  </Text>
                </View>
              )}
            </View>
          );
        })}

        {/* Yesterday's Recap — preserved per "functionality survives the restyle" */}
        {yesterdayRecap && (
          <View style={styles.recapCard}>
            <Pressable
              onPress={() => setRecapExpanded(e => !e)}
              style={styles.recapHeader}
              accessibilityRole="button"
              accessibilityState={{ expanded: recapExpanded }}
            >
              <Text variant="h4">Yesterday&apos;s Recap</Text>
              <Ionicons
                name={recapExpanded ? 'chevron-up' : 'chevron-down'}
                size={20}
                color={Colors.textSecondary}
              />
            </Pressable>
            {recapExpanded && (
              <View style={styles.recapBody}>
                <Text variant="body">
                  Completed: {yesterdayRecap.completed.length}/{yesterdayRecap.all.length} chores
                </Text>
                <Text variant="body" color={Colors.secondary}>
                  Points earned: {yesterdayRecap.pointsEarned} pts
                </Text>
                <Text variant="body" color={Colors.accent}>
                  XP earned: {yesterdayRecap.xpEarned} XP
                </Text>
                <Text variant="body" weight="semiBold" color={Colors.primary}>
                  {yesterdayRecap.message}
                </Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.lg,
    gap: Spacing.smPlus,
  },

  // Hero
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flexShrink: 1,
  },
  heroText: {
    flexShrink: 1,
  },
  heroRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  streakEmoji: {
    fontSize: 14,
  },
  bellWrap: {
    position: 'relative',
  },
  bellDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.accent,
    borderWidth: 2,
    borderColor: Colors.background,
  },

  // Daily summary
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },

  // Quick-action grid
  quickRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-around',
  },

  // Week strip
  weekStripWrap: {
    paddingVertical: Spacing.xs,
  },

  // Section header
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  // Group card
  groupCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.sm,
    ...Shadows.sm,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  groupText: {
    flex: 1,
  },
  groupMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  choreList: {
    marginTop: Spacing.sm,
    gap: Spacing.xs,
  },
  choreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  choreRowPressed: {
    opacity: 0.7,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: BorderRadius.circle,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxDone: {
    backgroundColor: Colors.success,
    borderColor: Colors.success,
  },
  choreInfo: {
    flex: 1,
  },
  struck: {
    textDecorationLine: 'line-through',
  },

  // Recap
  recapCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  recapHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  recapBody: {
    marginTop: Spacing.sm,
    gap: Spacing.xs,
  },
});
