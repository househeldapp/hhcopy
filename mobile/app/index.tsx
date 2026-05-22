import { useEffect } from 'react';
import { View, Image, ActivityIndicator, StyleSheet } from 'react-native';
import { Redirect, Href } from 'expo-router';
import { useAuthStore, useProfileStore } from '../src/stores';
import { Colors } from '../src/constants';
import { nextRouteAfterAuth } from '../src/utils/onboardingGate';

export default function Index() {
  const { isAuthenticated, loading, checkStoredAuth } = useAuthStore();
  const household = useProfileStore(s => s.household);
  const profiles = useProfileStore(s => s.profiles);

  useEffect(() => {
    checkStoredAuth();
  }, []);

  const renderLoader = () => (
    <View style={styles.container}>
      <Image
        source={require('../assets/images/househeld-logo-white.png')}
        style={styles.logo}
        resizeMode="contain"
      />
      <ActivityIndicator size="large" color={Colors.primary} style={styles.loader} />
    </View>
  );

  if (loading) {
    return renderLoader();
  }

  if (isAuthenticated) {
    // Defensive: if checkStoredAuth set isAuthenticated=true but the profile
    // store hasn't been hydrated yet on this render, show the loader rather
    // than routing on stale/null data. The next render will catch the
    // populated state.
    if (!household) {
      return renderLoader();
    }
    // Route through the same gate as add-members / vpc-complete / login so a
    // user who reloads at root URL `/` mid-onboarding lands back in the flow
    // instead of skipping into /profile-select with onboarding incomplete.
    //
    // Note: shouldStampCompletion's API call can't be awaited inside a render
    // path. We don't stamp here. Adult-only households still get routed to
    // profile-select correctly via the gate; the next imperative entry point
    // (add-members, vpc-complete, login) handles stamping. If somehow a user
    // reaches `/` without ever passing through an imperative path, the gate
    // simply re-evaluates on next entry — no data loss.
    const gate = nextRouteAfterAuth(household, profiles);
    return <Redirect href={gate.href as Href} />;
  }

  // Phase 3 default: new visitors land on the setup-first welcome
  // screen. /(setup)/_layout's hydrate() handles resuming a previously
  // stored session UUID transparently, so this single redirect covers
  // both "fresh visitor" and "returning mid-setup" cases. Existing
  // users reach /(auth)/login via the login link on welcome.
  return <Redirect href="/(setup)/welcome" />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
  },
  logo: {
    width: 120,
    height: 120,
    tintColor: Colors.textPrimary,
  },
  loader: {
    marginTop: 24,
  },
});
