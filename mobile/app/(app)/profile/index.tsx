import { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, StatusBar, Pressable, Alert } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useProfileStore, useGamificationStore } from '../../../src/stores';
import { Avatar, Badge, PinInput, Modal } from '../../../src/components/ui';
import { LevelProgress } from '../../../src/components/gamification/LevelProgress';
import { StatsCard } from '../../../src/components/gamification/StatsCard';
import { PointsBalanceBar } from '../../../src/components/rewards/PointsBalanceBar';
import { TutorialPopup } from '../../../src/components/tutorial/TutorialPopup';

type IoniconsName = React.ComponentProps<typeof Ionicons>['name'];

interface NavItem {
  emoji: string;
  label: string;
  route: string;
  icon: IoniconsName;
}

const NAV_ITEMS: NavItem[] = [
  { emoji: '🏅', label: 'Badge Collection', route: '/(app)/profile/badges', icon: 'ribbon' },
  { emoji: '🔥', label: 'Streak Tracking', route: '/(app)/profile/streaks', icon: 'flame' },
  { emoji: '🏆', label: 'Leaderboard', route: '/(app)/profile/leaderboard', icon: 'podium' },
  { emoji: '📖', label: 'Tutorial Settings', route: '/(app)/profile/tutorials', icon: 'book' },
];

