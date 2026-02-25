import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, Href } from 'expo-router';
import { Colors, Typography, Spacing, BorderRadius } from '../../../src/constants';
import { Card } from '../../../src/components/ui';
import { useAuthStore, useProfileStore } from '../../../src/stores';

const AVATAR_COLORS = [
  '#EF4444', '#F97316', '#F59E0B', '#84CC16',
  '#22C55E', '#06B6D4', '#3B82F6', '#6366F1',
  '#8B5CF6', '#EC4899', '#F43F5E', '#14B8A6',
  '#0EA5E9', '#A855F7', '#D946EF', '#FB923C',
];

export default function ProfileScreen() {
  const router = useRouter();
  const activeProfile = useProfileStore((s) => s.activeProfile);
  const clearActiveProfile = useProfileStore((s) => s.clearActiveProfile);
  const logout = useAuthStore((s) => s.logout);

  const handleSwitchProfile = () => {
    clearActiveProfile();
    router.replace('/profile-select' as Href);
  };

  const handleLogout = () => {
    logout();
    router.replace('/(auth)/login' as Href);
  };

  return (
    <View style={styles.container}>
      {/* Profile info */}
      <View style={styles.profileSection}>
        <View style={[styles.avatarCircle, {
          backgroundColor: AVATAR_COLORS[activeProfile?.avatarIndex ?? 0] ?? Colors.primary,
        }]}>
          <Text style={styles.avatarInitial}>
            {(activeProfile?.name ?? 'U').charAt(0).toUpperCase()}
          </Text>
        </View>
        <Text style={styles.name}>{activeProfile?.name ?? 'User'}</Text>
        <Text style={styles.role}>
          {activeProfile?.role === 'admin' ? 'Parent' : 'Child'}
        </Text>
      </View>

      {/* Stats row */}
      <View style={styles.statsRow}>
        <Card style={styles.statCard}>
          <Text style={styles.statValue}>{activeProfile?.totalXp ?? 0}</Text>
          <Text style={styles.statLabel}>Total XP</Text>
        </Card>
        <Card style={styles.statCard}>
          <Text style={styles.statValue}>Lv. {activeProfile?.currentLevel ?? 1}</Text>
          <Text style={styles.statLabel}>Level</Text>
        </Card>
        <Card style={styles.statCard}>
          <Text style={styles.statValue}>{activeProfile?.pointsBalance ?? 0}</Text>
          <Text style={styles.statLabel}>Points</Text>
        </Card>
      </View>

      {/* Placeholder note */}
      <Text style={styles.placeholderNote}>
        Full profile editing coming in Sprint M3
      </Text>

      {/* Actions */}
      <View style={styles.actions}>
        <Pressable style={styles.actionRow} onPress={handleSwitchProfile}>
          <Ionicons name="swap-horizontal" size={22} color={Colors.primary} />
          <Text style={styles.actionText}>Switch Profile</Text>
          <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
        </Pressable>

        <Pressable style={styles.actionRow} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={22} color={Colors.error} />
          <Text style={[styles.actionText, { color: Colors.error }]}>Log Out</Text>
          <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.lg,
  },
  profileSection: {
    alignItems: 'center',
    marginBottom: Spacing.lg,
  },
  avatarCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontSize: 32,
    fontFamily: Typography.fontFamily.bold,
    color: Colors.white,
  },
  name: {
    ...Typography.h2,
    color: Colors.textPrimary,
    marginTop: Spacing.sm,
  },
  role: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  statsRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    marginBottom: Spacing.lg,
  },
  statCard: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.sm,
  },
  statValue: {
    ...Typography.h3,
    color: Colors.primary,
  },
  statLabel: {
    ...Typography.caption,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  placeholderNote: {
    ...Typography.bodySmall,
    color: Colors.textTertiary,
    textAlign: 'center',
    marginBottom: Spacing.lg,
  },
  actions: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    overflow: 'hidden',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  actionText: {
    ...Typography.body,
    color: Colors.textPrimary,
    flex: 1,
  },
});
