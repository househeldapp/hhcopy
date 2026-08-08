import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  ActivityIndicator,
  View,
  Image,
  Pressable,
  StyleSheet,
  Animated,
  ScrollView,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Spacing, BorderRadius, ADMIN_MASTER_PIN_RECOVERY_HREF } from '../src/constants';
import { CachedImage } from '../src/components/ui';
import { showAlert } from '../src/utils/apiErrorAlert';
import {
  useAuthStore,
  useProfileStore,
  useChoreStore,
  useRewardStore,
  useAllowanceStore,
} from '../src/stores';
import { PushPermissionPrompt } from '../src/components/notifications/PushPermissionPrompt';
import {
  Avatar,
  Button,
  ConfirmDialog,
  MasterPinGate,
  PinInput,
  PortalSafeModal,
  Text,
} from '../src/components/ui';
import * as auth from '../src/services/auth';
import { getRefreshToken } from '../src/services/api';
import { shouldShowNotificationPrompt } from '../src/services/push';
import type { Profile } from '../src/types';
import { sortProfilesParentsFirst } from '../src/utils/sortProfiles';
import { PinLockoutError, formatLockoutMessage } from '../src/utils/pinLockout';
import { clearParentalGateProof, markParentalGatePassed } from '../src/utils/parentalGate';
import { usePressScale } from '../src/hooks/usePressScale';

const CARD_GAP = Spacing.sm;

// --- Profile Card with spring animation ---
function ProfileCard({
  profile,
  onPress,
  needsConsent = false,
}: {
  profile: Profile;
  onPress: () => void;
  needsConsent?: boolean;
}) {
  const {
    scale: scaleAnim,
    onPressIn: handlePressIn,
    onPressOut: handlePressOut,
  } = usePressScale();

  const avatarBg = profile.avatarColor ?? Colors.primary;
  const initial = profile.name.charAt(0).toUpperCase();
  const isChild = profile.role === 'member';
  const roleLabel = profile.role === 'admin' ? 'Parent' : 'Child';

  // For Dad (primary blue on blue gradient), add a lighter card bg for contrast
  const needsContrast = avatarBg === Colors.primary;

  return (
    <Pressable onPress={onPress} onPressIn={handlePressIn} onPressOut={handlePressOut}>
      <Animated.View
        style={[
          styles.card,
          needsContrast && styles.cardHighContrast,
          { transform: [{ scale: scaleAnim }] },
        ]}
      >
        {/* Avatar */}
        <View style={styles.avatarWrapper}>
          {profile.avatarUrl ? (
            <CachedImage
              source={{ uri: profile.avatarUrl }}
              style={[styles.avatar, needsContrast && styles.avatarContrast]}
            />
          ) : (
            <View
              style={[
                styles.avatar,
                { backgroundColor: avatarBg },
                needsContrast && styles.avatarContrast,
              ]}
            >
              <Text variant="h3" color={Colors.white} style={styles.avatarInitial}>
                {initial}
              </Text>
            </View>
          )}
          {/* Level badge — children only */}
          {isChild && (
            <View style={styles.levelBadge}>
              <Text variant="caption" weight="semiBold" color={Colors.white}>
                Lv {profile.currentLevel}
              </Text>
            </View>
          )}
          {/* Lock icon — profiles with PIN */}
          {profile.hasPinSet && (
            <View style={styles.lockIcon}>
              <Ionicons name="lock-closed" size={12} color={Colors.primary} />
            </View>
          )}
          {/* Warning indicator — under-13 child not yet COPPA-verified */}
          {needsConsent && (
            <View
              style={styles.warningIcon}
              accessibilityLabel="Needs parental consent verification"
              accessibilityRole="image"
            >
              <Ionicons name="warning" size={12} color={Colors.warning} />
            </View>
          )}
        </View>

        {/* Name */}
        <Text
          variant="bodyLarge"
          weight="semiBold"
          color={Colors.white}
          style={styles.centered}
          numberOfLines={1}
        >
          {profile.name}
        </Text>

        {/* Role tag */}
        <View style={styles.roleTag}>
          <Text variant="caption" color={Colors.whiteHigh}>
            {roleLabel}
          </Text>
        </View>

        {/* Verification hint — only when consent is still missing */}
        {needsConsent && (
          <Text variant="caption" color={Colors.whiteLow} style={styles.tapToVerifyText}>
            Tap to verify
          </Text>
        )}
      </Animated.View>
    </Pressable>
  );
}

