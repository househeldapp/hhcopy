import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO, subDays } from 'date-fns';

import { Colors, Spacing, BorderRadius, Shadows } from '../../src/constants';
import {
  Avatar,
  Chip,
  EmojiIcon,
  QuickActionCircle,
  TabHeader,
  Text,
} from '../../src/components/ui';
import { ChoreStatusBadge } from '../../src/components/chores';
import {
  useProfileStore,
  useChoreStore,
  useGamificationStore,
  useAllowanceStore,
} from '../../src/stores';
import { getDisplayStatus } from '../../src/stores/choreStore';
import { useTodayStats, useTotalPendingApprovals, useTotalPendingRequests } from '../../src/hooks';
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
  const getInstancesForDate = useChoreStore(s => s.getInstancesForDate);
  const loading = useChoreStore(s => s.loading);
  const loaded = useChoreStore(s => s.loaded);
  // Stale-while-revalidate: the spinner shows only while the store has NEVER
  // successfully loaded. Once `loaded` flips, focus refetches revalidate
  // silently behind the cached list — the old `length === 0` guard re-showed
  // the spinner on every focus for a genuinely-empty household.
  const isInitialLoad = loading && !loaded;

  const loadGamificationData = useGamificationStore(s => s.load);
  const loadAllowanceData = useAllowanceStore(s => s.load);
  // Pre-meeting design polish (S1): streak moved out of TabHeader into the
  // hero summary line below. Only renders when streak >= 1.
  const familyStreak = useGamificationStore(s => s.familyStreak);

  // Reload on every focus so navigating back from chore-create / approvals
  // shows fresh data without a manual refresh (symmetric-refresh rule) —
  // but never block render on it: cached data stays visible while the
  // refetch lands. Self-heal still admin-gated, and un-awaited: it's a
  // background repair that must not extend the loading window.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;

      const run = async () => {
        await useChoreStore.getState().loadFromApi();
        if (!cancelled && activeProfile?.role === 'admin') {
          void useChoreStore.getState().generateInstancesIfNeeded();
        }
      };

      run();
      loadGamificationData();
      loadAllowanceData();

      return () => {
        cancelled = true;
      };
    }, [activeProfile?.role, loadGamificationData, loadAllowanceData])
  );

  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [recapExpanded, setRecapExpanded] = useState(false);

  const isAdmin = activeProfile?.role === 'admin';
  const activeProfileId = activeProfile?.id;

  const todayStats = useTodayStats(activeProfileId);
  // Smoke #4: server-computed ledger sum (UTC day), same source as the
  // balance — replaces the old client-side chore-default sum.
  const earnedToday = activeProfile?.earnedToday ?? 0;
  const pendingApprovals = useTotalPendingApprovals();
  const pendingRequests = useTotalPendingRequests();

  // Phase 2 quick-win #1: home is today-only. The week strip + day picker
  // moved fully to /(app)/calendar. Picking a different day in the header
  // was a Bryson testflight confusion source.
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  // Today's chores grouped by assignee.
  const choresByProfile = useMemo(() => {
    const map: Record<string, ChoreInstance[]> = {};
    for (const ci of getInstancesForDate(todayStr)) {
      if (!map[ci.assignedTo]) map[ci.assignedTo] = [];
      map[ci.assignedTo].push(ci);
    }
    return map;
  }, [getInstancesForDate, todayStr, choreInstances]);

  // Yesterday's recap (unchanged scope).
  const yesterdayRecap = useMemo(() => {
    const yesterdayStr = format(subDays(new Date(), 1), 'yyyy-MM-dd');
    const all = getInstancesForDate(yesterdayStr).filter(
      ci => isAdmin || ci.assignedTo === activeProfileId
    );
    if (all.length === 0) return null;
    const completed = all.filter(ci => ci.status === 'approved');
    // Credited points only — see the recap card's comment for why the nominal
    // `rewardPoints` sum is not the figure to show.
    const xpEarned = completed.reduce((sum, ci) => sum + (ci.xpAwarded ?? 0), 0);
    const rate = completed.length / all.length;
    let message: string;
    if (rate >= 1) message = 'Perfect day! You crushed it!';
    else if (rate >= 0.8) message = 'Great job yesterday!';
    else if (rate >= 0.5) message = "Good effort — let's do even better today!";
    else message = "Tough day — today's a fresh start!";
    return { all, completed, xpEarned, message };
  }, [getInstancesForDate, activeProfileId, isAdmin, choreInstances]);

  const toggleSection = (profileId: string) => {
    setCollapsedSections(prev => ({ ...prev, [profileId]: !prev[profileId] }));
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        // Bryson #21: keep notifications + settings reachable while
        // scrolling. TabHeader is the index-0 child of ScrollView.
        stickyHeaderIndices={[0]}
      >
        <TabHeader />

        {/* Daily summary pill */}
        <View style={styles.summaryRow}>
          <Text variant="bodyLarge" color={Colors.textPrimary}>
            {todayStats.completed}/{todayStats.total} chores today
            {familyStreak.currentStreak >= 1 ? ` · 🔥${familyStreak.currentStreak}` : ''}
            {earnedToday > 0 ? ` · ${earnedToday} pts` : ''}
          </Text>
          <Chip
            variant="warning"
            size="md"
            // Show balance (canonical persistent source) + earned-today.
            // Mirrors the per-profile dual-axis from PR #145 — the
            // earned-today number alone (previous label) read "0 pts"
            // for kids with all today's chores still pending, which
            // Bryson reported as a wallet display. Both figures come from
            // the same server ledger (smoke #4), so they can't drift.
            label={`${activeProfile?.pointsBalance ?? 0} pts  ·  +${earnedToday} today`}
          />
        </View>

        {/* Quick-action grid */}
        <View style={styles.quickRow}>
          {isAdmin ? (
            <>
              <QuickActionCircle
                icon={<Ionicons name="add" size={28} color={Colors.white} />}
                label="Add chore"
                variant="primary"
                onPress={() => router.push('/(admin)/chores/create' as Href)}
              />
              <QuickActionCircle
                icon={<Ionicons name="shield-checkmark-outline" size={26} color={Colors.primary} />}
                label="Approvals"
                tintColor={Colors.quickActionApprovalsBg}
                badgeCount={pendingApprovals}
                onPress={() => router.push('/(admin)/approvals' as Href)}
              />
              <QuickActionCircle
                icon={<Ionicons name="calendar-outline" size={26} color={Colors.primary} />}
                label="Calendar"
                tintColor={Colors.quickActionCalendarBg}
                onPress={() => router.push('/(app)/calendar' as Href)}
              />
              <QuickActionCircle
                icon={<Ionicons name="hand-right-outline" size={26} color={Colors.primary} />}
                label="Requests"
                tintColor={Colors.quickActionRequestsBg}
                badgeCount={pendingRequests}
                onPress={() => router.push('/(admin)/requests' as Href)}
              />
            </>
          ) : (
            <>
              <QuickActionCircle
                icon={<Ionicons name="hand-left-outline" size={26} color={Colors.primary} />}
                label="Request"
                tintColor={Colors.quickActionRequestsBg}
                onPress={() => router.push('/(app)/chores/request' as Href)}
              />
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
            </>
          )}
        </View>

        {/* Section header */}
        <View style={styles.sectionHeader}>
          <Text variant="h4">Today&apos;s chores</Text>
          <Pressable
            onPress={() => router.push('/(app)/chores' as Href)}
            accessibilityRole="button"
          >
            <Text variant="button" color={Colors.primary}>
              My chores
            </Text>
          </Pressable>
        </View>

        {/* Grouped chore list */}
        {isInitialLoad ? (
          <View style={styles.loadingPlaceholder}>
            <ActivityIndicator size="large" color={Colors.primary} />
          </View>
        ) : null}
        {(() => {
          if (isInitialLoad) return null;
          // Hide profile groups with no chores for the selected day. Showing
          // empty 0/0 rows for every household member added noise — Bryson's
          // QA flagged Mom-as-admin's empty row as confusing. Single empty-
          // state line when no profile has any chores on the selected day.
          //
          // Order (QA-1 item 12): active profile's section first, then other
          // profiles alphabetically by name. Sort recomputes on profile
          // switch because activeProfileId is in the comparator closure.
          const visibleProfiles = profiles
            .filter((p: Profile) => (choresByProfile[p.id]?.length ?? 0) > 0)
            .sort((a: Profile, b: Profile) => {
              if (a.id === activeProfileId) return -1;
              if (b.id === activeProfileId) return 1;
              return a.name.localeCompare(b.name);
            });
          if (visibleProfiles.length === 0) {
            return (
              <Text variant="bodySmall" color={Colors.textSecondary} style={styles.emptyDayText}>
                No chores today!
              </Text>
            );
          }
          return visibleProfiles.map((profile: Profile) => {
            const userChores = choresByProfile[profile.id] ?? [];
            const userCompleted = userChores.filter(c => c.status === 'approved').length;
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
                    size="sm"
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
                      const displayStatus = getDisplayStatus(chore);
                      // Phase 2 quick-win #2: show the same Pending /
                      // Rejected pill My Chores uses, so the home view
                      // distinguishes "awaiting admin sign-off" and
                      // "kicked back for redo" from regular pending.
                      const showStatusBadge =
                        displayStatus === 'awaiting_approval' || displayStatus === 'rejected';
                      return (
                        <Pressable
                          key={chore.id}
                          onPress={
                            canTap
                              ? () =>
                                  router.push({
                                    pathname: '/(app)/chores/[id]',
                                    params: { id: chore.id, from: '/(app)' },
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
                              Due by {formatChoreTime(chore.dueTime)} · {chore.room}
                            </Text>
                          </View>
                          {showStatusBadge ? <ChoreStatusBadge status={displayStatus} /> : null}
                        </Pressable>
                      );
                    })}
                  </View>
                )}

                {!isCollapsed && !hasAny && (
                  <View style={styles.choreList}>
                    <Text variant="bodySmall" color={Colors.textTertiary}>
                      No chores due today.
                    </Text>
                  </View>
                )}
              </View>
            );
          });
        })()}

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
                {/* ONE points line, and it is the CREDITED figure.
                    `xpAwarded` mirrors the instance's `xp_awarded` column,
                    which — despite the name — carries the POINTS actually
                    credited: `_credit_completion` (backend/apps/chores/views.py)
                    sets `xp_awarded = points` from the same
                    `_effective_reward_points` value it adds to
                    `points_balance`. The chore's nominal `rewardPoints` is NOT
                    that figure — the catch-up guard credits one instance of a
                    cleared backlog, not all of them — so showing the nominal
                    sum would report points the kid never received.
                    A second "nominal" line used to sit here. It read
                    identically in the common case and only diverged after a
                    caught-up backlog, so it taught nobody anything while
                    doubling the chance of quoting the wrong number. */}
                <Text variant="body" color={Colors.secondary}>
                  Points earned: {yesterdayRecap.xpEarned} pts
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

  // Daily summary
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // Narrow phones / large text: the points chip wraps below the stats line
    // instead of being pushed off the right edge.
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },

  // Quick-action grid
  quickRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-around',
    // Keeps shrunk captions from touching ("RequestCalendarRewards").
    columnGap: Spacing.xs,
  },

  // Section header
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // Large text: "My chores" wraps below the heading instead of overflowing.
    flexWrap: 'wrap',
    columnGap: Spacing.sm,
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

  // Loading placeholder for initial chore-list load
  loadingPlaceholder: {
    paddingVertical: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyDayText: {
    textAlign: 'center',
    paddingVertical: Spacing.lg,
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
