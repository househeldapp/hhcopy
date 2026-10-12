import { useEffect, useState } from 'react';
import { View, Image, ActivityIndicator, StyleSheet } from 'react-native';
import { Redirect, Href } from 'expo-router';
import { useAuthStore, useProfileStore } from '../src/stores';
import { Button, Text } from '../src/components/ui';
import { Colors, Spacing } from '../src/constants';
import { useFirstSessionUpdate, useOfflineHydrationRecovery } from '../src/hooks';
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
// OFFLINE HOLD — the third terminal state. Hydration used to have two outcomes
// (authenticated → gate, anything else → welcome), so an offline cold start
// showed a logged-in user "Get Started", whose CTA opens a fresh signup draft on
// top of a perfectly good session. authStore.hydrationOffline marks the case
// where NO server answered and a credential is stored: there is a session, we
// just couldn't confirm it, so `/` holds instead of routing.
//
// The held frame stays splash-parity — same background, same logo geometry as
// the loader — because it is still "starting", not an error. No red, no banner,
// no icon.
//
// It must never be a dead end: the escape CTA below clears the hold, which drops
// `/` through to its existing welcome redirect. A held screen whose only exit is
// force-quit is worse than the gap being fixed (see the forced-PIN modal trap).
const SPINNER_DELAY_MS = 700;
const REASSURANCE_DELAY_MS = 9_000;

// OPTION C — the fourth outcome. With no account, `/` holds this same frame
// while useFirstSessionUpdate checks for, downloads and applies a published
// OTA, so a brand-new user's first session runs the latest bundle rather than
// the one compiled into the binary (src/services/firstSessionUpdate.ts has the
// why and the invariants). Same progressive disclosure as hydration: logo
// only, then the spinner, then one calm line. The hold is bounded by
// FIRST_SESSION_UPDATE_DEADLINE_MS, so it always ends at the welcome screen.
const UPDATE_LINE_DELAY_MS = 2_500;

// Matches the native splash imageView: 100pt, centred, aspect-fit.
const SPLASH_LOGO_SIZE = 100;

export default function Index() {
  const { isAuthenticated, loading, checkStoredAuth } = useAuthStore();
  const household = useProfileStore(s => s.household);
  const profiles = useProfileStore(s => s.profiles);
  const hydrationStartedAt = useAuthStore(s => s.hydrationStartedAt);
  const hydrationOffline = useAuthStore(s => s.hydrationOffline);
  const [showSpinner, setShowSpinner] = useState(false);
  const [showReassurance, setShowReassurance] = useState(false);
  // Backoff + re-foreground recovery, so the hold resolves in place instead of
  // parking the user until they relaunch. Inert unless hydrationOffline is set.
  const { retrying, exhausted, retryNow } = useOfflineHydrationRecovery();
  // ★ Eligible only once hydration has FINISHED and found no account, and never
  // during the offline hold — a stored credential means an account exists.
  const updatePending = useFirstSessionUpdate(!loading && !isAuthenticated && !hydrationOffline);
  const [showUpdateSpinner, setShowUpdateSpinner] = useState(false);
  const [showUpdateLine, setShowUpdateLine] = useState(false);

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

  useEffect(() => {
    setShowUpdateSpinner(false);
    setShowUpdateLine(false);
    if (!updatePending) return;
    const spinnerTimer = setTimeout(() => setShowUpdateSpinner(true), SPINNER_DELAY_MS);
    const lineTimer = setTimeout(() => setShowUpdateLine(true), UPDATE_LINE_DELAY_MS);
    return () => {
      clearTimeout(spinnerTimer);
      clearTimeout(lineTimer);
    };
  }, [updatePending]);

  // The logo is absolutely centred and the status area is anchored below it,
  // so nothing shifts when the spinner or the line appears.
  const renderLoader = (
    spinner: boolean = showSpinner,
    line: string | null = showReassurance ? 'Signing you in…' : null,
    testID: string = 'launch-loader'
  ) => (
    <View style={styles.container} testID={testID}>
      <Image
        source={require('../assets/images/househeld-logo-white.png')}
        style={styles.logo}
        resizeMode="contain"
        accessibilityRole="image"
        accessibilityLabel="HouseHeld"
      />
      <View style={styles.statusSlot}>
        {/* The spinner STAYS while the line shows — the work is still in
            flight, and hiding it made a live launch look stalled. Tinted
            splashForeground: Colors.primary IS the splash background, so the
            old tint rendered a 1.00:1 invisible spinner on the blue frame. */}
        {spinner && <ActivityIndicator size="large" color={Colors.splashForeground} />}
        {line && (
          <Text
            variant="caption"
            color={Colors.splashForeground}
            style={styles.reassuranceText}
            accessibilityLiveRegion="polite"
          >
            {line}
          </Text>
        )}
      </View>
    </View>
  );

  // Same frame as the loader — only the status area below the logo differs, so
  // the transition from "starting" to "held" moves nothing on screen.
  const renderOfflineHold = () => (
    <View style={styles.container} testID="launch-offline-hold">
      <Image
        source={require('../assets/images/househeld-logo-white.png')}
        style={styles.logo}
        resizeMode="contain"
        accessibilityRole="image"
        accessibilityLabel="HouseHeld"
      />
      <View style={styles.statusSlot}>
        <Text
          variant="caption"
          color={Colors.splashForeground}
          style={styles.reassuranceText}
          accessibilityLiveRegion="polite"
        >
          No connection — we&apos;ll sign you back in when you&apos;re online.
        </Text>
        {/* Manual retry appears only once the automatic backoff is spent:
            offering it while an attempt is already scheduled would invite a tap
            that changes nothing. It routes through the same checkStoredAuth as
            the automatic attempts — never a force path. */}
        {exhausted && (
          <Button title="Try again" variant="secondary" loading={retrying} onPress={retryNow} />
        )}
        {/* The escape. Dismissing the hold falls through to the welcome
            redirect below; tokens are untouched, so a later online launch still
            signs this session straight back in. */}
        <Button
          title="Set up a new household"
          variant="ghost"
          onPress={useAuthStore.getState().dismissOfflineHold}
        />
      </View>
    </View>
  );

  // Ordered ahead of `loading` on purpose: a recovery attempt sets loading true
  // again, and falling back to the loader mid-retry would flicker the held frame
  // away and back. `!isAuthenticated` keeps a mid-session blip (which leaves the
  // session intact) from ever showing the hold to a signed-in user.
  if (hydrationOffline && !isAuthenticated) {
    return renderOfflineHold();
  }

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
    // Route through the same gate as login so a
    // user who reloads at root URL `/` mid-onboarding lands back in the flow
    // instead of skipping into /profile-select with onboarding incomplete.
    //
    // Note: shouldStampCompletion's API call can't be awaited inside a render
    // path. We don't stamp here. Adult-only households still get routed to
    // profile-select correctly via the gate; the next imperative entry point
    // (login, setup completion) handles stamping. If somehow a user
    // reaches `/` without ever passing through an imperative path, the gate
    // simply re-evaluates on next entry — no data loss.
    const gate = nextRouteAfterAuth(household, profiles);
    return <Redirect href={gate.href as Href} />;
  }

  if (updatePending) {
    return renderLoader(
      showUpdateSpinner,
      showUpdateLine ? 'Getting the latest version…' : null,
      'launch-update-check'
    );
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
    // The source asset is already a white mark; this tint keeps it explicit
    // and pinned to the same token as the rest of the launch frame. It used
    // to be textPrimary — a dark tint that only made sense on a white
    // background and would read as near-black on the blue frame.
    tintColor: Colors.splashForeground,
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
