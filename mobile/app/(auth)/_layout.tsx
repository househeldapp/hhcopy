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
      {/* direct-notice stays registered: it is the COPPA disclosure the
          signup attestation checkbox links to. vpc-verification and
          vpc-complete were removed with the $0.50 VPC flow. */}
      <Stack.Screen name="direct-notice" />
    </Stack>
  );
}
