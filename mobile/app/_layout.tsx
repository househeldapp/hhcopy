import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StripeProviderWrapper } from '../src/components/StripeProviderWrapper';
import { AdminPinPrompt } from '../src/components/AdminPinPrompt';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { GlobalToast } from '../src/components/GlobalToast';
import { useAuthStore } from '../src/stores';
import { Colors } from '../src/constants';
import { captureException, initTelemetry, wrapRoot } from '../src/services/telemetry';
import {
  useFonts,
  Nunito_400Regular,
  Nunito_500Medium,
  Nunito_600SemiBold,
  Nunito_700Bold,
  Nunito_800ExtraBold,
} from '@expo-google-fonts/nunito';

// Telemetry (Sentry) init + the fail-closed EXPO_PUBLIC_TELEMETRY_ENABLED
// gate live in src/services/telemetry.ts — the single module allowed to
// touch the SDK. No-op unless the gate is explicitly 'true' AND a real
// DSN is bundled.
initTelemetry();

SplashScreen.preventAutoHideAsync();

// PR-FIX-PUSH: foreground presentation policy. Without a handler,
// expo-notifications shows NOTHING for a push that arrives while the app is
// open — push "looked broken" whenever the app was foregrounded at delivery
// time, even though the server → Expo → APNs pipe was healthy. Banner + list
// + sound matches the backgrounded behavior; no badge (the app doesn't
// manage badge counts anywhere).
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// PERF-COLDSTART: the splash-hold cap. Was 3000ms, which was also the *only*
// release path when font loading failed outright (the error slot below was
// ignored), so a font failure bought a 3s stare at the native splash — which
// is a bare white screen on the shipped binary. Fonts are local bundled
// assets; 1200ms is generous headroom over their real load time, and the
// error slot now releases immediately rather than waiting for this cap.
const FONT_GATE_TIMEOUT_MS = 1200;

function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Nunito_400Regular,
    Nunito_500Medium,
    Nunito_600SemiBold,
    Nunito_700Bold,
    Nunito_800ExtraBold,
  });
  const [fontTimeout, setFontTimeout] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setFontTimeout(true), FONT_GATE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);

  // A font failure must not hold first paint: RN falls back to the system
  // face, which is far better than a white screen. Reported once so a real
  // bundling regression is visible instead of silently costing every launch.
  useEffect(() => {
    if (fontError) {
      captureException(fontError, { level: 'warning', tags: { area: 'startup', step: 'fonts' } });
    }
  }, [fontError]);

  const fontsSettled = fontsLoaded || !!fontError || fontTimeout;

  useEffect(() => {
    if (fontsSettled) {
      // Fire-and-forget with an explicit catch: hideAsync rejects if the
      // splash is already gone, and an unhandled rejection at launch is
      // exactly the kind of noise that buries a real startup error.
      void SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsSettled]);

  // Hydrate auth + profiles from the stored token on every entry point, not
  // just `/`. Otherwise a hard-refresh on `/profile-select` lands with an
  // empty store because `app/index.tsx` never mounts.
  //
  // coalesce: `/` hydrates on mount too, and both mount in the same commit on
  // a cold start — without this the launch fired TWO concurrent /auth/me
  // calls. This root call stays the deliberate one for deep entry points.
  useEffect(() => {
    void useAuthStore.getState().checkStoredAuth({ coalesce: true });
  }, []);

  if (!fontsSettled) {
    return null;
  }

  // This provider only needs any non-empty string at mount time. Nothing in
  // the app uses the native Stripe SDK any more — the $1 signup charge is a
  // link-out to hosted Stripe Checkout, and the PaymentSheet that used to need
  // this went with the $0.50 VPC flow. The provider is left mounted rather
  // than removed because dropping it would mean touching the native dependency
  // and the root tree, which is a binary-level change, not a cleanup.
  const stripePk = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || 'pk_test_placeholder';

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* Phase 3 hotfix 10 Item 2: SafeAreaProvider was missing from
          the React tree entirely. SafeAreaView from
          react-native-safe-area-context falls back to bare measurement
          without a provider, which is unreliable on first render +
          inside RNModal native windows. Mount once at app root so all
          screens (setup, app, admin) get correct insets immediately.
          PortalSafeModal mounts its own nested provider inside the
          modal native window — context can't cross that boundary. */}
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <StripeProviderWrapper
          publishableKey={stripePk}
          merchantIdentifier="merchant.com.househeld.app"
        >
          {/* ErrorBoundary wraps the full screen tree so render-time
            throws inside any screen surface a recoverable fallback
            instead of a blank/red-screen. AdminPinPrompt + GlobalToast
            render inside the boundary so they're replaced by the
            fallback if THEY throw too. wrapRoot on the default export
            adds telemetry around this whole tree. */}
          <ErrorBoundary>
            {/* contentStyle: without it every screen card defaults to white,
              so the <Redirect> hop out of `/` flashed a white frame between
              the launch loader and the destination screen painting. Pinning
              the app background makes the handoff invisible. */}
            <Stack
              screenOptions={{
                headerShown: false,
                gestureEnabled: false,
                contentStyle: { backgroundColor: Colors.background },
              }}
            >
              <Stack.Screen name="index" />
              <Stack.Screen name="(setup)" />
              <Stack.Screen name="(auth)" />
              <Stack.Screen name="profile-select" />
              <Stack.Screen name="(app)" />
              <Stack.Screen name="(admin)" />
            </Stack>
            <AdminPinPrompt />
            {/* Global toast bridge — non-blocking success confirmations
              from any screen, including post-navigation flows where a
              local <Toast> would unmount before being seen. */}
            <GlobalToast />
          </ErrorBoundary>
        </StripeProviderWrapper>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

export default wrapRoot(RootLayout);
