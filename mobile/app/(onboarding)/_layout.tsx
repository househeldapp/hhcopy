import { Stack } from 'expo-router';

export default function OnboardingLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="chores" />
      <Stack.Screen name="rewards" />
      <Stack.Screen name="allowance" />
    </Stack>
  );
}
