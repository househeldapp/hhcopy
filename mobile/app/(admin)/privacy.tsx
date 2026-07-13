/**
 * Settings → Privacy (Bryson #4, CONSENT_WITHDRAWAL_RECON) — the screen the
 * COPPA consent email promises: "You can review or withdraw this consent at
 * any time in HouseHeld → Settings → Privacy. Withdrawing consent removes
 * the child's profile."
 *
 * Per child: consent status + date + method and the third-party-disclosure
 * state, with a destructive "Withdraw Consent" action that runs the real
 * compliance deletion (server-first — the same pipeline as profile delete:
 * ownership/last-admin guards, S3 photo sweep, audited hard cascade, plus
 * the CONSENT_WITHDRAWN audit entry). Lives inside the (admin) group, so
 * it sits behind the same admin PIN gate as the rest of settings.
 */
import React, { useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing, BorderRadius, Shadows } from '../../src/constants';
import { Avatar, ConfirmDialog, ScreenHero, Text } from '../../src/components/ui';
import { useProfileStore } from '../../src/stores';
import { refreshProfilesFromServer } from '../../src/stores/profileRefresh';
import { withdrawConsent } from '../../src/services/compliance';
import { apiErrorAlert } from '../../src/utils/apiErrorAlert';
import { formatScheduledDate } from '../../src/utils/formatScheduledDateTime';
import type { CoppaVerificationMethod, Profile } from '../../src/types';

const METHOD_LABELS: Record<CoppaVerificationMethod, string> = {
  none: 'Not verified',
  stripe_charge: 'Card verification',
  knowledge_based: 'Knowledge-based check',
  govt_id: 'Government ID',
  signed_form: 'Signed consent form',
};

function consentSubtitle(p: Profile): string {
  if (!p.coppaConsentGiven) return 'No consent on file';
  const method = METHOD_LABELS[p.coppaVerificationMethod ?? 'none'];
  const date = p.coppaConsentDate ? formatScheduledDate(p.coppaConsentDate.slice(0, 10)) : null;
  return date ? `Consent on file · ${date} · ${method}` : `Consent on file · ${method}`;
}

export default function PrivacySettings() {
  const router = useRouter();
  const profiles = useProfileStore(s => s.profiles);
  const [withdrawTarget, setWithdrawTarget] = useState<Profile | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  const children = profiles.filter(p => p.role === 'member');

  const handleWithdrawConfirm = async () => {
    if (!withdrawTarget) return;
    setWithdrawing(true);
    try {
      // Server-first: the child is only removed from view once the backend
      // confirms the audited deletion. Failure surfaces and removes nothing.
      await withdrawConsent(withdrawTarget.id);
      setWithdrawTarget(null);
      // Symmetric refresh so this screen AND profile-select reflect the
      // confirmed server state.
      await refreshProfilesFromServer();
    } catch (err) {
      apiErrorAlert(err, 'Could not withdraw consent');
    } finally {
      setWithdrawing(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero
        title="Privacy"
        subtitle="Review or withdraw consent for each child"
        onBack={() => router.back()}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Text variant="caption" color={Colors.textSecondary} style={styles.sectionLabel}>
          Parental consent
        </Text>

        {children.length === 0 && (
          <Text variant="body" color={Colors.textSecondary} style={styles.empty}>
            No child profiles in this household.
          </Text>
        )}

        {children.map(child => (
          <View key={child.id} style={styles.row}>
            <Avatar
              name={child.name}
              imageUrl={child.avatarUrl}
              size="sm"
              backgroundColor={child.avatarColor ?? undefined}
            />
            <View style={styles.middle}>
              <Text variant="body" weight="semiBold">
                {child.name}
              </Text>
              <Text variant="bodySmall" color={Colors.textSecondary}>
                {consentSubtitle(child)}
              </Text>
              <Text variant="caption" color={Colors.textTertiary}>
                Third-party sharing:{' '}
                {child.consentThirdPartyDisclosure ? 'Consented' : 'Not consented'}
              </Text>
            </View>
            <Pressable
              onPress={() => setWithdrawTarget(child)}
              disabled={withdrawing}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Withdraw consent for ${child.name}`}
              accessibilityState={{ disabled: withdrawing }}
            >
              <Text variant="bodySmall" weight="semiBold" color={Colors.error}>
                Withdraw
              </Text>
            </Pressable>
          </View>
        ))}

        <Text variant="caption" color={Colors.textTertiary} style={styles.helper}>
          Withdrawing consent permanently removes the child&apos;s profile and all of their data.
          Consent records are kept as evidence of compliance.
        </Text>

        <View style={styles.linkRow}>
          <Ionicons name="shield-checkmark-outline" size={16} color={Colors.textSecondary} />
          <Text variant="caption" color={Colors.textSecondary}>
            Full details are in our Privacy Policy (Profile → Privacy Policy).
          </Text>
        </View>
      </ScrollView>

      <ConfirmDialog
        visible={withdrawTarget !== null}
        title="Withdraw Consent"
        message={
          withdrawTarget
            ? `Withdraw consent for "${withdrawTarget.name}"? This permanently removes their profile and all of their data — chores, points, rewards, and photos. This cannot be undone.`
            : ''
        }
        confirmLabel={withdrawing ? 'Withdrawing…' : 'Withdraw & Delete'}
        destructive
        onConfirm={handleWithdrawConfirm}
        onCancel={() => setWithdrawTarget(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.xs,
  },
  sectionLabel: {
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingTop: Spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    minHeight: 64,
    ...Shadows.sm,
  },
  middle: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  empty: {
    textAlign: 'center',
    paddingVertical: Spacing.md,
  },
  helper: {
    textAlign: 'center',
    paddingTop: Spacing.md,
    paddingHorizontal: Spacing.md,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    paddingTop: Spacing.xs,
  },
});
