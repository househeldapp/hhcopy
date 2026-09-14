/**
 * /(setup)/account — email + password + dual COPPA consent.
 *
 * Submitting calls setupStore.claim() which:
 *   1. flush()es any pending debounced PATCH so the latest setup state
 *      lands on the AnonymousSession before signup-and-claim reads it.
 *   2. POSTs /api/auth/signup-and-claim/ which atomically creates the
 *      User + Household + Profiles + Chores + Rewards + AllowanceConfig
 *      from session.data, returns JWT tokens, marks session claimed.
 *   3. Stashes the JWT pair in secure storage + populates authStore +
 *      profileStore so the rest of the app sees an authenticated user.
 *
 * Both consent checkboxes are required True per FTC § 312.5 + the 2025
 * third-party-disclosure amendment. The backend serializer rejects the
 * call with a 400 if either is false; we gate the Submit button on
 * the same condition so the user can't reach that 400.
 */

import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';

import { Colors, Spacing, PRIVACY_URL } from '../../src/constants';
import { COPPA_POLICY_LINK_LABEL } from '../../src/constants/coppaNotice';
import { CoppaNoticeSummary } from '../../src/components/coppa/CoppaNoticeSummary';
import { Button, Checkbox, ScreenFooter, Text, TextInput } from '../../src/components/ui';
import { useAuthStore, useSetupStore } from '../../src/stores';
import { apiErrorAlert, extractApiErrorMessage } from '../../src/utils/apiErrorAlert';
import { goBackOrReplace } from '../../src/utils/backNav';

