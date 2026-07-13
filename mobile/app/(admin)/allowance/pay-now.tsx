/**
 * Allowance Pay Now (Bryson #3) — ad-hoc early payout.
 *
 * Lists every member WITH a configured allowance amount, each with an editable
 * amount defaulting to their saved amount. Submitting pays them all at once via
 * the create-and-pay `pay-now` endpoint (one batch → idempotent), then the
 * last/next payment dates advance off the new paid records.
 */
import { useMemo, useState } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { format, parseISO } from 'date-fns';

import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useAllowanceStore, useProfileStore, useToastStore } from '../../../src/stores';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import { pointsToDollars } from '../../../src/utils/conversions';
import {
  Avatar,
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  PointStepper,
  ScreenHero,
  Text,
} from '../../../src/components/ui';

export default function AllowancePayNow() {
  const router = useRouter();
  const profiles = useProfileStore(s => s.profiles);
  const config = useAllowanceStore(s => s.config);
  const payNow = useAllowanceStore(s => s.payNow);

  // Bryson #7: pay-early-AND-skip. Default-CHECKED — paying early usually
  // means the upcoming scheduled payment shouldn't double up. Hidden for
  // CUSTOM periods (no clean period boundary — skip unsupported this
  // release; the server 400s as backstop) and when there's no computed next
  // date to skip (disabled/unschedulable configs).
  const skipSupported = config.period !== 'custom' && !!config.nextPaymentDate;
  const [skipNext, setSkipNext] = useState(true);
  const nextPaymentLabel = config.nextPaymentDate
    ? format(parseISO(config.nextPaymentDate), 'EEE, MMM d')
    : '';

  // D1: only members with a configured allowance amount are payable.
  const payableMembers = useMemo(
    () => profiles.filter(p => p.role === 'member' && (config.perUserAmounts[p.id] ?? 0) > 0),
    [profiles, config.perUserAmounts]
  );

  // Editable amount per user, defaulting to the saved allowance amount (D2: a
  // custom amount that differs from the saved one still pays the actual value).
  const [amounts, setAmounts] = useState<Record<string, number>>(() =>
    Object.fromEntries(payableMembers.map(m => [m.id, config.perUserAmounts[m.id] ?? 0]))
  );
  const [submitting, setSubmitting] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);

  const setAmount = (profileId: string, value: number) =>
    setAmounts(prev => ({ ...prev, [profileId]: value }));

  const payable = payableMembers
    .map(m => ({ profileId: m.id, amount: amounts[m.id] ?? 0 }))
    .filter(p => p.amount > 0);
  const totalPoints = payable.reduce((sum, p) => sum + p.amount, 0);

  const performPayout = async () => {
    setConfirmVisible(false);
    setSubmitting(true);
    try {
      await payNow(payable, { skipNext: skipSupported && skipNext });
      useToastStore.getState().show('Allowance paid', 'success');
      router.back();
    } catch (err) {
      apiErrorAlert(err, 'Could not pay allowance');
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero title="Pay Now" onBack={() => router.back()} />

      {payableMembers.length === 0 ? (
        <EmptyState
          icon="cash-outline"
          title="No allowances configured"
          message="Set an allowance amount for a member in Allowance Settings first."
        />
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
            <Text variant="bodySmall" color={Colors.textSecondary} style={styles.intro}>
              Pay allowance ahead of schedule. Amounts default to each member&apos;s saved allowance
              — adjust any before paying.
            </Text>

            {/* Bryson #7: top of the screen, above the member list, showing
                the ACTUAL computed next payment date. */}
            {skipSupported && (
              <View style={styles.skipCard}>
                <Checkbox
                  value={skipNext}
                  onChange={setSkipNext}
                  label={`Skip the next scheduled payment (${nextPaymentLabel})`}
                  description="Paying now covers it — the schedule moves to the following period."
                />
              </View>
            )}

            {payableMembers.map(member => {
              const amount = amounts[member.id] ?? 0;
              return (
                <View key={member.id} style={styles.memberCard}>
                  <View style={styles.memberHeader}>
                    <Avatar
                      name={member.name}
                      imageUrl={member.avatarUrl}
                      size="sm"
                      backgroundColor={member.avatarColor ?? undefined}
                    />
                    <View style={styles.memberInfo}>
                      <Text variant="body" weight="semiBold">
                        {member.name}
                      </Text>
                      <Text variant="bodySmall" color={Colors.textSecondary}>
                        {amount} pts (${pointsToDollars(amount)})
                      </Text>
                    </View>
                  </View>
                  <PointStepper value={amount} onChange={v => setAmount(member.id, v)} step={10} />
                </View>
              );
            })}

            <View style={styles.totalCard}>
              <Text variant="bodySmall" color={Colors.textSecondary}>
                Total
              </Text>
              <Text variant="h4" style={styles.totalSpacing}>
                {totalPoints} pts (${pointsToDollars(totalPoints)})
              </Text>
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <Button
              title={submitting ? 'Paying…' : `Pay ${totalPoints} Points Now`}
              onPress={() => setConfirmVisible(true)}
              disabled={submitting || payable.length === 0}
              fullWidth
            />
          </View>
        </>
      )}

      <ConfirmDialog
        visible={confirmVisible}
        title="Pay allowance now?"
        message={`Pay ${payable.length} member${payable.length === 1 ? '' : 's'} a total of ${totalPoints} pts ahead of schedule.`}
        confirmLabel="Pay Now"
        onConfirm={performPayout}
        onCancel={() => setConfirmVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  form: { padding: Spacing.md, paddingBottom: Spacing.xl },
  intro: { marginBottom: Spacing.md },
  skipCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    marginBottom: Spacing.sm,
    ...Shadows.sm,
  },
  memberCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.sm,
    ...Shadows.sm,
  },
  memberHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  memberInfo: { flex: 1, minWidth: 0 },
  totalCard: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginTop: Spacing.xs,
    alignItems: 'center',
  },
  totalSpacing: { marginTop: 4 },
  footer: {
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: Colors.surface,
  },
});
