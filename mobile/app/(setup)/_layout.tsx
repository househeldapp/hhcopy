/**
 * Setup-first onboarding route group (Phase 3).
 *
 * No auth gate — the whole point is to serve visitors before a User
 * exists. The root layout (mobile/app/_layout.tsx) routes
 * unauthenticated traffic here; authenticated users never see these
 * screens.
 *
 * The store hydrate() runs once on mount so a returning visitor with
 * a stored UUID picks up where they left off instead of starting
 * fresh. If the stored UUID has expired or been claimed, hydrate()
 * clears it silently and the visitor starts at /welcome again.
 */

import { useEffect } from 'react';
import { Stack } from 'expo-router';

import { useSetupStore } from '../../src/stores';

export default function SetupLayout() {
  const hydrate = useSetupStore(s => s.hydrate);
  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <Stack screenOptions={{ headerShown: false, gestureEnabled: false }}>
      <Stack.Screen name="welcome" />
      <Stack.Screen name="intro" />
      <Stack.Screen name="members" />
      <Stack.Screen name="chores" />
      <Stack.Screen name="rewards" />
      <Stack.Screen name="allowance" />
      <Stack.Screen name="review" />
      <Stack.Screen name="account" />
      <Stack.Screen name="payment" />
      <Stack.Screen name="complete" />
      {/*
        Terminal recovery for a household that has paid but has no admin
        profile (draft lost on reinstall). Reached only from the onboarding
        gate and payment — never part of the forward walk, and deliberately
        has no back affordance: there is nowhere behind it to return to.
      */}
      <Stack.Screen name="recover" />
    </Stack>
  );
}
