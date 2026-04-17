import React, { useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Colors, Typography, Spacing } from '../../src/constants';
import { Button, TextInput } from '../../src/components/ui';
import { useAuthStore, useProfileStore } from '../../src/stores';

const DEMO_EMAIL = 'bryson@demo.household';
const DEMO_PASSWORD = 'demoPassword123';

// Matches the backend seed (seed_demo --reset). Names + colors must stay in sync.
const DEMO_PROFILE_BUTTONS: {
  name: string;
  role: 'admin' | 'member';
  avatarColor: string;
}[] = [
  { name: 'Mom', role: 'admin', avatarColor: '#eb2563' },
  { name: 'Dad', role: 'admin', avatarColor: '#2563EB' },
  { name: 'Emma', role: 'member', avatarColor: '#ebad25' },
  { name: 'Jack', role: 'member', avatarColor: '#6b95f1' },
  { name: 'Lily', role: 'member', avatarColor: '#25eb4a' },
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
          profile_id: target.id,
          name: target.name,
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
      router.replace('/profile-select' as Href);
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

          <Text style={styles.heading}>Welcome Back</Text>
          <Text style={styles.subtitle}>Sign in to your family account</Text>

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

          {apiError ? <Text style={styles.apiError}>{apiError}</Text> : null}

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
            <Text style={styles.footerText}>Don&apos;t have an account? </Text>
            <Pressable onPress={() => router.push('/(auth)/register' as Href)}>
              <Text style={styles.footerLink}>Sign Up</Text>
            </Pressable>
          </View>

          <View style={styles.demoDivider}>
            <View style={styles.demoLine} />
            <Text style={styles.demoDividerText}>or quick demo login</Text>
            <View style={styles.demoLine} />
          </View>

          <View style={styles.demoRow}>
            {DEMO_PROFILE_BUTTONS.map(profile => {
              const initial = profile.name.charAt(0).toUpperCase();
              return (
                <Pressable
                  key={profile.name}
                  onPress={() => handleDemoLogin(profile.name)}
                  disabled={submitting}
                  style={[styles.demoButton, submitting && styles.demoButtonDisabled]}
                >
                  <View style={[styles.demoAvatar, { backgroundColor: profile.avatarColor }]}>
                    <Text style={styles.demoAvatarInitial}>{initial}</Text>
                  </View>
                  <Text style={styles.demoName}>{profile.name}</Text>
                  <Text style={styles.demoRole}>
                    {profile.role === 'admin' ? 'Parent' : 'Child'}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            onPress={handleResetDemo}
            disabled={resettingDemo}
            style={[styles.resetDemo, resettingDemo && styles.resetDemoDisabled]}
          >
            <Text style={styles.resetDemoText}>
              {resettingDemo ? 'Resetting demo…' : 'Reset Demo Data'}
            </Text>
          </Pressable>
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
  heading: {
    ...Typography.h1,
    color: Colors.textPrimary,
    textAlign: 'center',
    marginTop: Spacing.md,
  },
  subtitle: {
    ...Typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
  formGap: {
    height: 32,
  },
  inputGap: {
    height: 12,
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
  footerText: {
    ...Typography.body,
    color: Colors.textSecondary,
  },
  footerLink: {
    ...Typography.body,
    color: Colors.primary,
    fontFamily: Typography.fontFamily.bold,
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
    ...Typography.caption,
    color: Colors.textTertiary,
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
  },
  demoAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  demoAvatarInitial: {
    ...Typography.h2,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.bold,
  },
  demoName: {
    ...Typography.bodySmall,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.medium,
  },
  demoRole: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
  demoButtonDisabled: {
    opacity: 0.5,
  },
  resetDemo: {
    marginTop: Spacing.md,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.md,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.border,
    alignSelf: 'center',
  },
  resetDemoDisabled: {
    opacity: 0.5,
  },
  resetDemoText: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  apiError: {
    ...Typography.bodySmall,
    color: Colors.error,
    marginTop: Spacing.sm,
    textAlign: 'center',
  },
});
