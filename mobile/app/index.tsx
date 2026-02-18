import { Redirect } from 'expo-router';

export default function Index() {
  // This will redirect to the auth flow or tabs based on authentication state
  // For now, redirect to auth - will be updated with actual auth logic
  return <Redirect href="/(auth)/login" />;
}
