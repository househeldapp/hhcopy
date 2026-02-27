import React, { useEffect, useMemo } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../src/constants';
import { Card, ProgressRing } from '../../src/components/ui';
import { ChoreCard } from '../../src/components/home/ChoreCard';
import { ActivityItem } from '../../src/components/home/ActivityItem';
import { useProfileStore, useChoreStore } from '../../src/stores';
import { mockRecentActivity } from '../../src/mocks/recentActivity';

export default function Home() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const profiles = useProfileStore(s => s.profiles);
  const loadChoreData = useChoreStore(s => s.loadMockData);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const getTodayInstances = useChoreStore(s => s.getTodayInstances);

  // Ensure choreStore has data
  useEffect(() => {
    if (choreInstances.length === 0) loadChoreData();
  }, [choreInstances.length, loadChoreData]);

  const getProfileName = (profileId: string) => {
    const profile = profiles.find(p => p.id === profileId);
    return profile?.name || 'Unknown';
  };

  // Get today's chores for the active profile
  const todayChores = useMemo(() => {
    return getTodayInstances(activeProfile?.id);
  }, [getTodayInstances, activeProfile?.id, choreInstances]);

  // Map ChoreInstance to ChoreInstancePreview shape for ChoreCard
  const todayChorePreviews = useMemo(
    () =>
      todayChores.map(ci => ({
        id: ci.id,
        name: ci.choreName,
        effortLevel: ci.effortLevel,
        room: ci.room,
        status: ci.status,
        assignedTo: ci.assignedTo,
        dueTime: ci.dueTime,
        rewardPoints: ci.rewardPoints,
      })),
    [todayChores]
  );

  // Calculate overview stats
  const totalCount = todayChorePreviews.length;
  const completedCount = todayChorePreviews.filter(c => c.status === 'approved').length;
  const progress = totalCount > 0 ? completedCount / totalCount : 0;

  // Points balance from active profile
  const pointsBalance = activeProfile?.pointsBalance ?? 0;

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Points display */}
        <View style={styles.pointsRow}>
          <Ionicons name="cash" size={20} color={Colors.secondary} />
          <Text style={styles.pointsText}>{pointsBalance} pts</Text>
        </View>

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
              <Text style={styles.overviewTitle}>Today&apos;s Tasks</Text>
              <Text style={styles.overviewSubtitle}>
                {completedCount} of {totalCount} complete
              </Text>
              <Text style={styles.overviewCaption}>{totalCount} chores to do today</Text>
            </View>
          </View>
        </Card>

        {/* Chore Cards Section */}
        <Text style={styles.sectionTitle}>Today&apos;s Chores</Text>
        <View style={styles.choresList}>
          {todayChorePreviews.map(chore => (
            <ChoreCard
              key={chore.id}
              chore={chore}
              profileName={getProfileName(chore.assignedTo)}
              onPress={() =>
                router.push({
                  pathname: '/(app)/chores/[id]',
                  params: { id: chore.id },
                } as Href)
              }
            />
          ))}
        </View>

        {/* Quick Actions Row */}
        <Text style={styles.quickActionsHeading}>Quick Actions</Text>
        <View style={styles.quickActionsRow}>
          <Card style={styles.quickActionCard} onPress={() => router.push('/(admin)' as Href)}>
            <View style={styles.quickActionContent}>
              <Ionicons name="settings" size={28} color={Colors.primary} />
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
          <Card
            style={styles.quickActionCard}
            onPress={() => router.push('/(app)/chores/request' as Href)}
          >
            <View style={styles.quickActionContent}>
              <Ionicons name="document-text" size={28} color={Colors.primary} />
              <Text style={styles.quickActionLabel}>Request</Text>
            </View>
          </Card>
        </View>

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
  overviewTitle: {
    ...Typography.h3,
    color: Colors.white,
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
  choresList: {
    gap: Spacing.xs,
  },

  // Quick Actions
  quickActionsHeading: {
    ...Typography.h4,
    color: Colors.textSecondary,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  quickActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  quickActionCard: {
    width: '30%',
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
