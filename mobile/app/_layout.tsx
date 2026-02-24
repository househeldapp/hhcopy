import * as Sentry from '@sentry/react-native';
import { Stack } from 'expo-router';
import { useEffect } from 'react';

import { Config } from '../src/constants/config';

Sentry.init({
  dsn: Config.SENTRY_DSN,
  tracesSampleRate: __DEV__ ? 1.0 : 0.2,
  debug: __DEV__,
  enabled: !__DEV__,
});

function RootLayout() {
  useEffect(() => {
    // Initialize app-level services here
    // - Expo Push Notifications
    // - Check authentication status
  }, []);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="admin" />
    </Stack>
  );
}

export default Sentry.wrap(RootLayout);
