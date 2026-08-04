import { useCallback, useEffect, useState } from 'react';
import { View, Image, ActivityIndicator, StyleSheet } from 'react-native';
import { Redirect, Href } from 'expo-router';
import { useAuthStore, useProfileStore } from '../src/stores';
import { Button, Text } from '../src/components/ui';
import { Colors, Spacing } from '../src/constants';
import { nextRouteAfterAuth } from '../src/utils/onboardingGate';

// PERF-COLDSTART — the launch screen is the seam between the native splash and
// the first real screen, so it is built to be INDISTINGUISHABLE from the
// splash: same background, same logo box, same centred position, nothing else
// on screen. Previously it sat on Colors.background with a spinner mounted
// immediately, which read as a second, different screen appearing after the
// splash ("splash, then a white screen").
//
// Progressive disclosure instead of an always-on spinner:
//   - <700ms  → logo only. A healthy launch shows ONE continuous branded frame.
//   - >700ms  → spinner, so a slow network still looks alive.
//   - >4s     → an explicit "still trying" message + Retry, so a weak
//               connection can never present as a dead spinner. /auth/me is
//               separately bounded at 15s (services/auth.ts), so the hard
//               failure path also terminates.
const SPINNER_DELAY_MS = 700;
const SLOW_NOTICE_DELAY_MS = 4_000;

// Matches the native splash imageView: 100pt, centred, aspect-fit.
const SPLASH_LOGO_SIZE = 100;

export default function Index() {
  const { isAuthenticated, loading, checkStoredAuth } = useAuthStore();
  const household = useProfileStore(s => s.household);
  const profiles = useProfileStore(s => s.profiles);
  const [showSpinner, setShowSpinner] = useState(false);
  const [showSlowNotice, setShowSlowNotice] = useState(false);
  // Bumped by Retry so the disclosure timers restart even though `loading`
  // never left true.
  const [attempt, setAttempt] = useState(0);

  // coalesce: the root layout hydrates on mount as well, and on a cold start
  // both mount in the same commit — this used to mean two concurrent
  // /auth/me calls. Coalescing keeps this call (which covers a standalone `/`
  // mount) without paying for it twice.
  useEffect(() => {
    void checkStoredAuth({ coalesce: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setShowSpinner(false);
    setShowSlowNotice(false);
    if (!loading) return;
    const spinnerTimer = setTimeout(() => setShowSpinner(true), SPINNER_DELAY_MS);
    const slowTimer = setTimeout(() => setShowSlowNotice(true), SLOW_NOTICE_DELAY_MS);
    return () => {
      clearTimeout(spinnerTimer);
      clearTimeout(slowTimer);
    };
  }, [loading, attempt]);

  // Explicit user action: deliberately NOT coalesced. Joining the in-flight
  // (evidently stuck) hydration is precisely what the user is asking to
  // escape.
  const handleRetry = useCallback(() => {
    setAttempt(a => a + 1);
    void checkStoredAuth();
  }, [checkStoredAuth]);

  // The logo is absolutely centred and the status area is anchored below it,
  // so nothing shifts when the spinner or the notice appears.
  const renderLoader = () => (
    <View style={styles.container} testID="launch-loader">
      <Image
        source={require('../assets/images/househeld-logo-white.png')}
        style={styles.logo}
        resizeMode="contain"
        accessibilityRole="image"
        accessibilityLabel="HouseHeld"
      />
      <View style={styles.statusSlot}>
        {showSpinner && !showSlowNotice && (
          <ActivityIndicator size="large" color={Colors.primary} />
        )}
        {showSlowNotice && (
          <View style={styles.slowNotice} accessibilityLiveRegion="polite">
            <Text variant="body" color={Colors.textSecondary} style={styles.slowText}>
              Still connecting…
            </Text>
            <Text variant="caption" color={Colors.textTertiary} style={styles.slowText}>
              Check your connection and try again.
            </Text>
            <Button title="Retry" onPress={handleRetry} />
          </View>
        )}
      </View>
    </View>
  );

  if (loading) {
    return renderLoader();
  }

  if (isAuthenticated) {
    // Defensive: if checkStoredAuth set isAuthenticated=true but the profile
    // store hasn't been hydrated yet on this render, show the loader rather
    // than routing on stale/null data. The next render will catch the
    // populated state.
    if (!household) {
      return renderLoader();
    }
    // Route through the same gate as add-members / vpc-complete / login so a
    // user who reloads at root URL `/` mid-onboarding lands back in the flow
    // instead of skipping into /profile-select with onboarding incomplete.
    //
    // Note: shouldStampCompletion's API call can't be awaited inside a render
    // path. We don't stamp here. Adult-only households still get routed to
    // profile-select correctly via the gate; the next imperative entry point
    // (add-members, vpc-complete, login) handles stamping. If somehow a user
    // reaches `/` without ever passing through an imperative path, the gate
    // simply re-evaluates on next entry — no data loss.
    const gate = nextRouteAfterAuth(household, profiles);
    return <Redirect href={gate.href as Href} />;
  }

  // Phase 3 default: new visitors land on the setup-first welcome
  // screen. /(setup)/_layout's hydrate() handles resuming a previously
  // stored session UUID transparently, so this single redirect covers
  // both "fresh visitor" and "returning mid-setup" cases. Existing
  // users reach /(auth)/login via the login link on welcome.
  return <Redirect href="/(setup)/welcome" />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    // Splash parity — see Colors.splashBackground.
    backgroundColor: Colors.splashBackground,
  },
  logo: {
    width: SPLASH_LOGO_SIZE,
    height: SPLASH_LOGO_SIZE,
    tintColor: Colors.textPrimary,
  },
  statusSlot: {
    position: 'absolute',
    bottom: Spacing.xl * 2,
    left: Spacing.lg,
    right: Spacing.lg,
    alignItems: 'center',
  },
  slowNotice: {
    alignItems: 'center',
    gap: Spacing.sm,
  },
  slowText: {
    textAlign: 'center',
  },
});
