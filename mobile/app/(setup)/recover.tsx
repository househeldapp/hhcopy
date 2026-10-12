/**
 * /(setup)/recover — the household that has paid but has no admin profile.
 *
 * ★ Why this screen exists at all. `commit-setup` structurally requires at
 * least one member with `role='admin'` (backend CommitSetupSerializer:
 * `allow_empty=False` plus a validator) — a deliberate invariant, since that
 * endpoint creates child rows under COPPA consent. So when the local draft is
 * gone the admin profile CANNOT be created without a name, and the household is
 * stuck with zero profiles: the onboarding gate routes zero-profile households
 * into the setup funnel, payment bounces entitled households out of it, and the
 * two used to point at each other in a ~2.2s loop with no exit (see
 * __tests__/screens/SetupRedirectRing.test.tsx).
 *
 * ★ Why one field and nothing else. The only thing genuinely missing from this
 * household is a display name for the parent. Everything else — consent, the
 * master PIN, the subscription — is already on the server. Re-collecting any of
 * it would be theatre: `(setup)/members` would ask for a master PIN that
 * `flush()` only writes locally and that the commit payload never sends, so it
 * would be collected and silently discarded.
 *
 * ★ Why there is NO mention of payment, subscriptions or the $1 anywhere below.
 * Whoever reaches this screen has already paid. A line reassuring them that
 * their payment went through invites the doubt it is trying to settle — it is
 * the first moment they'd think to wonder. The subscription is not in question
 * and so it is not on the screen.
 */

import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Href, useRouter } from 'expo-router';

import { Colors, Spacing } from '../../src/constants';
import { NameTagHero } from '../../src/components/setup/NameTagHero';
import { Button, ScreenFooter, Text, TextInput } from '../../src/components/ui';
import { useKeyboardHeight } from '../../src/hooks';
import { useProfileStore, useSetupStore } from '../../src/stores';
import * as auth from '../../src/services/auth';
import { nextRouteAfterAuth } from '../../src/utils/onboardingGate';

const MAX_NAME = 50; // matches Profile.name max_length

export default function SetupRecover() {
  const router = useRouter();
  const commitSetup = useSetupStore(s => s.commitSetup);
  const patch = useSetupStore(s => s.patch);
  const clearLocal = useSetupStore(s => s.clearLocal);

  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canContinue = name.trim().length > 0 && !busy;

  // ★ The field autofocuses, so the keyboard is up the moment this screen
  // paints — and nothing lifted the footer, so Continue sat underneath it.
  // iOS: KeyboardAvoidingView below. Android: edge-to-edge (targetSdk 36) makes
  // that a no-op, so the column is padded by the keyboard's own height plus the
  // nav-bar inset it excludes (see useKeyboardHeight). Same split as login.tsx.
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const androidKeyboardInset =
    Platform.OS === 'android' && keyboardHeight > 0 ? keyboardHeight + insets.bottom : 0;

  const handleContinue = useCallback(async () => {
    if (!canContinue) return;
    setBusy(true);
    setError(null);
    try {
      // The minimum payload commit-setup accepts: one admin member. No chores,
      // rewards or allowance — the parent can add all of that in the app.
      patch({ members: [{ name: name.trim(), role: 'admin' }] });
      const outcome = await commitSetup();
      if (outcome !== 'committed' && outcome !== 'already_committed') {
        setError('We couldn’t finish setting up. Please try again.');
        setBusy(false);
        return;
      }
      await clearLocal();

      // ★ Re-read the server rather than trusting the store: the profile we
      // just created is the entire reason this screen can exit, so routing on
      // a stale empty `profiles` would land straight back here.
      try {
        const user = await auth.me();
        useProfileStore.getState().loadFromApiUser(user);
      } catch {
        // Best-effort. The gate below still sees the profiles commitSetup
        // hydrated; this only covers the case where that hydration failed.
      }

      const { household, profiles } = useProfileStore.getState();
      const gate = nextRouteAfterAuth(household, profiles, { isEntitled: true });
      if (gate.shouldStampCompletion) {
        await auth.completeOnboarding().catch(() => {
          // Best-effort — the gate re-evaluates correctly on next login.
        });
      }
      router.replace(gate.href as Href);
    } catch {
      setError('We couldn’t finish setting up. Please try again.');
      setBusy(false);
    }
  }, [canContinue, name, patch, commitSetup, clearLocal, router]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardAvoidingView
        style={[styles.flex, { paddingBottom: androidKeyboardInset }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Scrolls only when it must: a short phone with the keyboard up can't
            fit the illustration, the question and the field all at once. */}
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <NameTagHero name={name} testID="recover-hero" />
          <View style={styles.copy}>
            <Text variant="h2" style={styles.headline} accessibilityRole="header">
              Welcome back — what should we call you?
            </Text>
            <Text variant="body" color={Colors.textSecondary} style={styles.subhead}>
              This is how you&apos;ll appear to your family in HouseHeld.
            </Text>
          </View>
          {/*
          ★ No `returnKeyType="done"` / `onSubmitEditing` here on purpose: the
          Done affordance on single-line fields is the attached accessory bar,
          not the return key (#470 revert). The shared TextInput mints its own
          accessory, so nothing extra is needed.
        */}
          <TextInput
            label="Your name"
            placeholder="Your name"
            value={name}
            onChangeText={value => setName(value.slice(0, MAX_NAME))}
            autoFocus
            autoCapitalize="words"
            maxLength={MAX_NAME}
          />
          {error ? (
            <Text variant="body" color={Colors.error} style={styles.error}>
              {error}
            </Text>
          ) : null}
        </ScrollView>

        <ScreenFooter style={styles.footer}>
          <Button
            title="Continue"
            fullWidth
            disabled={!canContinue}
            loading={busy}
            onPress={() => void handleContinue()}
          />
        </ScreenFooter>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    justifyContent: 'center',
    gap: Spacing.md,
  },
  copy: { gap: Spacing.xs },
  headline: { textAlign: 'center' },
  subhead: { textAlign: 'center' },
  error: { textAlign: 'center' },
  footer: { paddingHorizontal: Spacing.md },
});
