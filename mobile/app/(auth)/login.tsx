import React, { useState } from 'react';
import {
  View,
  Image,
  StyleSheet,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';

import { Colors, Spacing, BorderRadius } from '../../src/constants';
import { Avatar, Button, Text, TextInput, Toast } from '../../src/components/ui';
import { useAuthStore, useProfileStore } from '../../src/stores';
import * as auth from '../../src/services/auth';
import { nextRouteAfterAuth } from '../../src/utils/onboardingGate';

const DEMO_EMAIL = 'bryson@demo.household';
const DEMO_PASSWORD = 'demoPassword123';

// Matches the backend seed (seed_demo --reset). Names + colors must stay in sync.
const DEMO_PROFILE_BUTTONS: {
  name: string;
  role: 'admin' | 'member';
  avatarColor: string;
}[] = [
  { name: 'Mom', role: 'admin', avatarColor: Colors.accent },
  { name: 'Dad', role: 'admin', avatarColor: Colors.primary },
  { name: 'Emma', role: 'member', avatarColor: Colors.secondary },
  { name: 'Jack', role: 'member', avatarColor: Colors.primaryLight },
  { name: 'Lily', role: 'member', avatarColor: Colors.badgeUncommon },
];

export default function Login() {
  const router = useRouter();
  const login = useAuthStore(s => s.login);
  const setActiveProfile = useProfileStore(s => s.setActiveProfile);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [resetToastVisible, setResetToastVisible] = useState(false);

  const handleResetDemo = async () => {
    setResettingDemo(true);
    setApiError(null);
    try {
      // Unauthed endpoint — uses BASE_URL without axios interceptor auth header
      const base =
        (typeof process !== 'undefined' && process.env.EXPO_PUBLIC_API_URL) ||
        'http://localhost:8003';
      const resp = await fetch(`${base}/api/demo/reset/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (!resp.ok) {
        const text = await resp.text();
        setApiError(`Reset failed: ${text.slice(0, 200)}`);
      } else {
        // Show success toast briefly, then remount the login screen so any
        // local component state from this session is cleared. Stores reload
        // from the freshly-reset backend on the next demo-login tap.
        setResetToastVisible(true);
        setTimeout(() => {
          router.replace('/(auth)/login' as Href);
        }, 500);
      }
    } catch (err) {
      setApiError(`Reset failed: ${String(err)}`);
    } finally {
      setResettingDemo(false);
    }
  };

  const handleDemoLogin = async (profileName: string) => {
    setSubmitting(true);
    setApiError(null);
    try {
      await login(DEMO_EMAIL, DEMO_PASSWORD);
      const { profiles } = useProfileStore.getState();
      const target = profiles.find(p => p.name === profileName);
      if (!target) {
        router.replace('/(app)' as Href);
        return;
      }
      // Under-13 + not verified → route through COPPA consent before entering.
      if (needsVPC(target)) {
        const query = new URLSearchParams({
          child_ids: target.id,
          child_names: target.name,
        }).toString();
        router.replace(`/(auth)/direct-notice?${query}` as Href);
        return;
      }
      setActiveProfile(target);
      router.replace('/(app)' as Href);
    } catch {
      setApiError('Demo login failed. Is the backend running?');
    } finally {
      setSubmitting(false);
    }
  };

  const needsVPC = (p: { role: string; dateOfBirth: string; coppaVerificationMethod?: string }) => {
    if (p.role === 'admin') return false;
    if (!p.dateOfBirth) return false;
    const dob = new Date(p.dateOfBirth);
    if (Number.isNaN(dob.getTime())) return false;
    const now = new Date();
    let age = now.getFullYear() - dob.getFullYear();
    const monthDiff = now.getMonth() - dob.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < dob.getDate())) age--;
    const verified = p.coppaVerificationMethod && p.coppaVerificationMethod !== 'none';
    return age < 13 && !verified;
  };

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

          <View style={styles.demoDivider}>
            <View style={styles.demoLine} />
            <Text variant="caption" color={Colors.textTertiary} style={styles.demoDividerText}>
              or quick demo login
            </Text>
            <View style={styles.demoLine} />
          </View>

          <View style={styles.demoRow}>
            {DEMO_PROFILE_BUTTONS.map(profile => (
              <Pressable
                key={profile.name}
                onPress={() => handleDemoLogin(profile.name)}
                disabled={submitting}
                style={[styles.demoButton, submitting && styles.demoButtonDisabled]}
                accessibilityRole="button"
                accessibilityLabel={`Log in as ${profile.name}`}
              >
                <Avatar name={profile.name} size="md" backgroundColor={profile.avatarColor} />
                <Text variant="bodySmall" weight="medium" style={styles.demoName}>
                  {profile.name}
                </Text>
                <Text variant="caption" color={Colors.textTertiary}>
                  {profile.role === 'admin' ? 'Parent' : 'Child'}
                </Text>
              </Pressable>
            ))}
          </View>

          {apiError ? (
            <Text variant="bodySmall" color={Colors.error} style={styles.resetError}>
              {apiError}
            </Text>
          ) : null}

          <View style={styles.resetWrapper}>
            <Button
              title={resettingDemo ? 'Resetting demo…' : 'Reset Demo Data'}
              onPress={handleResetDemo}
              variant="secondary"
              disabled={resettingDemo}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      <Toast
        message="Demo data reset ✓"
        type="success"
        visible={resetToastVisible}
        onHide={() => setResetToastVisible(false)}
      />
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
  demoDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginTop: Spacing.lg,
    marginBottom: Spacing.md,
  },
  demoLine: {
    flex: 1,
    height: 1,
    backgroundColor: Colors.border,
  },
  demoDividerText: {
    paddingHorizontal: Spacing.sm,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  demoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    gap: Spacing.xs,
  },
  demoButton: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    gap: Spacing.xs,
  },
  demoName: {
    marginTop: Spacing.xs,
  },
  demoButtonDisabled: {
    opacity: 0.5,
  },
  resetWrapper: {
    alignSelf: 'center',
    marginTop: Spacing.md,
    borderRadius: BorderRadius.circle,
  },
  apiError: {
    marginTop: Spacing.sm,
    textAlign: 'center',
  },
  resetError: {
    marginTop: Spacing.md,
    textAlign: 'center',
  },
});
