import { Stack } from 'expo-router';

export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="login" />
      <Stack.Screen name="register" />
      <Stack.Screen name="setup-household" />
      <Stack.Screen name="you-first" />
      <Stack.Screen name="add-members" />
    </Stack>
  );
}