// --- Add User Card ---
function AddUserCard({ onPress }: { onPress: () => void }) {
  const {
    scale: scaleAnim,
    onPressIn: handlePressIn,
    onPressOut: handlePressOut,
  } = usePressScale();

  return (
    <Pressable onPress={onPress} onPressIn={handlePressIn} onPressOut={handlePressOut}>
      <Animated.View style={[styles.addCard, { transform: [{ scale: scaleAnim }] }]}>
        <Ionicons name="add" size={40} color={Colors.white} />
        <Text variant="body" color={Colors.white} style={styles.addCardText}>
          Add User
        </Text>
      </Animated.View>
    </Pressable>
  );
}

// --- Main Screen ---
export default function ProfileSelect() {
  const router = useRouter();
  // Perf #6: no-selector store hooks subscribed this screen to EVERY auth/
  // profile store write. Subscribe only to the fields the render/effects
  // actually read; actions are stable store functions pulled via getState()
  // inside the handlers (activeProfile is handler-only too — getState()
  // reads it fresher than a subscription would).
  const isAuthenticated = useAuthStore(s => s.isAuthenticated);
  const profiles = useProfileStore(s => s.profiles);
  const household = useProfileStore(s => s.household);

  const [showNotificationPrompt, setShowNotificationPrompt] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState<Profile | null>(null);
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinProfile, setPinProfile] = useState<Profile | null>(null);
  const [pinError, setPinError] = useState<string | undefined>(undefined);
  const [showForgotPin, setShowForgotPin] = useState(false);
  const [showSetNewPin, setShowSetNewPin] = useState(false);
  const [newPinValue, setNewPinValue] = useState('');
  const [showConfirmNewPin, setShowConfirmNewPin] = useState(false);
  const [confirmPinError, setConfirmPinError] = useState<string | undefined>(undefined);
  // Bryson #7: forced personal-PIN creation for a pinless admin. While true
  // the PIN modal is not cancellable — the PIN is mandatory, so there is no
  // skip path; the parent enters only after the PIN lands server-side.
  const [mandatoryCreate, setMandatoryCreate] = useState(false);
  // True while the confirm-step PIN save is in flight. The keypad is replaced
  // by a spinner so the step can never look dead while awaiting the PATCH
  // (the production bug: a hung save left a frozen keypad with no feedback).
  const [pinSubmitting, setPinSubmitting] = useState(false);
  // True once a mandatory-create PIN save has failed at least once. The
  // forced modal has no Cancel by design, so on failure a "Sign out" escape
  // renders in its place — the modal must never be a force-quit-only trap.
  const [mandatorySaveFailed, setMandatorySaveFailed] = useState(false);
  const [addUserGateVisible, setAddUserGateVisible] = useState(false);
  // Apple 1.3 GAP-1: the pending under-13 profile whose consent flow is
  // waiting on the parental gate.
  const [vpcGateVisible, setVpcGateVisible] = useState(false);
  const [vpcGateProfile, setVpcGateProfile] = useState<Profile | null>(null);
  const [signOutVisible, setSignOutVisible] = useState(false);
  const pinErrorCounter = useRef(0);

  useEffect(() => {
    // If we came in authenticated, load all domain data from the backend.
    // Notifications are loaded per-profile downstream once an active profile
    // is chosen. Gamification is NOT loaded here (perf #5): no profile is
    // active yet, so the old call fanned out progress/badges for every
    // household profile — and Home's focus effect re-loaded it immediately
    // after the pick anyway. Home now does the single active-profile load.
    if (isAuthenticated) {
      void Promise.all([
        useChoreStore.getState().loadFromApi(),
        useRewardStore.getState().loadFromApi(),
        useAllowanceStore.getState().loadFromApi(),
      ]);
    } else if (profiles.length === 0) {
      useProfileStore.getState().load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  const navigateToApp = useCallback(() => {
    router.replace('/(app)' as Href);
  }, [router]);

  const enterProfile = useCallback(
    (profile: Profile) => {
      // A profile session is starting — possibly a kid's. Any parental-gate
      // proof standing from an earlier VPC verification must not survive into
      // it (Apple 1.3).
      clearParentalGateProof();
      useProfileStore.getState().setActiveProfile(profile);
      setSelectedProfile(profile);
      setShowPinModal(false);
      setPinProfile(null);
      setPinError(undefined);
      setShowForgotPin(false);
      setMandatoryCreate(false);

      if (shouldShowNotificationPrompt(profile)) {
        setShowNotificationPrompt(true);
      } else {
        router.replace('/(app)' as Href);
      }
    },
    [router]
  );

  const needsVPC = useCallback((profile: Profile) => {
    if (profile.role === 'admin') return false;
    if (!profile.dateOfBirth) return false;
    const dob = new Date(profile.dateOfBirth);
    if (Number.isNaN(dob.getTime())) return false;
    const now = new Date();
    let age = now.getFullYear() - dob.getFullYear();
    const monthDiff = now.getMonth() - dob.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < dob.getDate())) age--;
    const under13 = age < 13;
    const verified = profile.coppaVerificationMethod && profile.coppaVerificationMethod !== 'none';
    return under13 && !verified;
  }, []);

  const handleProfilePress = useCallback(
    (profile: Profile) => {
      // ★ Apple 1.3 GAP-1: this branch used to push straight to
      // /(auth)/direct-notice, which walks to a live Stripe PaymentSheet — so a
      // child tapping their own "needs consent" tile reached a card/Apple Pay
      // sheet in three taps, stopped only by a checkbox they could tick
      // themselves. It now sits behind the same MasterPinGate that already
      // fronts Add Profile below, and the gate is what mints the session proof
      // vpc-verification checks before it will prepare a PaymentSheet.
      if (needsVPC(profile)) {
        setVpcGateProfile(profile);
        setVpcGateVisible(true);
        return;
      }
      // Bryson #7: a personal PIN is mandatory for every parent. Absence of
      // a PIN on an admin IS the "hasn't created it yet" signal (no flag
      // needed — there is no opted-out state once the PIN is mandatory), so
      // a pinless admin is routed into forced creation BEFORE entry. Existing
      // pinless admins hit this on their next profile-select tap.
      if (profile.role === 'admin' && !profile.hasPinSet) {
        setPinProfile(profile);
        setMandatoryCreate(true);
        setShowSetNewPin(true);
        setShowConfirmNewPin(false);
        setNewPinValue('');
        setConfirmPinError(undefined);
        setPinError(undefined);
        setShowForgotPin(false);
        setMandatorySaveFailed(false);
        setShowPinModal(true);
        return;
      }
      if (profile.hasPinSet) {
        setPinProfile(profile);
        setPinError(undefined);
        setShowForgotPin(false);
        setShowPinModal(true);
      } else {
        enterProfile(profile);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enterProfile]
  );

  const handlePinComplete = useCallback(
    async (pin: string) => {
      if (!pinProfile) return;
      // No local fallback: profileStore.validateProfilePin compares
      // profile.pin === pin, but the auth mapper sets profile.pin = null
      // (cleartext is never sent from the backend), so the fallback would
      // reject every correct PIN. On API error, surface as "Incorrect PIN"
      // — the same screen state the user already understands.
      let valid = false;
      try {
        valid = await auth.verifyProfilePin(pinProfile.id, pin);
      } catch (e) {
        if (e instanceof PinLockoutError) {
          pinErrorCounter.current += 1;
          setPinError(formatLockoutMessage(e.retryAfterSeconds));
          return;
        }
        valid = false;
      }
      if (valid) {
        enterProfile(pinProfile);
        return;
      }
      // Bryson #7 (additive): the signed-in admin's PERSONAL PIN is accepted
      // at every PIN gate. Try it only after the target/master check failed,
      // and only when someone is actually signed in as an admin with a PIN.
      // Same S1b discipline as above: lockout surfaces its wait and never
      // falls back; profile-select has no local fallback at all.
      const active = useProfileStore.getState().activeProfile;
      if (active && active.role === 'admin' && active.hasPinSet && active.id !== pinProfile.id) {
        let adminOk = false;
        try {
          adminOk = await auth.verifyProfilePin(active.id, pin);
        } catch (e) {
          if (e instanceof PinLockoutError) {
            pinErrorCounter.current += 1;
            setPinError(formatLockoutMessage(e.retryAfterSeconds));
            return;
          }
          adminOk = false;
        }
        if (adminOk) {
          enterProfile(pinProfile);
          return;
        }
      }
      pinErrorCounter.current += 1;
      setPinError('Incorrect PIN');
    },
    [pinProfile, enterProfile]
  );

  const handleForgotPin = useCallback(() => {
    setShowForgotPin(true);
    setPinError(undefined);
  }, []);

  const handleMasterPinComplete = useCallback(
    async (pin: string) => {
      if (!pinProfile) return;
      let valid = false;
      try {
        const result = await auth.verifyMasterPin(pin);
        valid = result.valid;
      } catch (e) {
        // 429 lockout must not fall back to local validation (S1b).
        if (e instanceof PinLockoutError) {
          pinErrorCounter.current += 1;
          setPinError(formatLockoutMessage(e.retryAfterSeconds));
          return;
        }
        valid = useProfileStore.getState().validateMasterPin(pin);
      }
      if (valid) {
        setShowForgotPin(false);
        setShowSetNewPin(true);
        setNewPinValue('');
        setShowConfirmNewPin(false);
        setConfirmPinError(undefined);
        setPinError(undefined);
      } else {
        pinErrorCounter.current += 1;
        setPinError('Incorrect master PIN');
      }
    },
    [pinProfile]
  );

  const handleNewPinComplete = useCallback((pin: string) => {
    setNewPinValue(pin);
    setShowConfirmNewPin(true);
    setConfirmPinError(undefined);
  }, []);

  const handleCancelPin = useCallback(() => {
    setShowPinModal(false);
    setPinProfile(null);
    setPinError(undefined);
    setShowForgotPin(false);
    setShowSetNewPin(false);
    setShowConfirmNewPin(false);
    setNewPinValue('');
    setConfirmPinError(undefined);
    setMandatoryCreate(false);
    setPinSubmitting(false);
    setMandatorySaveFailed(false);
  }, []);

  // "Forgot Master PIN?" from the master-PIN step of this modal. The old
  // placeholder toast claimed an email with the master PIN was on its way and
  // then admitted the feature wasn't wired — neither true: the real flow lives
  // in `(admin)` and emails a 6-digit code, never the PIN.
  //
  // Two ordering requirements, both load-bearing:
  //  - handleCancelPin() FIRST. The PIN entry lives in a PortalSafeModal — a
  //    native iOS modal window — which would otherwise stay presented over
  //    `/(admin)` and hide the recovery screen behind it.
  //  - the recovery href, not a plain `/(admin)` push, so the gate opens on
  //    email entry instead of another PIN prompt.
  const handleForgotMasterPin = useCallback(() => {
    handleCancelPin();
    router.push(ADMIN_MASTER_PIN_RECOVERY_HREF as Href);
  }, [handleCancelPin, router]);

  // Escape hatch out of the mandatory-create modal when the save cannot
  // succeed (dead session, silent admin-403, persistent 5xx). NOT a skip
  // path: the PIN never landed, so hasPinSet stays false server-side and
  // the forced-create gate re-fires at profile-select after re-login —
  // the #7 invariant (no /(app) entry without a personal PIN) is intact.
  // logout() is safe on a dead token: push-dereg + server logout are
  // best-effort; local token clearing always runs. Awaited so
  // isAuthenticated is false before the auth stack mounts.
  const handleMandatorySignOut = useCallback(async () => {
    handleCancelPin();
    await useAuthStore.getState().logout();
    router.replace('/(auth)/login' as Href);
  }, [handleCancelPin, router]);

  const handleConfirmNewPinComplete = useCallback(
    async (pin: string) => {
      if (!pinProfile) return;
      if (pin === newPinValue) {
        // Fix A (PIN_POST_RESET_RECON): the new PIN must LAND server-side
        // before we enter. The old fire-and-forget write left a window
        // where the server still validated the OLD pin and rejected the
        // NEW one (the smoke's "old didn't show incorrect / new showed
        // incorrect but let me in"), and a failed PATCH rolled back
        // silently while the user was already in.
        //
        // silentOnAdminRequired: this handler runs INSIDE a native modal,
        // where the root-mounted AdminPinPrompt cannot present on iOS —
        // awaiting it hangs the save forever (the fresh-signup dead-end).
        // An admin-403 must reject and surface the error below instead.
        setPinSubmitting(true);
        try {
          await useProfileStore
            .getState()
            .setProfilePin(pinProfile.id, pin, { silentOnAdminRequired: true });
        } catch (err) {
          // Session-dead discriminator: the refresh interceptor clears the
          // stored refresh token ONLY on a definitive rejection (refresh
          // endpoint 401); transient failures keep the pair. So a 401 here
          // with no stored refresh token cannot be a blip — retrying in the
          // no-exit modal would trap the user (force-quit was the only way
          // out). Drop to re-auth instead; forced-create re-fires there.
          const status = (err as { response?: { status?: number } } | null)?.response?.status;
          const sessionDead = status === 401 && (await getRefreshToken()) === null;
          if (sessionDead) {
            await handleMandatorySignOut();
            showAlert('Session Expired', 'Your session expired — please sign in again.');
            return;
          }
          // Anything else is treated as retryable in place. A repeat failure
          // additionally surfaces the mandatory-mode "Sign out" escape below.
          // Copy is honest about WHERE it failed: a server rejection (auth/
          // validation) is not a connectivity problem — "check your
          // connection" only when the request never got a response.
          // Duck-typed on error.response (jest mocks isAxiosError → false).
          pinErrorCounter.current += 1;
          const serverRejected = Boolean((err as { response?: unknown } | null)?.response);
          setConfirmPinError(
            serverRejected
              ? 'Could not save the new PIN. Please try again, or sign out and back in.'
              : 'Could not save the new PIN. Check your connection and try again.'
          );
          setShowConfirmNewPin(false);
          setNewPinValue('');
          setMandatorySaveFailed(true);
          return;
        } finally {
          setPinSubmitting(false);
        }
        const updated = { ...pinProfile, pin, hasPinSet: true };
        setShowSetNewPin(false);
        setShowConfirmNewPin(false);
        enterProfile(updated);
      } else {
        pinErrorCounter.current += 1;
        setConfirmPinError('PINs do not match');
        setShowConfirmNewPin(false);
        setNewPinValue('');
      }
    },
    [pinProfile, newPinValue, enterProfile, handleMandatorySignOut]
  );

  const handleEnableNotifications = useCallback(() => {
    // Per Bryson #20: the popup no longer fires the native permission
    // request inline. Instead it routes the user to their notification
    // settings page where the toggle handles permission + persistence
    // together. Replace to /(app) first so the back stack from settings
    // pops to home, not back to profile-select.
    setShowNotificationPrompt(false);
    router.replace('/(app)' as Href);
    router.push('/(app)/notification-settings' as Href);
  }, [router]);

  const handleDismissNotifications = useCallback(() => {
    if (selectedProfile) {
      useProfileStore.getState().setNotificationPermission(selectedProfile.id, false);
    }
    setShowNotificationPrompt(false);
    navigateToApp();
  }, [selectedProfile, navigateToApp]);

  const handleVpcGateSuccess = useCallback(() => {
    const profile = vpcGateProfile;
    setVpcGateVisible(false);
    setVpcGateProfile(null);
    if (!profile) return;
    // Proof is minted ONLY here — after a master PIN actually verified.
    markParentalGatePassed();
    const query = new URLSearchParams({
      child_ids: profile.id,
      child_names: profile.name,
    }).toString();
    router.push(`/(auth)/direct-notice?${query}` as Href);
  }, [vpcGateProfile, router]);

  const handleVpcGateCancel = useCallback(() => {
    setVpcGateVisible(false);
    setVpcGateProfile(null);
  }, []);

  const handleAddUser = useCallback(() => {
    setAddUserGateVisible(true);
  }, []);

  const handleAddUserGateSuccess = useCallback(() => {
    setAddUserGateVisible(false);
    router.push('/(auth)/create-profile' as Href);
  }, [router]);

  const handleAddUserGateCancel = useCallback(() => {
    setAddUserGateVisible(false);
  }, []);

  const handleHouseholdSettings = useCallback(() => {
    router.push('/(admin)' as Href);
  }, [router]);

  const handleLogout = useCallback(() => {
    setSignOutVisible(true);
  }, []);

  const handleSignOutConfirm = useCallback(async () => {
    clearParentalGateProof();
    await useAuthStore.getState().logout();
    setSignOutVisible(false);
    router.replace('/(setup)/welcome' as Href);
  }, [router]);

  const householdName = household?.name ?? 'this household';

  // Build rows of 2 for the grid (parents at top, then alphabetical)
  const sortedProfiles = sortProfilesParentsFirst(profiles);
  const rows: (Profile | 'add')[][] = [];
  const items: (Profile | 'add')[] = [...sortedProfiles, 'add'];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2));
  }

  return (
    <LinearGradient colors={[Colors.primaryDark, Colors.primary]} style={styles.gradient}>
      <StatusBar style="light" />
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        {/* Bryson UR #7/#8: Household Settings top-LEFT, Sign out top-RIGHT as
            simple text labels — the old bottom placement was undiscoverable
            once a household has many profiles. */}
        <View style={styles.topBar}>
          <Pressable
            onPress={handleHouseholdSettings}
            accessibilityRole="button"
            style={styles.topBarLink}
          >
            <Text variant="body" color={Colors.whiteHigh}>
              Household Settings
            </Text>
          </Pressable>
          <Pressable onPress={handleLogout} accessibilityRole="button" style={styles.topBarLink}>
            <Text variant="body" color={Colors.whiteHigh}>
              Sign out
            </Text>
          </Pressable>
        </View>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Logo */}
          <View style={styles.logoWrapper}>
            <Image
              source={require('../assets/images/househeld-logo-white.png')}
              style={styles.logo}
              resizeMode="contain"
            />
          </View>

          {/* Household name */}
          <Text variant="h2" color={Colors.white} style={styles.centered}>
            {household?.name ?? 'Your Household'}
          </Text>

          {/* Subtitle */}
          <Text variant="body" color={Colors.whiteMed} style={styles.subtitleSpacing}>
            Who&apos;s doing chores today?
          </Text>

          {/* Profile Grid */}
          <View style={styles.grid}>
            {rows.map((row, rowIdx) => (
              <View key={rowIdx} style={styles.gridRow}>
                {row.map(item =>
                  item === 'add' ? (
                    <View key="add-user" style={styles.gridCell}>
                      <AddUserCard onPress={handleAddUser} />
                    </View>
                  ) : (
                    <View key={item.id} style={styles.gridCell}>
                      <ProfileCard
                        profile={item}
                        onPress={() => handleProfilePress(item)}
                        needsConsent={needsVPC(item)}
                      />
                    </View>
                  )
                )}
                {/* If odd row, add empty spacer */}
                {row.length === 1 && <View style={styles.gridCell} />}
              </View>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>

      {/* Master PIN gate before Add Profile route */}
      <MasterPinGate
        visible={addUserGateVisible}
        onSuccess={handleAddUserGateSuccess}
        onCancel={handleAddUserGateCancel}
        title="Enter master PIN to add a profile"
      />

      {/* ★ Apple 1.3 GAP-1: designated parental gate in front of the COPPA
          consent flow, which ends in a live Stripe PaymentSheet. */}
      <MasterPinGate
        visible={vpcGateVisible}
        onSuccess={handleVpcGateSuccess}
        onCancel={handleVpcGateCancel}
        title="Parents only"
        description="Verifying parental consent involves a payment card. Enter the household master PIN to continue."
      />

      {/* Sign-out confirm */}
      <ConfirmDialog
        visible={signOutVisible}
        title="Sign out of household?"
        message={`Sign out of ${householdName}? You'll need to log in again.`}
        confirmLabel="Sign Out"
        destructive
        onConfirm={handleSignOutConfirm}
        onCancel={() => setSignOutVisible(false)}
      />

      {/* PIN Entry Modal */}
      <PortalSafeModal
        visible={showPinModal}
        animationType="fade"
        // Mandatory personal-PIN creation cannot be dismissed (no skip path).
        onRequestClose={mandatoryCreate ? () => undefined : handleCancelPin}
      >
        <View style={styles.pinOverlay}>
          <View style={styles.pinCard}>
            {pinProfile && (
              <View style={styles.pinProfileHeader}>
                <Avatar
                  name={pinProfile.name}
                  size="lg"
                  backgroundColor={pinProfile.avatarColor ?? undefined}
                  imageUrl={pinProfile.avatarUrl}
                />
                <Text variant="h3" style={styles.pinProfileNameSpacing}>
                  {pinProfile.name}
                </Text>
              </View>
            )}
            <Text variant="h4" color={Colors.textSecondary} style={styles.pinHeadingSpacing}>
              {showSetNewPin
                ? showConfirmNewPin
                  ? mandatoryCreate
                    ? 'Confirm Your Personal PIN'
                    : 'Confirm Your New PIN'
                  : mandatoryCreate
                    ? 'Create Your Personal PIN'
                    : 'Set Your New PIN'
                : showForgotPin
                  ? 'Enter Household Master PIN'
                  : 'Enter PIN'}
            </Text>
            {mandatoryCreate && (
              <Text variant="bodySmall" color={Colors.textSecondary} style={styles.pinSubcopy}>
                Every parent needs a personal PIN — this is your own PIN, different from your
                household master PIN.
              </Text>
            )}
            {showSetNewPin ? (
              pinSubmitting ? (
                <ActivityIndicator
                  size="large"
                  color={Colors.primary}
                  testID="pin-submit-spinner"
                  accessibilityLabel="Saving your PIN"
                  style={styles.pinSubmitSpinner}
                />
              ) : (
                <PinInput
                  key={`newpin-${pinErrorCounter.current}-${showConfirmNewPin ? 'confirm' : 'set'}`}
                  onComplete={
                    showConfirmNewPin ? handleConfirmNewPinComplete : handleNewPinComplete
                  }
                  error={confirmPinError}
                  errorNonce={pinErrorCounter.current}
                />
              )
            ) : (
              <PinInput
                key={`pin-${pinErrorCounter.current}-${showForgotPin ? 'master' : 'profile'}`}
                onComplete={showForgotPin ? handleMasterPinComplete : handlePinComplete}
                error={pinError}
                errorNonce={pinErrorCounter.current}
              />
            )}
            <View style={styles.pinLinks}>
              {!showForgotPin && !showSetNewPin && (
                <Pressable onPress={handleForgotPin} hitSlop={8} accessibilityRole="button">
                  <Text variant="body" color={Colors.primary}>
                    Forgot PIN?
                  </Text>
                </Pressable>
              )}
              {showForgotPin && (
                <Pressable onPress={handleForgotMasterPin} hitSlop={8} accessibilityRole="button">
                  <Text variant="body" color={Colors.primary}>
                    Forgot Master PIN?
                  </Text>
                </Pressable>
              )}
              {!mandatoryCreate && (
                <View style={styles.pinCancelWrap}>
                  <Button title="Cancel" variant="ghost" fullWidth onPress={handleCancelPin} />
                </View>
              )}
              {/* Mandatory create hides Cancel by design (#7 — no skip). Once
                  a save has FAILED, render a Sign out escape in its place so a
                  persistent failure (silent admin-403, 5xx, captive portal)
                  can never trap the user in the modal. Routes to re-auth,
                  never into the app — forced-create re-fires after login. */}
              {mandatoryCreate && mandatorySaveFailed && !pinSubmitting && (
                <View style={styles.pinCancelWrap}>
                  <Button
                    title="Sign out"
                    variant="ghost"
                    fullWidth
                    onPress={() => void handleMandatorySignOut()}
                  />
                </View>
              )}
            </View>
          </View>
        </View>
      </PortalSafeModal>

      {/* Notification Prompt Modal */}
      <PushPermissionPrompt
        visible={showNotificationPrompt}
        onEnable={handleEnableNotifications}
        onDismiss={handleDismissNotifications}
      />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  // PIN Modal
  pinOverlay: {
    flex: 1,
    backgroundColor: Colors.modalBackdrop,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  pinCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
  },
  pinProfileHeader: {
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  pinProfileNameSpacing: {
    marginTop: Spacing.xs,
  },
  pinHeadingSpacing: {
    marginBottom: Spacing.md,
  },
  pinSubcopy: {
    textAlign: 'center',
    marginTop: -Spacing.xs,
    marginBottom: Spacing.md,
  },
  pinSubmitSpinner: {
    paddingVertical: Spacing.xl,
  },
  pinLinks: {
    marginTop: Spacing.md,
    alignItems: 'center',
    gap: Spacing.sm,
    width: '100%',
  },
  pinCancelWrap: {
    width: '100%',
  },

  gradient: {
    flex: 1,
  },
  safe: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.lg,
  },

  // Logo
  logoWrapper: {
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  logo: {
    width: 56,
    height: 56,
  },

  // Shared centered text helper
  centered: {
    textAlign: 'center',
  },
  subtitleSpacing: {
    textAlign: 'center',
    marginTop: 4,
    marginBottom: Spacing.lg,
  },

  // Grid
  grid: {
    gap: CARD_GAP,
  },
  gridRow: {
    flexDirection: 'row',
    gap: CARD_GAP,
  },
  gridCell: {
    flex: 1,
  },

  // Profile Card
  card: {
    backgroundColor: Colors.glassBg,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    alignItems: 'center',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.sm,
  },
  cardHighContrast: {
    backgroundColor: Colors.glassBgStrong,
  },

  // Avatar
  avatarWrapper: {
    position: 'relative',
    marginBottom: Spacing.xs,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: BorderRadius.circle,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: Colors.white,
  },
  avatarContrast: {
    borderWidth: 2.5,
    borderColor: Colors.white,
  },
  avatarInitial: {
    textAlign: 'center',
  },

  // Level badge (children only)
  levelBadge: {
    position: 'absolute',
    bottom: -2,
    right: -6,
    backgroundColor: Colors.secondary,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    minWidth: 32,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: Colors.white,
  },
  lockIcon: {
    position: 'absolute',
    bottom: -2,
    left: -4,
    backgroundColor: Colors.white,
    borderRadius: BorderRadius.circle,
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  warningIcon: {
    position: 'absolute',
    top: -2,
    left: -4,
    backgroundColor: Colors.white,
    borderRadius: BorderRadius.circle,
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tapToVerifyText: {
    marginTop: 2,
    textAlign: 'center',
  },

  // Card text
  roleTag: {
    backgroundColor: Colors.glassOverlay,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginTop: 4,
  },

  // Add User Card
  addCard: {
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderColor: Colors.glassBorderLight,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.sm,
    // Match profile card height roughly
    minHeight: 152,
  },
  addCardText: {
    marginTop: Spacing.xs,
  },

  // Top bar links (Bryson UR #7/#8)
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
  },
  topBarLink: {
    minHeight: 44,
    justifyContent: 'center',
  },
});
