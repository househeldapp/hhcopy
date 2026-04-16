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
import { mockProfiles } from '../../src/mocks';
import type { Profile } from '../../src/types';

export default function Login() {
  const router = useRouter();
  const login = useAuthStore(s => s.login);
  const loadMockData = useProfileStore(s => s.loadMockData);
  const setActiveProfile = useProfileStore(s => s.setActiveProfile);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [attempted, setAttempted] = useState(false);

  const handleDemoLogin = (profile: (typeof mockProfiles)[number]) => {
    login(`${profile.name.toLowerCase()}@demo.household`, 'demo');
    loadMockData();
    setActiveProfile(profile as Profile);
    router.replace('/(app)' as Href);
  };

  const emailError =
    attempted && !/\S+@\S+\.\S+/.test(email) ? 'Please enter a valid email' : undefined;

  const passwordError = attempted && password.length === 0 ? 'Password is required' : undefined;

  const handleLogin = () => {
    setAttempted(true);

    const isEmailValid = /\S+@\S+\.\S+/.test(email);
    const isPasswordValid = password.length > 0;

    if (isEmailValid && isPasswordValid) {
      login(email, password);
      router.replace('/profile-select' as Href);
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

          <View style={styles.buttonWrapper}>
            <Button title="Log In" onPress={handleLogin} variant="primary" fullWidth />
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
            {mockProfiles.map(profile => {
              const initial = profile.name.charAt(0).toUpperCase();
              return (
                <Pressable
                  key={profile.id}
                  onPress={() => handleDemoLogin(profile)}
                  style={styles.demoButton}
                >
                  <View
                    style={[styles.demoAvatar, { backgroundColor: profile.avatarColor }]}
                  >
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
});
