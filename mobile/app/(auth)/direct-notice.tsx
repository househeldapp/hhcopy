import React, { useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius } from '../../src/constants';
import { Button, Text } from '../../src/components/ui';

// FTC 2025 amended rule requires direct notice BEFORE collecting PI from a
// child. This screen satisfies the notice requirement. The checkboxes below
// are the UX mechanism to record that the parent saw each required section.

const PRIVACY_POLICY_URL = 'https://househeld.app/privacy';

export default function DirectNotice() {
  const router = useRouter();
  const params = useLocalSearchParams<{ profile_id?: string; name?: string }>();
  const [readNotice, setReadNotice] = useState(false);
  const [thirdPartyConsent, setThirdPartyConsent] = useState(false);

  const handleContinue = () => {
    if (!readNotice) return;
    const query = new URLSearchParams({
      profile_id: params.profile_id ?? '',
      name: params.name ?? '',
      third_party: thirdPartyConsent ? '1' : '0',
    }).toString();
    router.push(`/(auth)/vpc-verification?${query}` as Href);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable
          onPress={() =>
            router.canGoBack() ? router.back() : router.replace('/profile-select' as Href)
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
            Federal law (COPPA) requires us to tell you what data we collect about{' '}
            <Text variant="body" weight="bold">
              {params.name || 'your child'}
            </Text>{' '}
            before you consent.
          </Text>
        </View>

        <Section title="What we collect">
          <Bullet text={`${params.name || 'Your child'}'s name, avatar, and date of birth.`} />
          <Bullet text="Chores assigned and completed, with optional photo proof." />
          <Bullet text="XP, level, badges, streaks, and points balance." />
          <Bullet text="Push notification token (if enabled on this device)." />
        </Section>

        <Section title="How we use it">
          <Bullet text="To run the HouseHeld service and display your child's profile to the family." />
          <Bullet text="To track progress across chores, rewards, and allowance." />
          <Bullet text="To send push notifications (only if enabled)." />
          <Bullet text="We never sell your child's data. We never use it for behavioral advertising." />
        </Section>

        <Section title="Third parties that process this data">
          <Bullet text="DigitalOcean Spaces — stores chore proof photos (integral to the service)." />
          <Bullet text="Expo Push — delivers notifications (integral if notifications enabled)." />
          <Bullet text="Sentry — error tracking (operational)." />
          <Bullet text="Stripe — parental identity verification and (if you subscribe) billing. Stripe never receives your child's data." />
        </Section>

        <Section title="Your rights as parent">
          <Bullet text="Review or download everything we have about your child at any time." />
          <Bullet text="Delete your child's profile and all associated data." />
          <Bullet text="Withdraw consent; we will stop collecting new data immediately." />
          <Bullet text="Data is retained only as long as needed, then automatically purged." />
        </Section>

        <Pressable onPress={() => Linking.openURL(PRIVACY_POLICY_URL)} accessibilityRole="link">
          <Text
            variant="body"
            weight="medium"
            color={Colors.primary}
            style={styles.policyLink}
          >
            Read the full Privacy Policy →
          </Text>
        </Pressable>

        <View style={styles.consentBox}>
          <Pressable
            onPress={() => setReadNotice(v => !v)}
            style={styles.checkRow}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: readNotice }}
          >
            <Ionicons
              name={readNotice ? 'checkbox' : 'square-outline'}
              size={24}
              color={readNotice ? Colors.primary : Colors.textSecondary}
            />
            <Text variant="bodySmall" style={styles.checkText}>
              I am the parent or legal guardian of {params.name || 'this child'} and I have read the
              information above.
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setThirdPartyConsent(v => !v)}
            style={[styles.checkRow, styles.checkRowSecondary]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: thirdPartyConsent }}
          >
            <Ionicons
              name={thirdPartyConsent ? 'checkbox' : 'square-outline'}
              size={24}
              color={thirdPartyConsent ? Colors.primary : Colors.textSecondary}
            />
            <Text variant="bodySmall" style={styles.checkText}>
              (Optional) I consent to the processors above receiving my child&apos;s data for the
              integral purposes listed.
            </Text>
          </Pressable>
        </View>

        <Text
          variant="bodySmall"
          color={Colors.textSecondary}
          style={styles.nextStepHint}
        >
          Next: we&apos;ll verify your identity as a parent via a $0.50 charge to your card —
          refunded immediately. This is an FTC-approved method to confirm you are an adult.
        </Text>

        <Button
          title="Continue to verification"
          onPress={handleContinue}
          variant="primary"
          disabled={!readNotice}
          fullWidth
        />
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
  consentBox: {
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: Spacing.md,
  },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  checkRowSecondary: { marginTop: Spacing.sm },
  checkText: { flex: 1 },
  nextStepHint: {
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
});