export default function SetupAccount() {
  const router = useRouter();
  const signupLite = useSetupStore(s => s.signupLite);
  const loading = useSetupStore(s => s.loading);
  // Phase 3 hotfix 10 Item 3: detect post-claim state so back navigation
  // from payment lands on a "✓ Account created" confirmation rather than
  // an empty form. setupStore.claim() flips authStore.isAuthenticated +
  // populates authStore.user but leaves this screen's form state cleared
  // — without the confirmation branch the user thinks they need to
  // resubmit (which would 400 on the now-claimed session).
  const isAuthenticated = useAuthStore(s => s.isAuthenticated);
  const authedUserEmail = useAuthStore(s => s.user?.email);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [coppaConsent, setCoppaConsent] = useState(false);
  const [parentalDisclosure, setParentalDisclosure] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit =
    email.trim().length > 0 &&
    password.length >= 8 &&
    coppaConsent &&
    parentalDisclosure &&
    !loading;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setError(null);
    try {
      // R2: signup-lite creates the User + Household ONLY (no child data). The
      // buffered members/chores/rewards/allowance commit AFTER the $1 confirms,
      // on /(setup)/payment.
      await signupLite({
        email: email.trim().toLowerCase(),
        password,
        coppa_consent: coppaConsent,
        parental_disclosure_consent: parentalDisclosure,
      });
      router.replace('/(setup)/payment' as Href);
    } catch (err) {
      // Surface backend validation detail inline rather than via toast,
      // since this is a single form view where the user expects the
      // error next to the affected field.
      const message = extractApiErrorMessage(err, 'Could not complete signup. Try again.');
      setError(message);
      // Also fire the apiErrorAlert toast so users with scroll position
      // at the bottom (consent checkboxes) see something happens.
      apiErrorAlert(err, 'Signup failed');
    }
  };

  // Phase 3 hotfix 10 Item 3: post-claim confirmation. setupStore.claim()
  // flipped authStore.isAuthenticated true — back navigation from
  // payment lands here. Render a confirmation instead of the empty
  // form so the user doesn't try to resubmit (which would 400).
  if (isAuthenticated) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Pressable
            // Step-chain back (FINAL_POLISH §3): the resume path can mount
            // this screen with no history — replace to review instead of a
            // dead back().
            onPress={() => goBackOrReplace(router, '/(setup)/review' as Href)}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
          </Pressable>
        </View>
        <View style={styles.confirmContent}>
          <View style={styles.confirmHero}>
            <View style={styles.checkCircle}>
              <Ionicons name="checkmark" size={32} color={Colors.white} />
            </View>
            <Text variant="h2" style={styles.confirmTitle}>
              Account created
            </Text>
            {authedUserEmail ? (
              <Text variant="body" color={Colors.textSecondary} style={styles.confirmSubhead}>
                Signed in as {authedUserEmail}
              </Text>
            ) : null}
            <Text variant="body" color={Colors.textSecondary} style={styles.confirmSubhead}>
              Your account is ready — one step left.
            </Text>
          </View>

          {/* FINAL_POLISH §3: this deliberate confirmation (prevents
              re-submitting a claimed signup) read as an empty screen after
              five dense steps — give it enough content to look intentional. */}
          <View style={styles.nextCard}>
            <Text variant="caption" color={Colors.textSecondary} style={styles.nextHeading}>
              What happens next
            </Text>
            <Text variant="body" color={Colors.textSecondary}>
              Verify your card with a non-refundable $1 charge to confirm parental consent. Your
              $7.99/month subscription isn&apos;t charged until the trial ends.
            </Text>
            <Text variant="body" color={Colors.textSecondary}>
              Your family setup is saved — chores, rewards, and allowance will be ready the moment
              payment completes.
            </Text>
          </View>
        </View>
        <ScreenFooter style={styles.cta}>
          <Button
            title="Continue to payment"
            fullWidth
            onPress={() => router.replace('/(setup)/payment' as Href)}
          />
        </ScreenFooter>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => goBackOrReplace(router, '/(setup)/review' as Href)}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
      </View>

      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text variant="h2">Create your account</Text>
          <Text variant="body" color={Colors.textSecondary}>
            One more step. Make an account so we can save your setup and start your trial.
          </Text>

          <View style={styles.fieldGroup}>
            <Text variant="caption" color={Colors.textSecondary}>
              Email
            </Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text variant="caption" color={Colors.textSecondary}>
              Password (at least 8 characters)
            </Text>
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••••••"
              secureTextEntry
            />
          </View>

          {/* R2 / COPPA §312.4: the direct notice MUST precede the consent
              action, so the disclosure is rendered here — above the checkboxes,
              physically present rather than only one tap away.

              ★ COUNSEL-APPROVED SUMMARY. This block renders CoppaNoticeSummary
              (a deliberate SUBSET) rather than the full notice, paired with a
              one-tap route to the complete notice below. Counsel approved that
              split on the position that the summary is defensible only BECAUSE
              the full notice is one tap away — which makes both links beneath
              this card load-bearing, not decorative. Do not remove either.

              The summary carries the full enumeration of what is collected —
              §312.4(c)'s core requirement, and the thing the parent is actually
              ticking the box against — plus the no-sale and retention lines. It
              is not the old four-sentence summary, which named 2 of the
              collected items, 0 of the 7 processors, and omitted retention.

              ★ Every string still comes from ONE source
              (src/constants/coppaNotice.ts). Do NOT hand-write notice text into
              this screen; change the shared module (and iubenda first, for
              substance). CoppaNoticeParity.test.tsx asserts both directions —
              that the summary renders, and that this surface does NOT carry the
              omitted bullets — so a well-meaning "fix" back to full inline text
              fails loudly rather than silently undoing counsel's decision.

              ★ REVERT PATH (if App Review objects): swap CoppaNoticeSummary for
              <CoppaNoticeBody variant="compact" /> on the line below. That is
              the entire revert — the card, the scroll cap, both links and the
              consent wiring stay exactly where they are.

              The block scrolls inside a fixed max height — the standard pattern
              for terms text — so the disclosure cannot bury the email/password
              fields regardless of how long the shared source grows. */}
          <View style={styles.noticeCard}>
            <Text variant="caption" color={Colors.textSecondary} style={styles.consentHeading}>
              Before you consent — what we collect
            </Text>
            <ScrollView
              style={styles.noticeScroll}
              contentContainerStyle={styles.noticeScrollContent}
              nestedScrollEnabled
              // The parent ScrollView owns the page; this one owns the notice.
              // Without this the outer view steals the drag on Android.
              onStartShouldSetResponder={() => true}
            >
              <CoppaNoticeSummary />
            </ScrollView>
            {/* ★ LOAD-BEARING, same reason as the notice link below: §312.4(c)
                pairs the notice with a route to the fuller policy, and a subset
                disclosure leans harder on that route than a full one does.
                Previously this screen only MENTIONED the policy in prose; the
                route itself was two taps away via the notice screen. Same label
                as the standalone screen, shared constant. */}
            <Pressable
              onPress={() => Linking.openURL(PRIVACY_URL)}
              hitSlop={8}
              accessibilityRole="link"
            >
              <Text variant="caption" weight="medium" color={Colors.primary}>
                {COPPA_POLICY_LINK_LABEL}
              </Text>
            </Pressable>
          </View>

          <View style={styles.consentGroup}>
            <Text variant="caption" color={Colors.textSecondary} style={styles.consentHeading}>
              Parental consent
            </Text>
            <Checkbox
              value={coppaConsent}
              onChange={setCoppaConsent}
              label="I am the parent or legal guardian of every child under 13 in this household."
              description="Required by COPPA (15 U.S.C. § 6501–6506) before kids' profiles can be created."
            />
            <Checkbox
              value={parentalDisclosure}
              onChange={setParentalDisclosure}
              label="I have read and agree to the third-party disclosure notice."
              description="Covers the limited data-sharing practices in the 2025 COPPA amendment."
            />
            {/* ★ LOAD-BEARING. The block above is a counsel-approved SUBSET,
                and counsel's position is that it is defensible only because the
                complete notice is one tap away. This is that tap. Removing it
                does not just lose a convenience — it removes the premise the
                summary rests on.

                The notice this checkbox attests to previously had no link at
                all — the parent was ticking "I have read" against a screen they
                had no way to open. It is a plain push, not a gate: reading the
                disclosure must never be harder than agreeing to it. */}
            <Pressable
              onPress={() => router.push('/(auth)/direct-notice' as Href)}
              hitSlop={8}
              accessibilityRole="link"
              style={styles.noticeLink}
            >
              <Text variant="bodySmall" weight="medium" color={Colors.primary}>
                Read the third-party disclosure notice →
              </Text>
            </Pressable>
          </View>

          {error ? (
            <Text variant="caption" color={Colors.error}>
              {error}
            </Text>
          ) : null}
        </ScrollView>

        <ScreenFooter style={styles.cta}>
          <Button
            title={loading ? 'Creating account…' : 'Continue'}
            fullWidth
            disabled={!canSubmit}
            onPress={handleSubmit}
          />
        </ScreenFooter>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  header: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xs,
  },
  kav: { flex: 1 },
  content: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
  },
  fieldGroup: { gap: Spacing.xs },
  noticeCard: {
    backgroundColor: Colors.surface,
    borderRadius: Spacing.sm,
    padding: Spacing.md,
    gap: Spacing.xs,
    marginTop: Spacing.xs,
    // Bordered so the notice reads as a discrete document rather than more form
    // chrome — it is the thing being consented to.
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  // Fixed height: tall enough that the notice is obviously a full document and
  // several items are visible without interaction, short enough that the
  // email/password fields and the consent checkboxes stay on screen with it.
  noticeScroll: {
    maxHeight: 220,
  },
  noticeScrollContent: {
    paddingRight: Spacing.xs,
    paddingBottom: Spacing.xs,
  },
  consentGroup: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  consentHeading: {
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  noticeLink: {
    marginTop: Spacing.xs,
    marginLeft: Spacing.lg,
  },
  cta: {
    paddingHorizontal: Spacing.md,
    // paddingBottom owned by ScreenFooter (keyboard-aware inset)
  },
  // Phase 3 hotfix 10 Item 3 — post-claim confirmation surface.
  confirmContent: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
  },
  confirmHero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
  },
  nextCard: {
    backgroundColor: Colors.surface,
    borderRadius: Spacing.sm,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  nextHeading: {
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  checkCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  confirmTitle: {
    textAlign: 'center',
  },
  confirmSubhead: {
    textAlign: 'center',
    paddingHorizontal: Spacing.md,
  },
});
