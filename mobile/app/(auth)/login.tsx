import React, { useState } from 'react';
import {
  View,
  Image,
  StyleSheet,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  Pressable,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';

import { Colors, Spacing, PASSWORD_RESET_URL } from '../../src/constants';
import { Button, Text, TextInput } from '../../src/components/ui';
import { useAuthStore, useProfileStore } from '../../src/stores';
import * as auth from '../../src/services/auth';
import { nextRouteAfterAuth } from '../../src/utils/onboardingGate';

export default function Login() {
  const router = useRouter();
  const login = useAuthStore(s => s.login);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const emailError =
    attempted && !/\S+@\S+\.\S+/.test(email) ? 'Please enter a valid email' : undefined;

  const passwordError = attempted && password.length === 0 ? 'Password is required' : undefined;

  const handleLogin = async () => {
    setAttempted(true);
    setApiError(null);

    const isEmailValid = /\S+@\S+\.\S+/.test(email);
    const isPasswordValid = password.length > 0;

    if (!isEmailValid || !isPasswordValid) return;

    setSubmitting(true);
    try {
      await login(email, password);
      // authStore.login hydrates useProfileStore via loadFromApiUser before
      // returning, so household + profiles are populated here. Gate the
      // post-login redirect through the same helper used at the end of the
      // signup chain so users who force-quit mid-onboarding land back in
      // the onboarding flow on next login instead of /profile-select.
      const { household, profiles } = useProfileStore.getState();
      const gate = nextRouteAfterAuth(household, profiles);
      if (gate.shouldStampCompletion) {
        await auth.completeOnboarding().catch(() => {
          // Best-effort — gate re-evaluates correctly on next login if this
          // failed. Do not block navigation.
        });
      }
      router.replace(gate.href);
    } catch {
      setApiError('Invalid email or password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <Image
            source={require('../../assets/images/househeld-logo-white.png')}
            style={styles.logo}
            resizeMode="contain"
          />

          <Text variant="h1" style={styles.headingSpacing}>
            Welcome Back
          </Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.subtitleSpacing}>
            Sign in to your family account
          </Text>

          <View style={styles.formGap} />

          <TextInput
            label="Email"
            value={email}
            onChangeText={setEmail}
            placeholder="your@email.com"
            keyboardType="email-address"
            error={emailError}
          />

          <View style={styles.inputGap} />

          <TextInput
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="Enter your password"
            secureTextEntry
            error={passwordError}
          />

          {/* The only route back in for a parent who has forgotten their
              password: everything else in the app sits behind this screen.
              Opens the browser reset flow served by our own backend — no
              parental gate, because this screen is pre-auth and no profile
              session (child or otherwise) exists yet. Contrast the Privacy /
              Terms links on the Profile tab, which ARE gated because that tab
              is reachable from inside a kid's session. */}
          <View style={styles.forgotRow}>
            <Pressable
              onPress={() => Linking.openURL(PASSWORD_RESET_URL)}
              hitSlop={8}
              accessibilityRole="link"
            >
              <Text variant="bodySmall" color={Colors.primary}>
                Forgot password?
              </Text>
            </Pressable>
          </View>

          {apiError ? (
            <Text variant="bodySmall" color={Colors.error} style={styles.apiError}>
              {apiError}
            </Text>
          ) : null}

          <View style={styles.buttonWrapper}>
            <Button
              title={submitting ? 'Signing in…' : 'Log In'}
              onPress={handleLogin}
              variant="primary"
              fullWidth
              disabled={submitting}
            />
          </View>

          <View style={styles.footerRow}>
            <Text variant="body" color={Colors.textSecondary}>
              Don&apos;t have an account?{' '}
            </Text>
            <Pressable
              onPress={() => router.replace('/(setup)/welcome' as Href)}
              accessibilityRole="button"
            >
              <Text variant="body" weight="bold" color={Colors.primary}>
                Sign Up
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  logo: {
    width: 100,
    height: 100,
    alignSelf: 'center',
    tintColor: Colors.textPrimary,
  },
  headingSpacing: {
    marginTop: Spacing.md,
    textAlign: 'center',
  },
  subtitleSpacing: {
    marginTop: Spacing.xs,
    textAlign: 'center',
  },
  formGap: {
    height: Spacing.lg,
  },
  inputGap: {
    height: Spacing.sm,
  },
  forgotRow: {
    width: '100%',
    alignItems: 'flex-end',
    marginTop: Spacing.xs,
  },
  buttonWrapper: {
    width: '100%',
    marginTop: Spacing.md,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: Spacing.md,
  },
  apiError: {
    marginTop: Spacing.sm,
    textAlign: 'center',
  },
});
