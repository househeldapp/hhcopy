import React from 'react';
import { View, ScrollView, StyleSheet, Pressable, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, PRIVACY_URL, TERMS_URL } from '../../src/constants';
import { Text } from '../../src/components/ui';

/**
 * COPPA direct notice — the disclosure a parent attests to at signup.
 *
 * The FTC 2025 amended rule requires direct notice BEFORE personal information
 * is collected from a child. This screen IS that notice.
 *
 * ★ Read-only by design. It used to carry two checkboxes and a "Continue to
 * verification" button that walked to the per-child $0.50 PaymentSheet. That
 * flow is retired, and the consent it recorded was already being captured
 * twice: `/(setup)/account` posts `coppa_consent` + `parental_disclosure_consent`,
 * signup-lite writes the CONSENT_GRANTED and THIRD_PARTY_DISCLOSURE_CONSENT
 * audit entries, and commit-setup replays the disclosure attestation onto every
 * child row (`consent_third_party_disclosure`). Nothing here needs to collect
 * anything — the screen's whole job is to be readable.
 *
 * It is reached from the attestation checkbox on `/(setup)/account`, which
 * previously linked nowhere: the disclosure a parent was ticking "I have read"
 * against had no way to be read. That is the gap this closes.
 *
 * Generic in its wording — no child names. The screen is now shown BEFORE any
 * child profile exists, and keeping child PII out of it matches the
 * Kids-Category posture everywhere else.
 */
export default function DirectNotice() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable
          onPress={() =>
            // Fallback is the setup account step, not profile-select: this is
            // now a pre-signup disclosure, and a parent who deep-links here has
            // no household to return to yet.
            router.canGoBack() ? router.back() : router.replace('/(setup)/account' as Href)
          }
          style={styles.backButton}
          hitSlop={12}
          accessibilityRole="button"
        >
          <Ionicons name="chevron-back" size={26} color={Colors.textPrimary} />
          <Text variant="body" weight="medium">
            Back
          </Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Ionicons name="shield-checkmark" size={48} color={Colors.primary} />
          <Text variant="h2" style={styles.headingSpacing}>
            Parent Notice Required
          </Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.subheadingSpacing}>
            Federal law (COPPA) requires us to tell you what data we collect about children under 13
            before you consent.
          </Text>
        </View>

        <Section title="What we collect">
          <Bullet text="Your child's name, avatar, and date of birth." />
          <Bullet text="Chores assigned and completed, with optional photo proof." />
          <Bullet text="XP, level, badges, streaks, and points balance." />
          <Bullet text="Allowance amount, if you set one for them." />
          <Bullet text="A profile PIN, if you set one — stored hashed, never in readable form." />
          <Bullet text="Push notification token (if enabled on this device)." />
          {/* Folded rather than enumerated: has_seen_notification_prompt,
              notification_prompt_count and notification_prompt_dismissed_at are
              all the same kind of fact, and listing each one buries the items a
              parent actually cares about. */}
          <Bullet text="Basic app-usage settings, such as whether notification prompts have been shown." />
        </Section>

        <Section title="How we use it">
          <Bullet text="To run the HouseHeld service and display your child's profile to the family." />
          <Bullet text="To track progress across chores, rewards, and allowance." />
          <Bullet text="To send push notifications (only if enabled)." />
          <Bullet text="We never sell your child's data. We never use it for behavioral advertising." />
        </Section>

        <Section title="Third parties that process this data">
          {/* All seven match the published iubenda privacy policy. Production
              storage is Bucketeer (AWS S3) — backend config/settings/prod.py
              uses S3Boto3Storage with BUCKETEER_AWS_* credentials. */}
          <Bullet text="Heroku (Salesforce) — hosts the HouseHeld backend and database (integral to the service)." />
          <Bullet text="Bucketeer (AWS S3) — stores chore proof photos (integral to the service)." />
          <Bullet text="Vercel — hosts the payment return pages used during signup (integral to the service)." />
          <Bullet text="Expo Push — delivers notifications (integral if notifications enabled)." />
          <Bullet text="Resend — sends transactional email to the parent, such as password resets (operational)." />
          <Bullet text="Sentry — server-side error tracking (operational)." />
          <Bullet text="Stripe — parental identity verification and (if you subscribe) billing. Stripe never receives your child's data." />
        </Section>

        <Section title="Your rights as parent">
          <Bullet text="Review or download everything we have about your child at any time." />
          <Bullet text="Delete your child's profile and all associated data." />
          <Bullet text="Withdraw consent; we will stop collecting new data immediately." />
          {/* Retention copy is accurate and stays as written: purge_old_data
              runs daily at 00:00 UTC on the Heroku Scheduler. */}
          <Bullet text="Data is retained only as long as needed, then automatically purged." />
        </Section>

        <Pressable onPress={() => Linking.openURL(PRIVACY_URL)} accessibilityRole="link">
          <Text variant="body" weight="medium" color={Colors.primary} style={styles.policyLink}>
            Read the full Privacy Policy →
          </Text>
        </Pressable>
        <Pressable onPress={() => Linking.openURL(TERMS_URL)} accessibilityRole="link">
          <Text variant="body" weight="medium" color={Colors.primary} style={styles.policyLink}>
            Read the full Terms of Service →
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="h4" style={styles.sectionTitleSpacing}>
        {title}
      </Text>
      <View>{children}</View>
    </View>
  );
}

function Bullet({ text }: { text: string }) {
  return (
    <View style={styles.bulletRow}>
      <Text variant="body" color={Colors.primary} style={styles.bulletDot}>
        •
      </Text>
      <Text variant="bodySmall" style={styles.bulletText}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
  },
  content: { padding: Spacing.md, paddingBottom: Spacing.lg },
  header: { alignItems: 'center', marginBottom: Spacing.lg },
  headingSpacing: {
    marginTop: Spacing.sm,
    textAlign: 'center',
  },
  subheadingSpacing: {
    textAlign: 'center',
    marginTop: Spacing.sm,
  },
  section: { marginBottom: Spacing.md },
  sectionTitleSpacing: {
    marginBottom: Spacing.xs,
  },
  bulletRow: { flexDirection: 'row', marginBottom: 4 },
  bulletDot: {
    width: 16,
    textAlign: 'center',
  },
  bulletText: { flex: 1 },
  policyLink: {
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
});
