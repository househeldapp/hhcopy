import { useEffect, useState, useCallback, useRef } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Linking } from 'react-native';
import { useFocusEffect, useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  Colors,
  Spacing,
  BorderRadius,
  Shadows,
  PRIVACY_URL,
  TERMS_URL,
} from '../../../src/constants';
import { useProfileStore, useGamificationStore, useToastStore } from '../../../src/stores';
import * as auth from '../../../src/services/auth';
import { PinLockoutError, formatLockoutMessage } from '../../../src/utils/pinLockout';
import { extractApiErrorMessage } from '../../../src/utils/apiErrorAlert';
import {
  Avatar,
  Button,
  Chip,
  EmojiIcon,
  MasterPinGate,
  Modal,
  PinInput,
  Text,
} from '../../../src/components/ui';
import { LevelProgress } from '../../../src/components/gamification/LevelProgress';
import { PeriodProgressCard } from '../../../src/components/gamification/PeriodProgressCard';
import { refreshProfilesFromServer } from '../../../src/stores/profileRefresh';
import { StatsCard } from '../../../src/components/gamification/StatsCard';
import { PointsBalanceBar } from '../../../src/components/rewards/PointsBalanceBar';
import { TutorialPopup } from '../../../src/components/tutorial/TutorialPopup';
import { getLevelInfo } from '../../../src/utils/levels';

interface NavItem {
  emoji: string;
  label: string;
  route: string;
  tint: string;
}

const NAV_ITEMS: NavItem[] = [
  {
    emoji: '🏅',
    label: 'Badge Collection',
    route: '/(app)/profile/badges',
    tint: Colors.warningLight,
  },
  {
    emoji: '🔥',
    label: 'Streak Tracking',
    route: '/(app)/profile/streaks',
    tint: Colors.errorLight,
  },
  {
    emoji: '🏆',
    label: 'Leaderboard',
    route: '/(app)/profile/leaderboard',
    tint: Colors.navBarActiveBg,
  },
  {
    emoji: '🔔',
    label: 'Notification Settings',
    route: '/(app)/notification-settings',
    tint: Colors.infoLight,
  },
  {
    emoji: '📖',
    label: 'Tutorial Settings',
    route: '/(app)/profile/tutorials',
    tint: Colors.successLight,
  },
];

// D-4: the server refuses a parent PIN equal to the master PIN with a 400 that
// says so. Only a request that never got a response is a connection problem.
function changePinErrorMessage(err: unknown): string {
  const status = (err as { response?: { status?: number } } | null)?.response?.status;
  if (status === 400) {
    return extractApiErrorMessage(err, "That PIN can't be used. Choose a different one.");
  }
  return typeof status === 'number'
    ? 'Could not save the new PIN. Please try again.'
    : 'Could not save the new PIN. Check your connection and try again.';
}

