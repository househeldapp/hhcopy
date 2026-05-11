import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as Sentry from '@sentry/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StripeProviderWrapper } from '../src/components/StripeProviderWrapper';
import { FeedbackButton } from '../src/components/FeedbackButton';
import { AdminPinPrompt } from '../src/components/AdminPinPrompt';
import { useAuthStore } from '../src/stores';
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
    tracesSampleRate: 1.0,
    sendDefaultPii: false,
  });
}

SplashScreen.preventAutoHideAsync();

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
      <StatusBar style="dark" />
      <StripeProviderWrapper
        publishableKey={stripePk}
        merchantIdentifier="merchant.com.househeld.app"
      >
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="profile-select" />
          <Stack.Screen name="(app)" />
          <Stack.Screen name="(admin)" />
        </Stack>
        {/* Renders only when the axios interceptor needs a fresh admin
            context token. Mounted at root so it stacks above any
            screen-level modal (e.g. approve confirm dialog). */}
        <AdminPinPrompt />
        <FeedbackButton />
      </StripeProviderWrapper>
    </GestureHandlerRootView>
  );
}

export default Sentry.wrap(RootLayout);
