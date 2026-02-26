import React, { useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  SafeAreaView,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  Pressable,
} from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Colors, Typography, Spacing } from '../../src/constants';
import { Button, TextInput } from '../../src/components/ui';
import { useAuthStore } from '../../src/stores';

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
  const register = useAuthStore((s) => s.register);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [attempted, setAttempted] = useState(false);

  const emailError =
    attempted && !/\S+@\S+\.\S+/.test(email)
      ? 'Please enter a valid email'
      : undefined;

  const passwordError =
    attempted && password.length < 12
      ? 'Password must be at least 12 characters'
      : undefined;

  const confirmPasswordError =
    attempted && confirmPassword !== password
      ? 'Passwords do not match'
      : undefined;

  const strength = getPasswordStrength(password);

  const handleRegister = () => {
    setAttempted(true);

    const isEmailValid = /\S+@\S+\.\S+/.test(email);
    const isPasswordValid = password.length >= 12;
    const isConfirmValid = confirmPassword === password;

    if (isEmailValid && isPasswordValid && isConfirmValid) {
      register(email, password);
      router.push('/(auth)/setup-household' as Href);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <Image
            source={require('../../assets/images/househeld-logo.png')}
            style={styles.logo}
            resizeMode="contain"
          />

          <Text style={styles.heading}>Create Account</Text>
          <Text style={styles.subtitle}>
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
              <Text style={[styles.strengthLabel, { color: strength.color }]}>
                {strength.label}
              </Text>
            ) : null}
            <Text style={styles.hintText}>Minimum 12 characters</Text>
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
              title="Create Account"
              onPress={handleRegister}
              variant="primary"
              fullWidth
            />
          </View>

          <View style={styles.footerRow}>
            <Text style={styles.footerText}>Already have an account? </Text>
            <Pressable onPress={() => router.push('/(auth)/login' as Href)}>
              <Text style={styles.footerLink}>Log In</Text>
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
  strengthContainer: {
    width: '100%',
    marginTop: 8,
  },
  strengthBarBackground: {
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    width: '100%',
    overflow: 'hidden',
  },
  strengthBarFill: {
    height: 4,
    borderRadius: 2,
  },
  strengthLabel: {
    ...Typography.bodySmall,
    marginTop: 4,
  },
  hintText: {
    ...Typography.caption,
    color: Colors.textTertiary,
    marginTop: 2,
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
});
