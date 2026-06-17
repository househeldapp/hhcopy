import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as Sentry from '@sentry/react-native';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StripeProviderWrapper } from '../src/components/StripeProviderWrapper';
import { FeedbackButton } from '../src/components/FeedbackButton';
import { AdminPinPrompt } from '../src/components/AdminPinPrompt';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { GlobalToast } from '../src/components/GlobalToast';
import { KeyboardDoneBar } from '../src/components/ui';
import { useAuthStore } from '../src/stores';
import { scrubSentryEvent } from '../src/utils/sentryScrub';
import {
  useFonts,
  Nunito_400Regular,
  Nunito_500Medium,
  Nunito_600SemiBold,
  Nunito_700Bold,
  Nunito_800ExtraBold,
} from '@expo-google-fonts/nunito';

// Only initialize Sentry if a real DSN is configured. Placeholder values
// (the "https://...@sentry.io/..." stub in .env) would throw on init.
const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN;
if (sentryDsn && !sentryDsn.includes('...')) {
  Sentry.init({
    dsn: sentryDsn,
    // EXPO_PUBLIC_ENV is set per Vercel deploy environment (development /
    // preview / production). Absence falls back to 'development' so local
    // dev doesn't fill the production Sentry project.
    environment: process.env.EXPO_PUBLIC_ENV ?? 'development',
    release: Constants.expoConfig?.version,
    // PR-PERF-1: 100% tracing in production burns quota + per-transaction
    // instrumentation overhead on every session. Sample prod at 10%; keep
    // full tracing in dev/preview where volume is low and traces are useful.
    tracesSampleRate: process.env.EXPO_PUBLIC_ENV === 'production' ? 0.1 : 1.0,
    sendDefaultPii: false,
    // PII redaction — keep in sync with backend/config/sentry_scrub.py.
    beforeSend: scrubSentryEvent,
    integrations: [Sentry.reactNavigationIntegration({ enableTimeToInitialDisplay: true })],
  });
}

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

function RootLayout() {
  const [fontsLoaded] = useFonts({
    Nunito_400Regular,
    Nunito_500Medium,
    Nunito_600SemiBold,
    Nunito_700Bold,
    Nunito_800ExtraBold,
  });
  const [fontTimeout, setFontTimeout] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setFontTimeout(true), 3000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontTimeout) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontTimeout]);

  // Hydrate auth + profiles from the stored token on every entry point, not
  // just `/`. Otherwise a hard-refresh on `/profile-select` lands with an
  // empty store because `app/index.tsx` never mounts.
  useEffect(() => {
    useAuthStore.getState().checkStoredAuth();
  }, []);

  if (!fontsLoaded && !fontTimeout) {
    return null;
  }

  // Stripe publishable key is fetched from the backend on VPC initiate and
  // cached; this provider only needs any non-empty string at mount time.
  // Pulling from env lets production builds ship with a fixed key.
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
            + FeedbackButton render inside the boundary so they're
            replaced by the fallback if THEY throw too. Sentry.wrap on
            the default export adds telemetry around this whole tree. */}
          <ErrorBoundary>
            <Stack screenOptions={{ headerShown: false }}>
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
            <FeedbackButton />
            {/* Shared keyboard-dismiss bar for text fields on screens.
                PortalSafeModal mounts its own for modal inputs (a root bar
                can't layer over a native modal window). iOS-only; renders
                only while a text field is focused. */}
            <KeyboardDoneBar />
          </ErrorBoundary>
        </StripeProviderWrapper>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

export default Sentry.wrap(RootLayout);
