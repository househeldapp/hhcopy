import React from 'react';
import { View, ScrollView, StyleSheet, Pressable, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, PRIVACY_URL, TERMS_URL } from '../../src/constants';
import {
  COPPA_NOTICE_TITLE,
  COPPA_NOTICE_INTRO,
  COPPA_POLICY_LINK_LABEL,
} from '../../src/constants/coppaNotice';
import { CoppaNoticeBody } from '../../src/components/coppa/CoppaNoticeBody';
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
            {COPPA_NOTICE_TITLE}
          </Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.subheadingSpacing}>
            {COPPA_NOTICE_INTRO}
          </Text>
        </View>

        {/* Every section, category, processor and the retention line now come
            from src/constants/coppaNotice.ts, which /(setup)/account renders
            too. This screen owns no notice text of its own — that is what makes
            the two surfaces unable to drift. */}
        <CoppaNoticeBody variant="full" />

        <Pressable onPress={() => Linking.openURL(PRIVACY_URL)} accessibilityRole="link">
          <Text variant="body" weight="medium" color={Colors.primary} style={styles.policyLink}>
            {COPPA_POLICY_LINK_LABEL}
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
  policyLink: {
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
});
