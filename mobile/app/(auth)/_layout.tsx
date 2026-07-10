import { Stack } from 'expo-router';

// Phase 3 cleanup: register / setup-household / you-first / add-members
// were the legacy multi-step signup chain. They're replaced by
// /(setup)/welcome → ... → /(setup)/complete and removed from the repo.
// login is the only signup-flow entry point that survives here.
export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, gestureEnabled: false }}>
      <Stack.Screen name="login" />
      <Stack.Screen name="create-profile" />
      <Stack.Screen name="direct-notice" />
      <Stack.Screen name="vpc-verification" />
      <Stack.Screen name="vpc-complete" />
    </Stack>
  );
}
