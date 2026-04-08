import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, StatusBar } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, subDays } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius } from '../../src/constants';
import { Card, ProgressRing } from '../../src/components/ui';
import { Avatar } from '../../src/components/ui/Avatar';
import { ChoreCard } from '../../src/components/home/ChoreCard';
import { ActivityItem } from '../../src/components/home/ActivityItem';
import {
  useProfileStore,
  useChoreStore,
  useGamificationStore,
  useRewardStore,
  useAllowanceStore,
} from '../../src/stores';

import { mockRecentActivity } from '../../src/mocks/recentActivity';
import type { ChoreInstancePreview, Profile } from '../../src/types';

export default function Home() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const profiles = useProfileStore(s => s.profiles);
  const loadChoreData = useChoreStore(s => s.loadMockData);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const getTodayInstances = useChoreStore(s => s.getTodayInstances);

  const redemptions = useRewardStore(s => s.redemptions);
  const pendingPayments = useAllowanceStore(s => s.pendingPayments);
  const loadAllowanceData = useAllowanceStore(s => s.loadMockData);

  // Track collapsed sections by profileId
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [recapExpanded, setRecapExpanded] = useState(false);

  // Yesterday's Recap data
  const getInstancesForDate = useChoreStore(s => s.getInstancesForDate);
  const getStreaksForProfile = useGamificationStore(s => s.getStreaksForProfile);
  const familyStreak = useGamificationStore(s => s.familyStreak);
  const loadGamificationData = useGamificationStore(s => s.loadMockData);

  // Ensure choreStore has data
  useEffect(() => {
    if (choreInstances.length === 0) loadChoreData();
    loadGamificationData();
    loadAllowanceData();
  }, [choreInstances.length, loadChoreData, loadGamificationData, loadAllowanceData]);

  // Get ALL today's chores (no profileId filter)
  const todayChores = useMemo(() => {
    return getTodayInstances();
  }, [getTodayInstances, choreInstances]);

  // Group chores by assignedTo profileId
  const choresByProfile = useMemo(() => {
    const map: Record<string, ChoreInstancePreview[]> = {};
    for (const ci of todayChores) {
      if (!map[ci.assignedTo]) map[ci.assignedTo] = [];
      map[ci.assignedTo].push({
        id: ci.id,
        name: ci.choreName,
        icon: ci.icon,
        effortLevel: ci.effortLevel,
        room: ci.room,
        status: ci.status,
        assignedTo: ci.assignedTo,
        dueTime: ci.dueTime,
        rewardPoints: ci.rewardPoints,
        currentStreak: ci.currentStreak,
      });
    }
    return map;
  }, [todayChores]);

  // Yesterday's recap
  const yesterdayRecap = useMemo(() => {
    const yesterdayStr = format(subDays(new Date(), 1), 'yyyy-MM-dd');
    const isAdmin = activeProfile?.role === 'admin';
    const all = getInstancesForDate(yesterdayStr).filter(
      ci => isAdmin || ci.assignedTo === activeProfile?.id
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

    const streaks = getStreaksForProfile(activeProfile?.id ?? '');
    const activeStreakCount = streaks.filter(s => s.currentStreak > 0).length;

    return { all, completed, pointsEarned, xpEarned, activeStreakCount, message };
  }, [
    getInstancesForDate,
    getStreaksForProfile,
    activeProfile?.id,
    activeProfile?.role,
    choreInstances,
  ]);

  // Calculate overview stats for ALL users
  const totalCount = todayChores.length;
  const completedCount = todayChores.filter(c => c.status === 'approved').length;
  const progress = totalCount > 0 ? completedCount / totalCount : 0;

  // Points balance from active profile
  const pointsBalance = activeProfile?.pointsBalance ?? 0;

  // Admin: pending approval count (approvals + allowance pending)
  const isAdmin = activeProfile?.role === 'admin';
  const pendingApprovalCount = useMemo(() => {
    const choresPending = choreInstances.filter(ci => ci.status === 'awaiting_approval').length;
    const rewardsPending = redemptions.filter(r => r.status === 'pending').length;
    return choresPending + rewardsPending;
  }, [choreInstances, redemptions]);
  const totalPendingCount = pendingApprovalCount + pendingPayments.length;

  const toggleSection = (profileId: string) => {
    setCollapsedSections(prev => ({ ...prev, [profileId]: !prev[profileId] }));
  };

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Points display */}
        <View style={styles.pointsRow}>
          <Ionicons name="cash" size={20} color={Colors.secondary} />
          <Text style={styles.pointsText}>{pointsBalance} pts</Text>
          <Text style={styles.pointsDollar}>(${(pointsBalance / 10).toFixed(2)})</Text>
        </View>

        {/* Quick Actions Row — 2 buttons */}
        <View style={styles.quickActionsRow}>
          <Card style={styles.quickActionCard} onPress={() => router.push('/(admin)' as Href)}>
            <View style={styles.quickActionContent}>
              <View style={styles.iconBadgeWrap}>
                <Ionicons name="settings" size={28} color={Colors.primary} />
                {isAdmin && totalPendingCount > 0 && (
                  <View style={styles.quickActionBadge}>
                    <Text style={styles.quickActionBadgeText}>
                      {totalPendingCount > 9 ? '9+' : totalPendingCount}
                    </Text>
                  </View>
                )}
              </View>
              <Text style={styles.quickActionLabel}>Settings</Text>
            </View>
          </Card>
          <Card
            style={styles.quickActionCard}
            onPress={() => router.push('/(app)/calendar' as Href)}
          >
            <View style={styles.quickActionContent}>
              <Ionicons name="calendar" size={28} color={Colors.primary} />
              <Text style={styles.quickActionLabel}>Calendar</Text>
            </View>
          </Card>
        </View>

        {/* Full-width Approvals button — admin only */}
        {isAdmin && (
          <Pressable
            onPress={() => router.push('/(admin)/approvals' as Href)}
            style={styles.approvalsButton}
          >
            <View style={styles.approvalsContent}>
              <Ionicons name="shield-checkmark" size={24} color={Colors.white} />
              <Text style={styles.approvalsButtonText}>Approvals</Text>
            </View>
            {pendingApprovalCount > 0 && (
              <View style={styles.approvalsBadge}>
                <Text style={styles.approvalsBadgeText}>
                  {pendingApprovalCount > 9 ? '9+' : pendingApprovalCount}
                </Text>
              </View>
            )}
          </Pressable>
        )}

        {/* Today's Overview Card */}
        <Card style={styles.overviewCard}>
          <View style={styles.overviewRow}>
            <ProgressRing
              progress={progress}
              size={64}
              strokeWidth={6}
              color={Colors.white}
              trackColor="rgba(255,255,255,0.3)"
              numerator={completedCount}
              denominator={totalCount}
            />
            <View style={styles.overviewText}>
              <View style={styles.overviewTitleRow}>
                <Text style={styles.overviewTitle}>Today&apos;s Tasks</Text>
                {familyStreak.currentStreak > 0 && (
                  <Text style={styles.streakBadge}>
                    {'\uD83D\uDD25'} {familyStreak.currentStreak}
                  </Text>
                )}
              </View>
              <Text style={styles.overviewSubtitle}>
                {completedCount} of {totalCount} complete
              </Text>
              <Text style={styles.overviewCaption}>{totalCount} chores to do today</Text>
            </View>
          </View>
        </Card>

        {/* Chore Cards Section — Grouped by User */}
        <Text style={styles.sectionTitle}>Today&apos;s Chores</Text>

        {profiles.map((profile: Profile) => {
          const userChores = choresByProfile[profile.id] || [];
          const userCompleted = userChores.filter(c => c.status === 'approved').length;
          const isCollapsed = collapsedSections[profile.id] ?? false;

          return (
            <View key={profile.id} style={styles.userSection}>
              {/* Section header */}
              <Pressable onPress={() => toggleSection(profile.id)} style={styles.userHeader}>
                <Avatar
                  name={profile.name}
                  imageUrl={profile.avatarUrl}
                  size="sm"
                  backgroundColor={profile.avatarColor ?? undefined}
                />
                <View style={styles.userHeaderText}>
                  <Text style={styles.userName}>{profile.name}</Text>
                  <Text style={styles.userCount}>
                    {userCompleted}/{userChores.length} done
                  </Text>
                </View>
                <Ionicons
                  name={isCollapsed ? 'chevron-forward' : 'chevron-down'}
                  size={20}
                  color={Colors.textTertiary}
                />
              </Pressable>

              {/* Chore cards or empty state */}
              {!isCollapsed && (
                <View style={styles.userChoresList}>
                  {userChores.length === 0 ? (
                    <Text style={styles.noChoresText}>No chores due today</Text>
                  ) : (
                    userChores.map(chore => {
                      const isOwnChore = chore.assignedTo === activeProfile?.id;
                      const canTap = isAdmin || isOwnChore;
                      return (
                        <ChoreCard
                          key={chore.id}
                          chore={chore}
                          profileName={profile.name}
                          onPress={
                            canTap
                              ? () =>
                                  router.push({
                                    pathname: '/(app)/chores/[id]',
                                    params: { id: chore.id },
                                  } as Href)
                              : undefined
                          }
                        />
                      );
                    })
                  )}
                </View>
              )}
            </View>
          );
        })}

        {/* Yesterday's Recap */}
        {yesterdayRecap && (
          <View style={styles.recapCard}>
            <Pressable onPress={() => setRecapExpanded(!recapExpanded)} style={styles.recapHeader}>
              <Text style={styles.recapHeaderText}>Yesterday&apos;s Recap</Text>
              <Ionicons
                name={recapExpanded ? 'chevron-up' : 'chevron-down'}
                size={20}
                color={Colors.textSecondary}
              />
            </Pressable>

            {recapExpanded && (
              <>
                <View style={styles.recapDivider} />
                {familyStreak.streakBrokenBy && familyStreak.streakBrokenBy.length > 0 && (
                  <View style={styles.streakMessage}>
                    <Text style={styles.streakBrokenText}>
                      {'\uD83D\uDD25\u274C'}{' '}
                      {familyStreak.streakBrokenBy.length === 1
                        ? familyStreak.streakBrokenBy[0]
                        : familyStreak.streakBrokenBy.slice(0, -1).join(', ') +
                          ' and ' +
                          familyStreak.streakBrokenBy[familyStreak.streakBrokenBy.length - 1]}{' '}
                      broke the family streak
                    </Text>
                  </View>
                )}
                {!familyStreak.streakBrokenBy && familyStreak.currentStreak > 0 && (
                  <View style={styles.streakMessage}>
                    <Text style={styles.streakContinueText}>
                      {'\uD83D\uDD25'} Family streak continues! Day {familyStreak.currentStreak}
                    </Text>
                  </View>
                )}
                <Text style={styles.recapStat}>
                  Completed: {yesterdayRecap.completed.length}/{yesterdayRecap.all.length} chores
                </Text>
                <Text style={[styles.recapStat, { color: Colors.secondary }]}>
                  Points earned: {yesterdayRecap.pointsEarned} pts
                </Text>
                <Text style={[styles.recapStat, { color: Colors.accent }]}>
                  XP earned: {yesterdayRecap.xpEarned} XP
                </Text>
                {yesterdayRecap.activeStreakCount > 0 && (
                  <Text style={[styles.recapStat, { color: Colors.secondary }]}>
                    🔥 {yesterdayRecap.activeStreakCount} active streak
                    {yesterdayRecap.activeStreakCount !== 1 ? 's' : ''}
                  </Text>
                )}
                <Text style={styles.recapMotivation}>{yesterdayRecap.message}</Text>

                <View style={styles.recapDivider} />

                {yesterdayRecap.all.map(ci => {
                  const assignee = profiles.find(p => p.id === ci.assignedTo);
                  const xpText = ci.xpAwarded > 0 ? `+${ci.xpAwarded} XP` : null;
                  const ptsText = ci.rewardPoints > 0 ? `${ci.rewardPoints} pts` : null;
                  const rewardLabel = [xpText, ptsText].filter(Boolean).join(', ');
                  return (
                    <View key={ci.id} style={styles.recapChoreRow}>
                      <Ionicons
                        name={ci.status === 'approved' ? 'checkmark-circle' : 'close-circle'}
                        size={18}
                        color={ci.status === 'approved' ? Colors.success : Colors.error}
                      />
                      <View style={styles.recapChoreInfo}>
                        <Text style={styles.recapChoreName}>
                          {ci.choreName}
                          {assignee ? ` - ${assignee.name}` : ''}
                        </Text>
                        {ci.status === 'approved' && rewardLabel ? (
                          <Text style={styles.recapRewardText}>{rewardLabel}</Text>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </>
            )}
          </View>
        )}

        {/* Recent Activity Feed */}
        <Text style={styles.activityHeading}>Recent Activity</Text>
        <View style={styles.activityList}>
          {mockRecentActivity.map(activity => (
            <ActivityItem key={activity.id} activity={activity} />
          ))}
        </View>
      </ScrollView>
    </View>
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

  // Points display
  pointsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingVertical: Spacing.xs,
  },
  pointsText: {
    ...Typography.h4,
    color: Colors.secondary,
    marginLeft: 6,
  },
  pointsDollar: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginLeft: 4,
  },

  // Overview card
  overviewCard: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.lg,
  },
  overviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  overviewText: {
    flex: 1,
    marginLeft: Spacing.md,
  },
  overviewTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  overviewTitle: {
    ...Typography.h3,
    color: Colors.white,
  },
  streakBadge: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.bold,
    color: Colors.secondary,
  },
  overviewSubtitle: {
    ...Typography.bodyLarge,
    color: 'rgba(255,255,255,0.8)',
  },
  overviewCaption: {
    ...Typography.bodySmall,
    color: 'rgba(255,255,255,0.6)',
  },

  // Chore cards section
  sectionTitle: {
    ...Typography.h3,
    color: Colors.textPrimary,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },

  // User section grouping
  userSection: {
    marginBottom: Spacing.sm,
  },
  userHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  userHeaderText: {
    flex: 1,
    marginLeft: Spacing.sm,
  },
  userName: {
    ...Typography.bodyLarge,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  userCount: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  userChoresList: {
    gap: Spacing.xs,
    paddingLeft: Spacing.xs,
  },
  noChoresText: {
    ...Typography.body,
    color: Colors.textTertiary,
    fontStyle: 'italic',
    paddingVertical: Spacing.xs,
    paddingLeft: Spacing.sm,
  },

  // Yesterday's Recap
  recapCard: {
    marginTop: Spacing.lg,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
  },
  recapHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 28,
  },
  recapHeaderText: {
    ...Typography.h4,
    color: Colors.textPrimary,
  },
  recapStat: {
    ...Typography.body,
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  recapMotivation: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.primary,
    marginTop: Spacing.xs,
  },
  recapDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: Spacing.sm,
  },
  recapChoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  recapChoreInfo: {
    flex: 1,
  },
  recapChoreName: {
    ...Typography.body,
    color: Colors.textPrimary,
  },
  recapRewardText: {
    ...Typography.caption,
    color: Colors.primary,
  },
  streakMessage: {
    paddingVertical: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  streakBrokenText: {
    ...Typography.bodySmall,
    color: Colors.error,
    fontFamily: Typography.fontFamily.semiBold,
  },
  streakContinueText: {
    ...Typography.bodySmall,
    color: Colors.success,
    fontFamily: Typography.fontFamily.semiBold,
  },

  // Quick Actions
  quickActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  quickActionCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickActionContent: {
    alignItems: 'center',
  },
  quickActionLabel: {
    ...Typography.bodySmall,
    color: Colors.textPrimary,
    textAlign: 'center',
    marginTop: 6,
  },
  iconBadgeWrap: {
    position: 'relative',
  },
  quickActionBadge: {
    position: 'absolute',
    top: -4,
    right: -10,
    backgroundColor: Colors.accent,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  quickActionBadgeText: {
    color: Colors.white,
    fontSize: 10,
    fontFamily: Typography.fontFamily.bold,
  },

  // Full-width Approvals button
  approvalsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    minHeight: 48,
  },
  approvalsContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  approvalsButtonText: {
    ...Typography.button,
    color: Colors.white,
  },
  approvalsBadge: {
    backgroundColor: Colors.accent,
    borderRadius: 12,
    minWidth: 24,
    height: 24,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 6,
    marginLeft: Spacing.xs,
  },
  approvalsBadgeText: {
    color: Colors.white,
    fontSize: 12,
    fontFamily: Typography.fontFamily.bold,
  },

  // Activity feed
  activityHeading: {
    ...Typography.h3,
    color: Colors.textPrimary,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  activityList: {
    marginBottom: Spacing.lg,
  },
});
