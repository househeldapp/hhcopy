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
import { Button, Text, TextInput } from '../../src/components/ui';
import { pendingRegistration } from '../../src/services/pendingRegistration';
import * as auth from '../../src/services/auth';
import { apiErrorAlert } from '../../src/utils/apiErrorAlert';

function getPasswordStrength(password: string) {
  const len = password.length;
  if (len === 0) {
    return { label: '', color: Colors.border, widthFraction: 0 };
  }
  if (len < 12) {
    return {
      label: 'Weak',
      color: Colors.error,
      widthFraction: Math.min(len / 12, 1),
    };
  }
  if (len <= 16) {
    return { label: 'Good', color: Colors.warning, widthFraction: 0.7 };
  }
  return { label: 'Strong', color: Colors.success, widthFraction: 1 };
}

export default function Register() {
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const emailError =
    attempted && !/\S+@\S+\.\S+/.test(email) ? 'Please enter a valid email' : undefined;

  const passwordError =
    attempted && password.length < 12 ? 'Password must be at least 12 characters' : undefined;

  const confirmPasswordError =
    attempted && confirmPassword !== password ? 'Passwords do not match' : undefined;

  const strength = getPasswordStrength(password);

  const handleRegister = async () => {
    setAttempted(true);

    const isEmailValid = /\S+@\S+\.\S+/.test(email);
    const isPasswordValid = password.length >= 12;
    const isConfirmValid = confirmPassword === password;

    if (!isEmailValid || !isPasswordValid || !isConfirmValid) return;

    // Pre-flight check: catch existing-email collision before the user
    // walks through the rest of onboarding. Backend register still
    // re-validates as defense in depth.
    setSubmitting(true);
    try {
      await auth.checkEmailAvailability(email.trim().toLowerCase());
    } catch (err) {
      apiErrorAlert(err, 'Email check failed');
      setSubmitting(false);
      return;
    }
    pendingRegistration.set({ email, password });
    setSubmitting(false);
    router.push('/(auth)/setup-household' as Href);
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
            Create Account
          </Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.subtitleSpacing}>
            Set up your family&apos;s HouseHeld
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
            placeholder="Create a password"
            secureTextEntry
            error={passwordError}
          />

          {/* Password strength indicator */}
          <View style={styles.strengthContainer}>
            <View style={styles.strengthBarBackground}>
              <View
                style={[
                  styles.strengthBarFill,
                  {
                    backgroundColor: strength.color,
                    width: `${strength.widthFraction * 100}%`,
                  },
                ]}
              />
            </View>
            {strength.label ? (
              <Text variant="bodySmall" color={strength.color} style={styles.strengthLabel}>
                {strength.label}
              </Text>
            ) : null}
            <Text variant="caption" color={Colors.textTertiary} style={styles.hintText}>
              Minimum 12 characters
            </Text>
          </View>

          <View style={styles.inputGap} />

          <TextInput
            label="Confirm Password"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            placeholder="Re-enter your password"
            secureTextEntry
            error={confirmPasswordError}
          />

          <View style={styles.buttonWrapper}>
            <Button
              title={submitting ? 'Checking…' : 'Create Account'}
              onPress={handleRegister}
              disabled={submitting}
              variant="primary"
              fullWidth
            />
          </View>

          <View style={styles.footerRow}>
            <Text variant="body" color={Colors.textSecondary}>
              Already have an account?{' '}
            </Text>
            <Pressable
              onPress={() => router.push('/(auth)/login' as Href)}
              accessibilityRole="button"
            >
              <Text variant="body" weight="bold" color={Colors.primary}>
                Log In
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
    width: 80,
    height: 80,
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
  strengthContainer: {
    width: '100%',
    marginTop: Spacing.xs,
  },
  strengthBarBackground: {
    height: 4,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.border,
    width: '100%',
    overflow: 'hidden',
  },
  strengthBarFill: {
    height: 4,
    borderRadius: BorderRadius.sm,
  },
  strengthLabel: {
    marginTop: 4,
  },
  hintText: {
    marginTop: 2,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: Spacing.md,
  },
});
