import { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, StatusBar, Pressable } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Typography, Spacing, BorderRadius } from '../../../src/constants';
import { useProfileStore, useGamificationStore } from '../../../src/stores';
import { StreakCard } from '../../../src/components/gamification/StreakCard';
import { EmptyState } from '../../../src/components/ui';

export default function StreakTracking() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const { getStreaksForProfile } = useGamificationStore();
  const [showRules, setShowRules] = useState(false);

  const streaks = getStreaksForProfile(activeProfile?.id ?? '');
  const activeStreaks = streaks
    .filter(s => s.currentStreak > 0)
    .sort((a, b) => b.currentStreak - a.currentStreak);
  const inactiveStreaks = streaks.filter(s => s.currentStreak === 0);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable onPress={() => router.navigate('/(app)/profile' as Href)} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>🔥 Streak Tracking</Text>
        <View style={{ width: 44 }} />
      </View>

      {streaks.length === 0 ? (
        <EmptyState
          icon="flame-outline"
          title="No streaks yet"
          message="Complete chores to start building streaks!"
        />
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {activeStreaks.length > 0 && (
            <>
              <Text style={styles.sectionTitle}>Active Streaks</Text>
              {activeStreaks.map(s => (
                <StreakCard key={s.choreId} streak={s} />
              ))}
            </>
          )}

          {inactiveStreaks.length > 0 && (
            <>
              <Text style={styles.sectionTitle}>No Active Streak</Text>
              {inactiveStreaks.map(s => (
                <View key={s.choreId} style={styles.inactiveCard}>
                  <Text style={styles.inactiveName}>{s.choreName}</Text>
                  <Text style={styles.inactiveHint}>Complete this chore to start a streak!</Text>
                </View>
              ))}
            </>
          )}

          <Pressable
            style={styles.rulesToggle}
            onPress={() => setShowRules(!showRules)}
          >
            <Ionicons
              name={showRules ? 'chevron-up' : 'chevron-down'}
              size={20}
              color={Colors.textSecondary}
            />
            <Text style={styles.rulesToggleText}>How streaks work</Text>
          </Pressable>

          {showRules && (
            <View style={styles.rulesBox}>
              <Text style={styles.ruleText}>
                Complete your assigned chore on time = +1 day
              </Text>
              <Text style={styles.ruleText}>
                Miss a chore or get rejected = streak resets to 0
              </Text>
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
  },
  headerTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  sectionTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    marginBottom: Spacing.xs,
    marginTop: Spacing.xs,
  },
  inactiveCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    opacity: 0.7,
  },
  inactiveName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  inactiveHint: {
    ...Typography.caption,
    color: Colors.textTertiary,
    marginTop: 2,
  },
  rulesToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: Spacing.sm,
    marginTop: Spacing.sm,
    minHeight: 44,
  },
  rulesToggleText: {
    ...Typography.body,
    color: Colors.textSecondary,
  },
  rulesBox: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
  },
  ruleText: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
});
