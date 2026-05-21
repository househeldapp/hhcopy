import React, { useCallback, useMemo, useState } from 'react';
import { View, StyleSheet, StatusBar, TextInput as RNTextInput, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, type Href } from 'expo-router';
import { Colors, Spacing, BorderRadius } from '../../src/constants';
import {
  Button,
  Card,
  Text,
  Toast,
  Avatar,
  SegmentedToggle,
  ToggleSwitch,
} from '../../src/components/ui';
import { CheckmarkAnimation } from '../../src/components/subscription/CheckmarkAnimation';
import { useAllowanceStore, useProfileStore } from '../../src/stores';
import { completeOnboarding } from '../../src/services/auth';
import type { AllowancePeriod, AllowanceConfig } from '../../src/mocks/allowance';
import { ageFrom } from '../../src/utils/age';

// Locked-in defaults from Phase B greenlight: period='weekly', 50 pts per
// child, autoPayout=false. Mirrors the spirit of the onboarding flow even
// though the admin-side fallback is 'disabled' — see Phase A report Q2.
const DEFAULT_PERIOD: AllowancePeriod = 'weekly';
const DEFAULT_AMOUNT_PER_CHILD = 50;
const DEFAULT_AUTO_PAYOUT = false;

const PERIOD_OPTIONS: { value: AllowancePeriod; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

export default function OnboardingAllowanceScreen() {
  const router = useRouter();
  const profiles = useProfileStore(s => s.profiles);
  const updateConfig = useAllowanceStore(s => s.updateConfig);

  const childProfiles = useMemo(
    () => profiles.filter(p => p.role === 'member' && p.dateOfBirth && ageFrom(p.dateOfBirth) < 18),
    [profiles]
  );

  const [period, setPeriod] = useState<AllowancePeriod>(DEFAULT_PERIOD);
  const [globalAmount, setGlobalAmount] = useState<string>(String(DEFAULT_AMOUNT_PER_CHILD));
  const [perChildExpanded, setPerChildExpanded] = useState(false);
  const [perChildAmounts, setPerChildAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(childProfiles.map(p => [p.id, String(DEFAULT_AMOUNT_PER_CHILD)]))
  );
  const [autoPayout, setAutoPayout] = useState(DEFAULT_AUTO_PAYOUT);
  const [submitting, setSubmitting] = useState(false);
  const [showCheck, setShowCheck] = useState(false);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState<'success' | 'error'>('success');

  const buildConfig = useCallback(
    (effectivePeriod: AllowancePeriod): AllowanceConfig => {
      const perUserAmounts: Record<string, number> = {};
      if (effectivePeriod !== 'disabled') {
        for (const p of childProfiles) {
          const raw = perChildExpanded ? perChildAmounts[p.id] : globalAmount;
          const amount = parseInt(raw ?? '', 10);
          perUserAmounts[p.id] = Number.isFinite(amount) && amount >= 0 ? amount : 0;
        }
      }
      return {
        period: effectivePeriod,
        dayOfWeek: 0,
        dayOfMonth: 1,
        monthlyDays: [],
        customRules: [],
        autoPayout: effectivePeriod === 'disabled' ? false : autoPayout,
        perUserAmounts,
        lastPaymentDate: null,
      };
    },
    [childProfiles, globalAmount, perChildAmounts, perChildExpanded, autoPayout]
  );

  const finishOnboarding = useCallback(async () => {
    try {
      await completeOnboarding();
    } catch {
      // Stamp failure shouldn't block navigation — the user will be
      // re-prompted on next login if it failed, and that's fine.
    }
    router.replace('/profile-select' as Href);
  }, [router]);

  const handleFinish = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await updateConfig(buildConfig(period));
      await finishOnboarding();
    } catch {
      setToastType('error');
      setToastMessage('Could not save allowance. You can configure it later from admin.');
      setToastVisible(true);
      // Still complete onboarding — don't trap the user on this screen for a
      // transient backend issue. They land at profile-select; allowance can
      // be set up later from admin.
      await finishOnboarding();
    } finally {
      setSubmitting(false);
    }
  }, [submitting, updateConfig, buildConfig, period, finishOnboarding]);

  const handleSkip = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await updateConfig(buildConfig('disabled'));
    } catch {
      // Same as finish: don't block navigation on a save hiccup.
    }
    await finishOnboarding();
    setSubmitting(false);
  }, [submitting, updateConfig, buildConfig, finishOnboarding]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />

      <View style={styles.heroSection}>
        <View style={styles.stepDots}>
          <View style={[styles.dot, styles.dotActive]} />
          <View style={[styles.dot, styles.dotActive]} />
          <View style={[styles.dot, styles.dotActive]} />
        </View>
        <View style={styles.emojiCircle}>
          <Text style={styles.emojiText}>💰</Text>
        </View>
        <Text variant="h2" style={styles.heroTitle}>
          Set up allowance
        </Text>
        <Text variant="body" style={styles.heroSubtitle}>
          How often kids get points for chores. Edit anytime later.
        </Text>
      </View>

      <View style={styles.content}>
        <View style={styles.body}>
          <Card style={styles.sectionCard}>
            <Text variant="bodySmall" style={styles.sectionLabel}>
              How often
            </Text>
            <SegmentedToggle options={PERIOD_OPTIONS} value={period} onChange={setPeriod} />
          </Card>

          <Card style={styles.sectionCard}>
            <Text variant="bodySmall" style={styles.sectionLabel}>
              Points per child
            </Text>
            {!perChildExpanded ? (
              <View style={styles.amountRow}>
                <RNTextInput
                  value={globalAmount}
                  onChangeText={setGlobalAmount}
                  keyboardType="number-pad"
                  style={styles.amountInput}
                  placeholder="0"
                  placeholderTextColor={Colors.textTertiary}
                />
                <Text variant="bodySmall" color={Colors.textSecondary}>
                  pts / {period}
                </Text>
              </View>
            ) : (
              <View style={styles.perChildList}>
                {childProfiles.map(p => (
                  <View key={p.id} style={styles.perChildRow}>
                    <Avatar
                      name={p.name}
                      size="sm"
                      backgroundColor={p.avatarColor}
                      imageUrl={p.avatarUrl}
                    />
                    <Text variant="body" style={styles.perChildName}>
                      {p.name}
                    </Text>
                    <RNTextInput
                      value={perChildAmounts[p.id] ?? ''}
                      onChangeText={text => setPerChildAmounts(prev => ({ ...prev, [p.id]: text }))}
                      keyboardType="number-pad"
                      style={styles.perChildAmount}
                      placeholder="0"
                      placeholderTextColor={Colors.textTertiary}
                    />
                    <Text variant="caption" color={Colors.textTertiary}>
                      pts
                    </Text>
                  </View>
                ))}
              </View>
            )}
            <Text
              variant="caption"
              color={Colors.primary}
              style={styles.expandLink}
              onPress={() => setPerChildExpanded(prev => !prev)}
            >
              {perChildExpanded ? 'Use one amount for everyone' : 'Customize per child'}
            </Text>
          </Card>

          <Card style={styles.sectionCard}>
            <View style={styles.toggleRow}>
              <View style={styles.toggleTextArea}>
                <Text variant="body">Auto-payout when due</Text>
                <Text variant="caption" color={Colors.textTertiary}>
                  Automatically send points each period instead of approving manually.
                </Text>
              </View>
              <ToggleSwitch value={autoPayout} onValueChange={setAutoPayout} />
            </View>
          </Card>
        </View>

        <View style={styles.footer}>
          <Button
            title={submitting ? 'Saving…' : 'Finish setup'}
            onPress={() => {
              setShowCheck(true);
              setTimeout(() => handleFinish(), 600);
            }}
            variant="primary"
            disabled={submitting}
            fullWidth
          />
          <Text
            variant="bodySmall"
            color={Colors.textTertiary}
            style={styles.skipLink}
            onPress={handleSkip}
          >
            Don&apos;t enable allowance
          </Text>
        </View>
      </View>

      {showCheck && (
        <View style={styles.checkOverlay} pointerEvents="none">
          <CheckmarkAnimation />
        </View>
      )}

      <Toast
        message={toastMessage}
        type={toastType}
        visible={toastVisible}
        onHide={() => setToastVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  heroSection: {
    backgroundColor: Colors.primaryLight + '22',
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xl,
    paddingHorizontal: Spacing.md,
    alignItems: 'center',
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    marginBottom: Spacing.md,
  } as ViewStyle,
  stepDots: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: Spacing.lg,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.border,
  },
  dotActive: {
    backgroundColor: Colors.primary,
    width: 24,
  },
  emojiCircle: {
    width: 80,
    height: 80,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  } as ViewStyle,
  emojiText: { fontSize: 40, lineHeight: 48 },
  heroTitle: {
    textAlign: 'center',
    color: Colors.textPrimary,
    marginBottom: Spacing.xs,
  },
  heroSubtitle: {
    textAlign: 'center',
    color: Colors.textSecondary,
    paddingHorizontal: Spacing.sm,
  },
  content: { flex: 1, paddingHorizontal: Spacing.md },
  body: { flex: 1 },
  sectionCard: {
    marginBottom: Spacing.sm,
    padding: Spacing.md,
  },
  sectionLabel: {
    color: Colors.textSecondary,
    marginBottom: Spacing.xs,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  amountInput: {
    width: 96,
    height: 48,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.sm,
    fontSize: 16,
    color: Colors.textPrimary,
  },
  perChildList: { gap: Spacing.xs },
  perChildRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  perChildName: { flex: 1 },
  perChildAmount: {
    width: 72,
    height: 40,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.sm,
    textAlign: 'right',
    fontSize: 14,
    color: Colors.textPrimary,
  },
  expandLink: { textDecorationLine: 'underline' },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    gap: Spacing.sm,
  } as ViewStyle,
  toggleTextArea: { flex: 1, gap: 2 },
  footer: {
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
    gap: Spacing.sm,
  },
  skipLink: { textAlign: 'center', textDecorationLine: 'underline', paddingVertical: Spacing.xs },
  checkOverlay: {
    position: 'absolute',
    bottom: 80,
    left: 0,
    right: 0,
    alignItems: 'center',
  } as ViewStyle,
});
