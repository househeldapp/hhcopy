import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as Sentry from '@sentry/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StripeProviderWrapper } from '../src/components/StripeProviderWrapper';
import { FeedbackButton } from '../src/components/FeedbackButton';
import { useAuthStore } from '../src/stores';
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';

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
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded]);

  // Hydrate auth + profiles from the stored token on every entry point, not
  // just `/`. Otherwise a hard-refresh on `/profile-select` lands with an
  // empty store because `app/index.tsx` never mounts.
  useEffect(() => {
    useAuthStore.getState().checkStoredAuth();
  }, []);

  if (!fontsLoaded) {
    return null;
  }

  // Stripe publishable key is fetched from the backend on VPC initiate and
  // cached; this provider only needs any non-empty string at mount time.
  // Pulling from env lets production builds ship with a fixed key.
  const stripePk =
    process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || 'pk_test_placeholder';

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
        <FeedbackButton />
      </StripeProviderWrapper>
    </GestureHandlerRootView>
  );
}

export default Sentry.wrap(RootLayout);
