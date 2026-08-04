import { useEffect, useState } from 'react';
import { View, Image, ActivityIndicator, StyleSheet } from 'react-native';
import { Redirect, Href } from 'expo-router';
import { useAuthStore, useProfileStore } from '../src/stores';
import { Text } from '../src/components/ui';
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
//   - >700ms  → spinner, so a slow launch still looks alive.
//   - >9s     → a calm reassurance line ALONGSIDE the spinner.
//
// Both delays are measured from when HYDRATION started, not from this screen's
// mount: `/` mounts up to a font-gate (1200ms) after the root layout kicks off
// hydration, so a mount-based timer described a window it wasn't timing.
//
// The 9s threshold (was 4s) is the fix for a false alarm this screen created:
// an idle cold start legitimately costs a token rotation plus /auth/me — two
// sequential round trips, TLS setup, and ~5 Keychain ops, which measured 1.8s
// on a good network and comfortably over 4s on a mediocre one (worse while a
// fresh OTA bundle downloads in the background). Alarming inside the normal
// cost of the work made a working launch look broken.
//
// There is deliberately NO Retry button. It cannot work: retrying calls
// ensureFreshAccessToken → refreshAccessToken, which is single-flight and hands
// back the SAME in-flight promise, so the button could only restart these
// timers. A force path that bypassed single-flight would fire a second rotation
// with the same refresh token, and rotate-then-blacklist makes that a genuine
// logout. Both network legs are bounded (30s refresh, 15s /auth/me), so a stuck
// launch always resolves itself — to the app, or to the welcome screen.
const SPINNER_DELAY_MS = 700;
const REASSURANCE_DELAY_MS = 9_000;

// Matches the native splash imageView: 100pt, centred, aspect-fit.
const SPLASH_LOGO_SIZE = 100;

export default function Index() {
  const { isAuthenticated, loading, checkStoredAuth } = useAuthStore();
  const household = useProfileStore(s => s.household);
  const profiles = useProfileStore(s => s.profiles);
  const hydrationStartedAt = useAuthStore(s => s.hydrationStartedAt);
  const [showSpinner, setShowSpinner] = useState(false);
  const [showReassurance, setShowReassurance] = useState(false);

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
    setShowReassurance(false);
    if (!loading) return;
    // Time from when the work began, not from this mount. Falling back to
    // "now" covers a `/` that somehow renders before any hydration ran.
    const elapsed = Date.now() - (hydrationStartedAt ?? Date.now());
    const spinnerTimer = setTimeout(
      () => setShowSpinner(true),
      Math.max(0, SPINNER_DELAY_MS - elapsed)
    );
    const reassuranceTimer = setTimeout(
      () => setShowReassurance(true),
      Math.max(0, REASSURANCE_DELAY_MS - elapsed)
    );
    return () => {
      clearTimeout(spinnerTimer);
      clearTimeout(reassuranceTimer);
    };
  }, [loading, hydrationStartedAt]);

  // The logo is absolutely centred and the status area is anchored below it,
  // so nothing shifts when the spinner or the line appears.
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
        {/* The spinner STAYS while the line shows — the work is still in
            flight, and hiding it made a live launch look stalled. */}
        {showSpinner && <ActivityIndicator size="large" color={Colors.primary} />}
        {showReassurance && (
          <Text
            variant="caption"
            color={Colors.textTertiary}
            style={styles.reassuranceText}
            accessibilityLiveRegion="polite"
          >
            Signing you in…
          </Text>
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
    gap: Spacing.smPlus,
  },
  reassuranceText: {
    textAlign: 'center',
  },
});