export default function ProfileTab() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  // Perf #6: the second, no-selector useProfileStore() subscribed this tab
  // to every profile-store write on top of the activeProfile selector
  // above. It only ever supplied actions (validate/set PIN, clear active)
  // — stable store functions, now pulled via getState() in the handlers.
  const { getBadgesForProfile, getStreaksForProfile, load } = useGamificationStore();

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sweep S-07: "This week" (and the points balance) come from the profile
  // row, which completing a chore deliberately doesn't refetch (Phase 3
  // hotfix 11: that refetch raced the completion and un-ticked the chore). So
  // the card sat at 0% until an unrelated save. Refetch when this tab is
  // opened instead — long after any completion has settled.
  useFocusEffect(
    useCallback(() => {
      void refreshProfilesFromServer();
    }, [])
  );

  const [pinModalVisible, setPinModalVisible] = useState(false);
  const [pinStep, setPinStep] = useState<'current' | 'new' | 'confirm'>('current');
  const [newPinVal, setNewPinVal] = useState('');
  const [pinError, setPinError] = useState<string | undefined>(undefined);
  const [pinAttempt, setPinAttempt] = useState(0);
  // ★ Apple 1.3 GAP-2: the legal links leave the app, and this tab is fully
  // kid-reachable. Hold the destination until a parent passes the gate.
  const [legalGateUrl, setLegalGateUrl] = useState<string | null>(null);

  const hasPin = activeProfile?.hasPinSet ?? false;

  const handleLegalGateSuccess = useCallback(() => {
    const url = legalGateUrl;
    setLegalGateUrl(null);
    if (url) void Linking.openURL(url);
  }, [legalGateUrl]);

  const handleOpenChangePin = useCallback(() => {
    setPinStep(hasPin ? 'current' : 'new');
    setPinError(undefined);
    setNewPinVal('');
    setPinModalVisible(true);
  }, [hasPin]);

  const handlePinStepComplete = useCallback(
    async (pin: string) => {
      if (!activeProfile) return;
      if (pinStep === 'current') {
        // Fix B (PIN_POST_RESET_RECON): server-first. The old local check
        // compared against session ghosts — profile.pin / masterPin are
        // never returned by the backend, so on a cold session it rejected
        // every correct PIN. Catch discipline mirrors profile/edit.tsx
        // exactly (S-1): lockout → formatted message, no local fallback;
        // network error → the intentional offline local fallback.
        let ok = false;
        try {
          ok = await auth.verifyProfilePin(activeProfile.id, pin);
        } catch (e) {
          if (e instanceof PinLockoutError) {
            setPinAttempt(prev => prev + 1);
            setPinError(formatLockoutMessage(e.retryAfterSeconds));
            return;
          }
          // Offline / dev fallback only — local validators have no
          // master_pin / pin in production (backend never returns them).
          const { validateProfilePin, validateMasterPin } = useProfileStore.getState();
          ok = validateProfilePin(activeProfile.id, pin) || validateMasterPin(pin);
        }
        if (ok) {
          setPinStep('new');
          setPinError(undefined);
        } else {
          setPinAttempt(prev => prev + 1);
          setPinError('Incorrect PIN');
        }
      } else if (pinStep === 'new') {
        setNewPinVal(pin);
        setPinStep('confirm');
        setPinError(undefined);
      } else if (pinStep === 'confirm') {
        if (pin === newPinVal) {
          // Fix A (PIN_POST_RESET_RECON): the write must LAND before we
          // report success — the old fire-and-forget left a window where
          // the server still validated the old PIN, and a failed PATCH
          // rolled back silently after "PIN updated" had already shown.
          try {
            await useProfileStore.getState().setProfilePin(activeProfile.id, pin);
          } catch (err) {
            setPinAttempt(prev => prev + 1);
            setPinError(changePinErrorMessage(err));
            setPinStep('new');
            setNewPinVal('');
            return;
          }
          setPinModalVisible(false);
          // Non-blocking confirmation via the global toast bridge.
          // Was previously a modal alert that required dismissal.
          useToastStore.getState().show('PIN updated', 'success');
        } else {
          setPinAttempt(prev => prev + 1);
          setPinError('PINs do not match');
          setPinStep('new');
          setNewPinVal('');
        }
      }
    },
    [activeProfile, pinStep, newPinVal]
  );

  const totalXp = activeProfile?.totalXp ?? 0;
  // Level comes from the SERVER (`current_level`) — the same field the
  // leaderboard, the profile switcher and the level-up push all render. This
  // screen used to recompute it from a client-only triangular curve, which
  // is why one profile could read level 4 here and level 13 there.
  const levelInfo = getLevelInfo(totalXp, activeProfile?.currentLevel);
  const badges = getBadgesForProfile(activeProfile?.id ?? '');
  const streaks = getStreaksForProfile(activeProfile?.id ?? '');
  const activeStreaks = streaks.filter(s => s.currentStreak > 0);
  const totalCompletions = streaks.reduce((sum, s) => sum + s.totalCompletions, 0);

  const roleLabel = activeProfile?.role === 'admin' ? 'Parent' : 'Child';
  const levelSubtitle = `${roleLabel} · Level ${levelInfo.level}`;

  // SWITCH-PROFILE FLASH GUARD (ANDROID_DEVICE_GATE #7). "Switch Profile"
  // calls clearActiveProfile() and then router.replace(). The clear is a
  // synchronous Zustand set, and this screen subscribes to activeProfile via a
  // selector, so it re-renders with null while it is still the mounted, VISIBLE
  // screen — the navigation only lands a frame or more later. The hero then
  // fell back to name '?', which Avatar hashed through getColorFromName('?')
  // to hue 63, painting a yellow-green circle with a "?" in it.
  //
  // Holding the last non-null profile means the hero keeps showing the user
  // their own avatar until the screen actually goes away — nothing changes on
  // screen, which is the point. Rendering null instead would swap one visual
  // artefact (wrong avatar) for another (hero vanishing).
  //
  // NOT platform-gated: the path has no Platform branches, so iOS renders the
  // identical frame and merely spends fewer frames in it.
  //
  // Ref, not state: this must take effect in the SAME render as the clear. A
  // state update would schedule another render and the bad frame would still
  // paint. The write is idempotent, so a double-invoked render is safe.
  const lastProfileRef = useRef(activeProfile);
  if (activeProfile) {
    lastProfileRef.current = activeProfile;
  }
  const heroProfile = activeProfile ?? lastProfileRef.current;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Switch Profile — soft sign-out: clear active profile, keep household
            session. Bryson UR #4: moved from the bottom nav list to the top of
            the screen with danger-red text so it stands out. */}
        <View style={styles.switchTopWrap}>
          <Pressable
            style={({ pressed }) => [styles.navCard, pressed && styles.navCardPressed]}
            onPress={() => {
              useProfileStore.getState().clearActiveProfile();
              router.replace('/profile-select' as Href);
            }}
            accessibilityRole="button"
            accessibilityLabel="Switch profile"
          >
            <View style={styles.switchIconWrap}>
              <Ionicons name="swap-horizontal-outline" size={20} color={Colors.error} />
            </View>
            <Text variant="body" weight="semiBold" color={Colors.error} style={styles.navLabel}>
              Switch Profile
            </Text>
            <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
          </Pressable>
        </View>

        {/* Rich hero */}
        <View style={styles.hero}>
          <Avatar
            name={heroProfile?.name ?? '?'}
            imageUrl={heroProfile?.avatarUrl}
            size="xl"
            backgroundColor={heroProfile?.avatarColor ?? undefined}
          />
          <View style={styles.heroText}>
            <Text variant="h2">{heroProfile?.name ?? 'Profile'}</Text>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              {levelSubtitle}
            </Text>
          </View>
          {activeProfile && (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/(app)/profile/edit',
                  params: { id: activeProfile.id },
                } as unknown as Href)
              }
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Edit profile"
              style={styles.editButton}
            >
              <Ionicons name="pencil" size={20} color={Colors.primary} />
            </Pressable>
          )}
        </View>

        {/* Stats surface: level progress + points balance + stats grid */}
        <View style={styles.statsCard}>
          {/* Bryson UR #5: inset the level progress bar from the card edges so
              it isn't full parent width — same Spacing.md inset the divider
              and stats grid already use. */}
          <View style={styles.levelProgressWrap}>
            <LevelProgress
              level={levelInfo.level}
              currentXpInLevel={levelInfo.currentXpInLevel}
              xpForNextLevel={levelInfo.xpForNextLevel}
              progress={levelInfo.progress}
              totalXp={totalXp}
            />
            {/* XP engine: a SEPARATE indicator, deliberately not a new prop on
                LevelProgress. That bar and its "N / M XP to Level L" label are
                both derived from XP-within-level; feeding it the period ratio
                instead would show a half-full bar labelled "90 / 100 XP".
                XP settles weekly, so this is what moves day to day. */}
            {activeProfile?.periodProgress ? (
              <PeriodProgressCard progress={activeProfile.periodProgress} />
            ) : null}
          </View>
          <View style={styles.divider} />
          <PointsBalanceBar points={activeProfile?.pointsBalance ?? 0} />
          <Pressable
            style={styles.shopLink}
            onPress={() => router.push('/(app)/rewards' as Href)}
            accessibilityRole="button"
          >
            <Text variant="bodySmall" weight="semiBold" color={Colors.primary}>
              Go to Reward Shop
            </Text>
            <Ionicons name="arrow-forward" size={14} color={Colors.primary} />
          </Pressable>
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
        </View>

        {/* Navigation section links */}
        <View style={styles.navSection}>
          {NAV_ITEMS.map(item => (
            <Pressable
              key={item.route}
              style={({ pressed }) => [styles.navCard, pressed && styles.navCardPressed]}
              onPress={() => router.push(item.route as Href)}
              accessibilityRole="button"
              accessibilityLabel={item.label}
            >
              <EmojiIcon
                emoji={item.emoji}
                size="sm"
                containerBg={item.tint}
                containerRadius="md"
              />
              <Text variant="body" weight="semiBold" style={styles.navLabel}>
                {item.label}
              </Text>
              <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
            </Pressable>
          ))}

          {/* Change PIN / Set a PIN */}
          <Pressable
            style={({ pressed }) => [styles.navCard, pressed && styles.navCardPressed]}
            onPress={handleOpenChangePin}
            accessibilityRole="button"
            accessibilityLabel={hasPin ? 'Change PIN' : 'Set a PIN'}
          >
            <EmojiIcon
              emoji="🔒"
              size="sm"
              containerBg={Colors.surfaceSecondary}
              containerRadius="md"
            />
            <Text variant="body" weight="semiBold" style={styles.navLabel}>
              {hasPin ? 'Change PIN' : 'Set a PIN'}
            </Text>
            {hasPin ? (
              <Chip variant="success" size="sm" label="Set" />
            ) : (
              <Chip variant="subtle" size="sm" label="Not set" />
            )}
            <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
          </Pressable>

          {/* Legal — Privacy Policy + Terms of Service (QA-9 #19). These open
              the public policy pages in an external browser, i.e. they are
              link-outs under Apple Guideline 1.3, and this tab is reachable in
              kid mode. Both now stage the URL behind the parental gate below
              instead of calling Linking.openURL directly. */}
          <Pressable
            style={({ pressed }) => [styles.navCard, pressed && styles.navCardPressed]}
            onPress={() => setLegalGateUrl(PRIVACY_URL)}
            accessibilityRole="link"
            accessibilityLabel="Privacy Policy"
          >
            <EmojiIcon
              emoji="🔏"
              size="sm"
              containerBg={Colors.surfaceSecondary}
              containerRadius="md"
            />
            <Text variant="body" weight="semiBold" style={styles.navLabel}>
              Privacy Policy
            </Text>
            <Ionicons name="open-outline" size={18} color={Colors.textTertiary} />
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.navCard, pressed && styles.navCardPressed]}
            onPress={() => setLegalGateUrl(TERMS_URL)}
            accessibilityRole="link"
            accessibilityLabel="Terms of Service"
          >
            <EmojiIcon
              emoji="📄"
              size="sm"
              containerBg={Colors.surfaceSecondary}
              containerRadius="md"
            />
            <Text variant="body" weight="semiBold" style={styles.navLabel}>
              Terms of Service
            </Text>
            <Ionicons name="open-outline" size={18} color={Colors.textTertiary} />
          </Pressable>
        </View>
      </ScrollView>

      {/* ★ Apple 1.3 GAP-2: designated parental gate in front of the two
          link-outs above. */}
      <MasterPinGate
        visible={legalGateUrl !== null}
        onSuccess={handleLegalGateSuccess}
        onCancel={() => setLegalGateUrl(null)}
        title="Parents only"
        description="This opens a web page outside the app. Enter the household master PIN to continue."
      />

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
            key={`pin-${pinStep}-${pinAttempt}`}
            onComplete={handlePinStepComplete}
            error={pinError}
          />
          <View style={styles.pinCancelWrap}>
            <Button
              title="Cancel"
              variant="ghost"
              fullWidth
              onPress={() => setPinModalVisible(false)}
            />
          </View>
        </View>
      </Modal>

      <TutorialPopup tutorialId="profile_stats" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
  },

  // Hero
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  heroText: {
    flexShrink: 1,
  },
  editButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 'auto',
  },

  // Bryson UR #4: top-of-screen placement for Switch Profile.
  switchTopWrap: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
  },
  levelProgressWrap: {
    paddingHorizontal: Spacing.md,
  },

  // Stats card wrapping level + balance + grid
  statsCard: {
    marginHorizontal: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.md,
    gap: Spacing.sm,
    ...Shadows.sm,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginHorizontal: Spacing.md,
  },
  shopLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: Spacing.xs,
    minHeight: 44,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
  },

  // Nav section
  navSection: {
    paddingHorizontal: Spacing.md,
    gap: Spacing.xs,
  },
  navCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    minHeight: 52,
    ...Shadows.sm,
  },
  navCardPressed: {
    opacity: 0.85,
  },
  navLabel: {
    flex: 1,
  },
  switchIconWrap: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // PIN modal
  pinModalContent: {
    alignItems: 'center',
    paddingTop: Spacing.sm,
    gap: Spacing.md,
  },
  pinCancelWrap: {
    width: '100%',
  },
});