export default function ProfileTab() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const { getLevelInfo, getBadgesForProfile, getStreaksForProfile, loadMockData } =
    useGamificationStore();

  useEffect(() => {
    loadMockData();
  }, []);

  const profileStore = useProfileStore();
  const [pinModalVisible, setPinModalVisible] = useState(false);
  const [pinStep, setPinStep] = useState<'current' | 'new' | 'confirm'>('current');
  const [newPinVal, setNewPinVal] = useState('');
  const [pinError, setPinError] = useState<string | undefined>(undefined);
  const pinAttempt = useState(0);

  const hasPin = activeProfile?.hasPinSet ?? false;

  const handleOpenChangePin = useCallback(() => {
    setPinStep(hasPin ? 'current' : 'new');
    setPinError(undefined);
    setNewPinVal('');
    setPinModalVisible(true);
  }, [hasPin]);

  const handlePinStepComplete = useCallback(
    (pin: string) => {
      if (!activeProfile) return;
      if (pinStep === 'current') {
        if (profileStore.validateProfilePin(activeProfile.id, pin)) {
          setPinStep('new');
          setPinError(undefined);
        } else {
          pinAttempt[1](prev => prev + 1);
          setPinError('Incorrect PIN');
        }
      } else if (pinStep === 'new') {
        setNewPinVal(pin);
        setPinStep('confirm');
        setPinError(undefined);
      } else if (pinStep === 'confirm') {
        if (pin === newPinVal) {
          profileStore.setProfilePin(activeProfile.id, pin);
          setPinModalVisible(false);
          Alert.alert('PIN Updated', 'Your PIN has been changed successfully.');
        } else {
          pinAttempt[1](prev => prev + 1);
          setPinError('PINs do not match');
          setPinStep('new');
          setNewPinVal('');
        }
      }
    },
    [activeProfile, pinStep, newPinVal, profileStore, pinAttempt]
  );

  const totalXp = activeProfile?.totalXp ?? 0;
  const levelInfo = getLevelInfo(totalXp);
  const badges = getBadgesForProfile(activeProfile?.id ?? '');
  const streaks = getStreaksForProfile(activeProfile?.id ?? '');
  const activeStreaks = streaks.filter(s => s.currentStreak > 0);
  const totalCompletions = streaks.reduce((sum, s) => sum + s.totalCompletions, 0);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      <ScrollView style={styles.scrollContainer} contentContainerStyle={styles.scrollContent}>
        {/* Profile header */}
        <View style={styles.profileHeader}>
          <Avatar
            name={activeProfile?.name ?? '?'}
            imageUrl={activeProfile?.avatarUrl}
            size="lg"
            backgroundColor={activeProfile?.avatarColor ?? undefined}
          />
          <Text style={styles.name}>{activeProfile?.name}</Text>
          <View style={styles.badgeWrapper}>
            <Badge label={activeProfile?.role === 'admin' ? 'Parent' : 'Child'} />
          </View>
        </View>

        {/* Level & XP */}
        <View style={styles.section}>
          <LevelProgress
            level={levelInfo.level}
            currentXpInLevel={levelInfo.currentXpInLevel}
            xpForNextLevel={levelInfo.xpForNextLevel}
            progress={levelInfo.progress}
            totalXp={totalXp}
          />
        </View>

        {/* Points balance */}
        <PointsBalanceBar points={activeProfile?.pointsBalance ?? 0} />
        <Pressable style={styles.shopLink} onPress={() => router.push('/(app)/rewards' as Href)}>
          <Text style={styles.shopLinkText}>Go to Reward Shop</Text>
          <Ionicons name="arrow-forward" size={14} color={Colors.primary} />
        </Pressable>

        {/* Stats grid */}
        <View style={styles.statsGrid}>
          <StatsCard
            icon="checkmark-done"
            label="Chores Completed"
            value={totalCompletions}
            onPress={() => router.push('/(app)/profile/leaderboard' as Href)}
          />
          <StatsCard
            icon="flame"
            label="Current Streaks"
            value={activeStreaks.length}
            color={Colors.secondary}
            onPress={() => router.push('/(app)/profile/streaks' as Href)}
          />
          <StatsCard
            icon="ribbon"
            label="Badges Earned"
            value={badges.length}
            color={Colors.badgeRare}
            onPress={() => router.push('/(app)/profile/badges' as Href)}
          />
          <StatsCard
            icon="cash"
            label="Points Earned"
            value={activeProfile?.pointsBalance ?? 0}
            subtitle={`$${((activeProfile?.pointsBalance ?? 0) / 10).toFixed(2)}`}
            color={Colors.secondary}
            onPress={() => router.push('/(app)/rewards' as Href)}
          />
        </View>

        {/* Navigation cards */}
        <View style={styles.navSection}>
          {NAV_ITEMS.map(item => (
            <Pressable
              key={item.route}
              style={styles.navCard}
              onPress={() => router.push(item.route as Href)}
            >
              <View style={styles.navLeft}>
                <Text style={styles.navEmoji}>{item.emoji}</Text>
                <Text style={styles.navLabel}>{item.label}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
            </Pressable>
          ))}

          {/* Change PIN */}
          <Pressable style={styles.navCard} onPress={handleOpenChangePin}>
            <View style={styles.navLeft}>
              <Text style={styles.navEmoji}>🔒</Text>
              <Text style={styles.navLabel}>{hasPin ? 'Change PIN' : 'Set a PIN'}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
          </Pressable>
        </View>
      </ScrollView>

      {/* Change PIN Modal */}
      <Modal
        visible={pinModalVisible}
        onClose={() => setPinModalVisible(false)}
        title={
          pinStep === 'current'
            ? 'Enter Current PIN'
            : pinStep === 'new'
              ? 'Enter New PIN'
              : 'Confirm New PIN'
        }
      >
        <View style={styles.pinModalContent}>
          <PinInput
            key={`pin-${pinStep}-${pinAttempt[0]}`}
            onComplete={handlePinStepComplete}
            error={pinError}
          />
          <Pressable onPress={() => setPinModalVisible(false)} style={styles.pinCancelButton}>
            <Text style={styles.pinCancelText}>Cancel</Text>
          </Pressable>
        </View>
      </Modal>
      <TutorialPopup tutorialId="profile_stats" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContainer: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: Spacing.xl,
  },
  badgeWrapper: {
    alignItems: 'center',
  },
  profileHeader: {
    alignItems: 'center',
    paddingTop: Spacing.md,
    marginBottom: Spacing.md,
  },
  name: {
    ...Typography.h2,
    color: Colors.textPrimary,
    marginTop: Spacing.xs,
    marginBottom: 4,
  },
  section: {
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
  },
  shopLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    minHeight: 44,
  },
  shopLinkText: {
    ...Typography.bodySmall,
    color: Colors.primary,
    fontFamily: Typography.fontFamily.semiBold,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  navSection: {
    paddingHorizontal: Spacing.md,
  },
  navCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    minHeight: 52,
    ...Shadows.sm,
  },
  navLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  navEmoji: {
    fontSize: 20,
  },
  navLabel: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  pinModalContent: {
    alignItems: 'center',
    paddingTop: Spacing.sm,
  },
  pinCancelButton: {
    marginTop: Spacing.md,
    minHeight: 44,
    justifyContent: 'center',
  },
  pinCancelText: {
    ...Typography.body,
    color: Colors.textTertiary,
  },
});
