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
import { useNavigation, useRouter, Href } from 'expo-router';
import { CommonActions } from '@react-navigation/native';

import { Colors, Spacing } from '../../src/constants';
import { PASSWORD_RESET_URL_FOR_BUILD } from '../../src/utils/passwordResetUrl';
import { Button, Text, TextInput } from '../../src/components/ui';
import { useAuthStore, useProfileStore } from '../../src/stores';
import * as auth from '../../src/services/auth';
import { nextRouteAfterAuth } from '../../src/utils/onboardingGate';
import { loginErrorMessage } from '../../src/utils/loginError';
import { useKeyboardHeight } from '../../src/hooks';

export default function Login() {
  const router = useRouter();
  const navigation = useNavigation();
  const login = useAuthStore(s => s.login);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  // ANDROID KEYBOARD INSET — this screen only. Under Android's enforced
  // edge-to-edge (targetSdk 36) the window no longer resizes for the IME, so
  // `adjustResize` and the KeyboardAvoidingView below are both no-ops there
  // and the keyboard simply covers the form.
  //
  // This screen is the barrier case rather than a polish case because it is
  // the one that cannot be scrolled out of: `scrollContent` is
  // `{ flexGrow: 1, justifyContent: 'center' }`, so with content shorter than
  // the viewport the container is sized to EXACTLY the viewport — contentSize
  // == viewport, nothing overflows, and the ScrollView does not scroll at all.
  // Signup and setup/members have long top-anchored content and can be
  // scrolled, so they are deliberately left alone.
  //
  // Padding the content by the keyboard height makes the content exceed the
  // viewport, which is the only thing that restores scrolling. `flex-start`
  // goes with it: `justifyContent: 'center'` splits the overflow above AND
  // below the container, and the part above the origin cannot be scrolled to.
  //
  // ★ Android only. iOS lifts the form through KeyboardAvoidingView
  // behavior="padding" already; applying this there too would double-count.
  const keyboardHeight = useKeyboardHeight();
  const androidKeyboardInset = Platform.OS === 'android' ? keyboardHeight : 0;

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
      // The catch is scoped to the authentication call ALONE. It used to wrap
      // the navigation below too, so a failure in the gate or the profile
      // store — after the credentials had been accepted — surfaced as
      // "Invalid email or password." That is the same class of mistake the
      // server-side LoginView had (#666): two things that can fail
      // independently reporting as one.
      //
      // Normalize before sending. The server is case-insensitive as of #666,
      // so this is belt-and-braces rather than the fix — but it also trims an
      // autofill's stray whitespace, and keeps what we send identical to what
      // signup stored.
      await login(email.trim().toLowerCase(), password);
    } catch (err) {
      setApiError(loginErrorMessage(err));
      setSubmitting(false);
      return;
    }

    try {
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
      const rootNavigator = navigation.getParent();
      if (gate.href === '/profile-select' && rootNavigator) {
        // Sweep S-32 (Android): replace() swaps only this screen, leaving the
        // logged-out Welcome underneath — hardware Back then showed "Get
        // Started / Log in" to a signed-in user, and Get Started opened the
        // new-household wizard. Make the picker the root's only screen.
        rootNavigator.dispatch(
          CommonActions.reset({ index: 0, routes: [{ name: 'profile-select' }] })
        );
      } else {
        router.replace(gate.href);
      }
    } catch {
      // Authenticated, but we could not work out where to send them. Say so
      // rather than blaming the credentials that just succeeded.
      setApiError('Signed in, but something went wrong loading your family. Please try again.');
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
          contentContainerStyle={[
            styles.scrollContent,
            androidKeyboardInset > 0 && styles.scrollContentKeyboardOpen,
            androidKeyboardInset > 0 && { paddingBottom: androidKeyboardInset },
          ]}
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
            // iOS's email keyboard suppresses capitals as a side effect, which
            // is why native never hit the case-sensitivity bug and desktop web
            // — with no virtual keyboard — did. Explicit here so the behaviour
            // is a property of the field, not of the platform.
            autoCapitalize="none"
            autoCorrect={false}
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
              onPress={() => Linking.openURL(PASSWORD_RESET_URL_FOR_BUILD)}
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
  // Applied on Android only, and only while the keyboard is up — see the note
  // in the component. Re-anchoring to the top is what makes the overflow
  // created by the keyboard padding actually reachable by scrolling.
  scrollContentKeyboardOpen: {
    justifyContent: 'flex-start',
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
    // Large text: "Sign Up" drops to its own line instead of clipping both edges.
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: Spacing.md,
  },
  apiError: {
    marginTop: Spacing.sm,
    textAlign: 'center',
  },
});
