import { useEffect, useState, useRef } from 'react';
import { View, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useRouter, useGlobalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';

import {
  Colors,
  Spacing,
  BorderRadius,
  ADMIN_RECOVERY_PARAM,
  ADMIN_RECOVERY_ON,
} from '../../src/constants';
import { useProfileStore, useToastStore } from '../../src/stores';
import { Button, PinInput, Text, TextInput } from '../../src/components/ui';
import { SubscriptionLapsedBanner } from '../../src/components/subscription/SubscriptionLapsedBanner';
import * as auth from '../../src/services/auth';
import { getAdminToken } from '../../src/services/adminToken';
import { apiErrorAlert, extractApiErrorMessage } from '../../src/utils/apiErrorAlert';
import { PinLockoutError, formatLockoutMessage } from '../../src/utils/pinLockout';

// Bryson UR #11: number-pad has no Return key on iOS — the shared TextInput
// wrapper mints the per-instance Done accessory automatically.

// True network failure (no `response` on the axios error) — the request
// never reached the server. Falling back to local cache is correct in
// this case so users aren't locked out offline. A `response` means the
// server replied with a 4xx/5xx, which we must surface — otherwise we
// silently mask real backend bugs (e.g. the PR α-1 migration that
// didn't run on Heroku and made the new admin-token-issuing endpoint
// 500 while the local fallback let the user in anyway).
function isNetworkError(err: unknown): boolean {
  return axios.isAxiosError(err) && !err.response;
}

export default function AdminLayout() {
  const router = useRouter();
  // Perf #6: this layout wraps every admin screen — a no-selector
  // useProfileStore() subscribed it (and the whole subtree) to EVERY store
  // write. Subscribe to the one field the render/effects read; the
  // validate/change actions are stable store functions, pulled via
  // getState() inside the handlers below.
  const activeProfile = useProfileStore(s => s.activeProfile);

  // QA Wave 3 #12: admin profiles previously skipped the gate unconditionally,
  // which left them without a backend admin context token — the first admin
  // mutation would then 403 and pop the global PIN prompt mid-flow. Cache
  // the admin session client-side instead: if a fresh (unexpired) admin token
  // is present in secure storage, unlock without prompting; otherwise show
  // the gate up-front so PIN entry happens predictably at admin entry and
  // mints the token covering the next 30 minutes of mutations.
  const isAdminProfile = activeProfile?.role === 'admin';
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const errorCounter = useRef(0);

  // `?recover=1` — entered from a "Forgot Master PIN?" link (profile-select's
  // PIN modal, or the shared MasterPinGate). Those callers front a FORGOTTEN
  // PIN, so dropping the user on the gate below would be circular: another PIN
  // prompt carrying the same "Forgot Master PIN?" link they just tapped.
  //
  // useGlobalSearchParams, NOT useLocalSearchParams: this is a group layout,
  // so the Route node wrapping it carries React Navigation's nested
  // `{ screen, params }` payload rather than the flattened query — the local
  // hook would never see `recover`. The global hook subscribes to URL changes,
  // which are user navigations only; far rarer than the store writes the Perf
  // #6 selector above unsubscribed this layout from.
  const params = useGlobalSearchParams<{ recover?: string }>();
  const wantsRecovery = params[ADMIN_RECOVERY_PARAM] === ADMIN_RECOVERY_ON;

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      // A cached admin token silently unlocks admin mode — correct for normal
      // entry, wrong here: someone arriving from "Forgot Master PIN?" with a
      // warm token would land on the admin dashboard and never see the
      // recovery flow at all. An explicit recovery intent suppresses the
      // silent unlock. This can only ever be MORE restrictive: it withholds
      // an unlock, never grants one.
      if (isAdminProfile && !wantsRecovery) {
        const token = await getAdminToken();
        if (!cancelled && token) {
          setIsUnlocked(true);
        }
      }
      if (!cancelled) setAuthChecked(true);
    };
    check();
    return () => {
      cancelled = true;
    };
  }, [isAdminProfile, wantsRecovery]);

  // Recovery flow
  const [recoveryStep, setRecoveryStep] = useState<'idle' | 'email' | 'token' | 'new'>('idle');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryToken, setRecoveryToken] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryPinError, setRecoveryPinError] = useState<string | undefined>(undefined);
  const [recoveryPinErrorNonce, setRecoveryPinErrorNonce] = useState(0);

  // ★ SECURITY: `?recover=1` seeds the recovery STEP and nothing else. It
  // never touches `isUnlocked`, so the gate below still renders and the only
  // ways into admin mode remain what they were: a verified master PIN, the
  // active admin's verified personal PIN, a fresh admin token, or a COMPLETED
  // recovery (emailed 6-digit code, 15-min expiry, 5-attempt burn, 3/hour
  // throttle, plus a new PIN). Landing on email entry hands out no access —
  // it is the same form the gate's own link opens, one tap earlier.
  //
  // Keyed on the flag, not on mount: the effect does not re-fire when the
  // user taps "Back" to `idle`, so the recovery step is seeded but never
  // sticky — no trap.
  useEffect(() => {
    if (wantsRecovery) setRecoveryStep('email');
  }, [wantsRecovery]);

  const requestRecovery = async () => {
    if (!recoveryEmail.trim()) return;
    setRecoveryBusy(true);
    try {
      await auth.requestMasterPinRecovery(recoveryEmail.trim());
      setRecoveryStep('token');
    } catch (err) {
      // The server answers 503 "We couldn't send your code…" when the email
      // fails; stay on this step so the parent can try again.
      apiErrorAlert(
        err,
        'Code not sent',
        "We couldn't send your code. Check your connection and try again."
      );
    } finally {
      setRecoveryBusy(false);
    }
  };

  const confirmRecovery = async (newPin: string) => {
    setRecoveryBusy(true);
    try {
      await auth.confirmMasterPinRecovery(recoveryEmail.trim(), recoveryToken.trim(), newPin);
      await useProfileStore.getState().changeMasterPin(newPin); // sync local fallback
      setRecoveryPinError(undefined);
      setRecoveryStep('idle');
      setRecoveryEmail('');
      setRecoveryToken('');
      // The layout re-renders on setIsUnlocked, swapping the PIN gate
      // for the inner Stack. GlobalToast at app root persists through
      // that transition so the success toast is actually seen.
      useToastStore.getState().show('Master PIN updated', 'success');
      setIsUnlocked(true);
    } catch (err) {
      const response = (err as { response?: { status?: number; data?: unknown } } | null)?.response;
      const data = response?.data;
      if (data && typeof data === 'object' && 'new_pin' in data) {
        // The code was fine; the PIN was refused (D-4: it matches a parent's
        // personal PIN). Say so on the pad and clear it — this used to be a
        // toast titled "Invalid or expired code" over a full pad.
        setRecoveryPinError(
          extractApiErrorMessage(err, "That PIN can't be used. Choose a different one.")
        );
        setRecoveryPinErrorNonce(n => n + 1);
        return;
      }
      if (response) {
        apiErrorAlert(err, 'Invalid or expired code', 'Request a new code and try again.');
      } else {
        apiErrorAlert(
          err,
          'Could not reset the master PIN',
          'Check your connection and try again.'
        );
      }
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handlePinComplete = async (pin: string) => {
    // Master PIN check — backend is the source of truth (client never stores it).
    // Successful verification also issues the admin context token (stored
    // by the auth service so subsequent admin requests authenticate).
    //
    // Fallback discipline: ONLY fall back to local `validateMasterPin` on a
    // true network error (no response from server). A server response with
    // 4xx/5xx must surface — falling back masks real backend bugs and lets
    // the user "into" admin mode without an admin token, producing 403s on
    // every subsequent admin action with no clear cause.
    let ok = false;
    try {
      const result = await auth.verifyMasterPin(pin);
      ok = result.valid;
    } catch (err) {
      if (isNetworkError(err)) {
        ok = useProfileStore.getState().validateMasterPin(pin); // offline fallback
      } else if (err instanceof PinLockoutError) {
        // Server brute-force lockout — show the wait, never fall back.
        errorCounter.current += 1;
        setError(formatLockoutMessage(err.retryAfterSeconds));
        return;
      } else {
        apiErrorAlert(err, 'Could not verify PIN');
        errorCounter.current += 1;
        return;
      }
    }
    if (ok) {
      setError(undefined);
      setIsUnlocked(true);
      return;
    }
    // Accept active admin's personal PIN too — same fallback discipline.
    if (activeProfile?.role === 'admin' && activeProfile.hasPinSet) {
      let profileOk = false;
      try {
        profileOk = await auth.verifyProfilePin(activeProfile.id, pin);
      } catch (err) {
        if (isNetworkError(err)) {
          profileOk = useProfileStore.getState().validateProfilePin(activeProfile.id, pin);
        } else if (err instanceof PinLockoutError) {
          errorCounter.current += 1;
          setError(formatLockoutMessage(err.retryAfterSeconds));
          return;
        } else {
          apiErrorAlert(err, 'Could not verify PIN');
          errorCounter.current += 1;
          return;
        }
      }
      if (profileOk) {
        setError(undefined);
        setIsUnlocked(true);
        return;
      }
    }
    errorCounter.current += 1;
    setError('Incorrect PIN');
  };

  // While the admin-token cache check is in flight, render a blank surface
  // to avoid a flash of the PIN gate that we may immediately dismiss.
  if (!authChecked) {
    return <SafeAreaView style={styles.overlay} edges={['top', 'bottom']} />;
  }

  if (!isUnlocked) {
    const inRecovery = recoveryStep !== 'idle';
    return (
      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']}>
        {/* Scrollable so the card's title, "Forgot Master PIN?" and Cancel stay
            reachable at large Text Sizes / short windows (they were pushed off
            both edges of an iPhone SE). Centred whenever it fits. "handled"
            keeps a tap on a button working while the recovery keyboard is up. */}
        <ScrollView
          contentContainerStyle={styles.centered}
          alwaysBounceVertical={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            <Ionicons name="lock-closed" size={48} color={Colors.primary} />

            {recoveryStep === 'idle' ? (
              <>
                <Text variant="h3" style={styles.headingSpacing}>
                  Enter Master PIN
                </Text>
                {/* ★ Apple 1.3 GAP-3: this gate already stood in front of every
                    subscription and payment surface, but its copy framed it as
                    settings authentication. Naming it as a parents-only gate is
                    what makes the App Review note writable: purchase and
                    link-out surfaces sit behind a designated parental gate. */}
                <Text variant="bodySmall" color={Colors.textSecondary} style={styles.gateSubtitle}>
                  Parents only — this area contains subscription and payment settings.
                </Text>
                <View style={styles.pinArea}>
                  <PinInput
                    key={errorCounter.current}
                    onComplete={handlePinComplete}
                    error={error}
                  />
                </View>
                <Pressable
                  onPress={() => setRecoveryStep('email')}
                  accessibilityRole="button"
                  style={styles.linkPressable}
                >
                  <Text variant="body" color={Colors.primary}>
                    Forgot Master PIN?
                  </Text>
                </Pressable>
              </>
            ) : recoveryStep === 'email' ? (
              <>
                <Text variant="h3" style={styles.headingSpacing}>
                  Reset Master PIN
                </Text>
                <Text variant="caption" color={Colors.textSecondary} style={styles.recoveryHint}>
                  Enter the household owner&apos;s email. We&apos;ll send a 6-digit reset code.
                </Text>
                <TextInput
                  value={recoveryEmail}
                  onChangeText={setRecoveryEmail}
                  placeholder="you@example.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
                <View style={styles.recoveryButtonWrap}>
                  <Button
                    title={recoveryBusy ? 'Sending…' : 'Send reset code'}
                    onPress={requestRecovery}
                    disabled={!recoveryEmail.trim() || recoveryBusy}
                    fullWidth
                  />
                </View>
              </>
            ) : recoveryStep === 'token' ? (
              <>
                <Text variant="h3" style={styles.headingSpacing}>
                  Enter reset code
                </Text>
                <Text variant="caption" color={Colors.textSecondary} style={styles.recoveryHint}>
                  Check the email for a 6-digit code. It expires in 15 minutes.
                </Text>
                <TextInput
                  value={recoveryToken}
                  onChangeText={setRecoveryToken}
                  placeholder="123456"
                  keyboardType="number-pad"
                  maxLength={6}
                />
                <View style={styles.recoveryButtonWrap}>
                  <Button
                    title="Continue"
                    onPress={() => setRecoveryStep('new')}
                    disabled={recoveryToken.trim().length !== 6}
                    fullWidth
                  />
                </View>
              </>
            ) : (
              <>
                <Text variant="h3" style={styles.headingSpacing}>
                  Set new master PIN
                </Text>
                <View style={styles.pinArea}>
                  <PinInput
                    onComplete={confirmRecovery}
                    error={recoveryPinError}
                    errorNonce={recoveryPinErrorNonce}
                  />
                </View>
              </>
            )}

            <View style={styles.cancelWrap}>
              <Button
                title={inRecovery ? 'Back' : 'Cancel'}
                variant="ghost"
                fullWidth
                onPress={() => {
                  if (inRecovery) {
                    setRecoveryPinError(undefined);
                    setRecoveryStep('idle');
                    setRecoveryEmail('');
                    setRecoveryToken('');
                  } else {
                    router.back();
                  }
                }}
              />
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.layoutRoot}>
      {/* Lapsed-subscription banner — renders only when the entitlement
          store says we're lapsed. Mounted above the Stack so it persists
          across admin screens. Kids don't pass through this layout.

          ★★ THE BANNER MUST STAY A SIBLING *ABOVE* THE SafeAreaProvider BELOW.
          Moving it inside makes it read that provider's top inset (0) instead
          of the window's (59 on a Dynamic Island device) and it goes straight
          back under the cutout — the #670 regression. The placement IS the
          fix. Guarded by __tests__/navigation/AdminLayoutNestedProvider.test.tsx. */}
      <SubscriptionLapsedBanner />
      {/* BANNER_DOUBLE_INSET_RECON option (a). `SafeAreaView` is a NATIVE view:
          RNCSafeAreaView.m walks the native tree to the nearest
          RNCSafeAreaProvider and reads THAT view's UIKit safeAreaInsets — never
          its own frame, and never the JS SafeAreaInsetsContext (so zeroing the
          context does nothing; don't try it). Consequence: with only the root
          provider, the banner consumed insets.top AND every screen's
          `SafeAreaView edges={['top']}` consumed it again — a dead gap of
          exactly insets.top (59pt) between banner and content, across 37
          SafeAreaView sites in 30 admin files.

          This provider's frame starts at the banner's bottom, so UIKit reports
          top: 0 and all 37 sites are corrected by this one insertion, with zero
          screen edits. When the banner is null the frame starts at y=0 and this
          reports the same insets as the root — v5.6.2 seeds a nested provider
          from `parentInsets` and short-circuits on equality, so entitled
          households see no re-render and no jump at all.

          Bottom insets are unchanged (34), so ScreenFooter and the #463
          keyboard work are untouched. ProofPhotoViewer keeps resolving to
          PortalSafeModal's own modal-window provider. */}
      <SafeAreaProvider>
        <Stack screenOptions={{ headerShown: false, gestureEnabled: false }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="placeholder" />
          <Stack.Screen name="chores/index" />
          <Stack.Screen name="chores/create" />
          <Stack.Screen name="chores/edit/[id]" />
          <Stack.Screen name="chores/assign" />
          <Stack.Screen name="chores/detail/[id]" />
          <Stack.Screen name="profiles/index" />
          <Stack.Screen name="approvals/index" />
          <Stack.Screen name="notifications/compose" />
          <Stack.Screen name="notification-settings" />
          <Stack.Screen name="privacy" />
          <Stack.Screen name="subscription/index" />
          <Stack.Screen name="subscription/subscribe" />
          <Stack.Screen name="subscription/history" />
          <Stack.Screen name="allowance/index" />
          <Stack.Screen name="allowance/pay-now" />
          <Stack.Screen name="allowance/distribute" />
          <Stack.Screen name="allowance/adjust" />
          <Stack.Screen name="allowance/settings" />
          <Stack.Screen name="allowance/history/[profileId]" />
          <Stack.Screen name="rewards/index" />
          <Stack.Screen name="rewards/create" />
          <Stack.Screen name="rewards/edit/[id]" />
          <Stack.Screen name="rewards/delivery-history" />
          <Stack.Screen name="requests/index" />
          <Stack.Screen name="requests/[choreId]" />
          <Stack.Screen name="requests/[choreId]/new" />
        </Stack>
      </SafeAreaProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  layoutRoot: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    backgroundColor: Colors.modalBackdrop,
  },
  centered: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    // Was a fixed width: 320, which filled a 320pt window edge to edge.
    width: '100%',
    maxWidth: 320,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  headingSpacing: {
    marginTop: Spacing.sm,
  },
  gateSubtitle: {
    textAlign: 'center',
  },
  pinArea: {
    marginTop: Spacing.md,
  },
  linkPressable: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  recoveryHint: {
    textAlign: 'center',
  },
  recoveryButtonWrap: {
    width: '100%',
  },
  cancelWrap: {
    width: '100%',
  },
});
