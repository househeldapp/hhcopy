/**
 * /(setup)/allowance — optional allowance config.
 *
 * Backend stores per_user_amounts keyed by member NAME during setup —
 * Profile UUIDs don't exist until signup-and-claim creates them, so we
 * use the only stable identifier available pre-creation. The backend
 * resolves names to fresh Profile IDs inside the atomic claim
 * transaction.
 *
 * "Skip" sets period=disabled + empty amounts; everything else gets
 * Continue.
 */

import { useCallback, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';

import { BorderRadius, Colors, Spacing } from '../../src/constants';
import {
  Avatar,
  Button,
  KeyboardDoneAccessory,
  SegmentedToggle,
  Text,
  TextInput,
  ToggleSwitch,
  UnitToggle,
  type UnitMode,
} from '../../src/components/ui';
import { dollarsToPoints, pointsToDollars } from '../../src/utils/conversions';

const AMOUNT_ACCESSORY_ID = 'setup-allowance-amount-done';
import type { SetupAllowance } from '../../src/services/setup';
import { useSetupStore } from '../../src/stores';

type Period = NonNullable<SetupAllowance['period']>;

const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'daily', label: 'Daily' },
];

export default function SetupAllowanceScreen() {
  const router = useRouter();
  const members = useSetupStore(s => s.members);
  const allowance = useSetupStore(s => s.allowance);
  const patch = useSetupStore(s => s.patch);

  const kids = useMemo(() => members.filter(m => m.role === 'member'), [members]);

  const [enabled, setEnabled] = useState((allowance.period ?? 'disabled') !== 'disabled');
  const [period, setPeriod] = useState<Period>(
    (allowance.period && allowance.period !== 'disabled' ? allowance.period : 'weekly') as Period
  );
  // Phase 3 hotfix 7 (Item 6): amounts are stored as point strings
  // regardless of which unit the user typed in. The unit toggle changes
  // both the displayed input value AND which converter runs on
  // onChangeText. Default to pts since that's the canonical household
  // currency. One toggle per screen (not per kid) — kids are entered
  // in series in the same unit.
  const [unitMode, setUnitMode] = useState<UnitMode>('pts');
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    const seed: Record<string, string> = {};
    for (const kid of kids) {
      const prev = allowance.per_user_amounts?.[kid.name];
      seed[kid.name] = prev != null ? String(prev) : '';
    }
    return seed;
  });
  const [autoPayout, setAutoPayout] = useState(allowance.auto_payout ?? false);

  // The stored string in `amounts` is ALWAYS points. When dollarsMode
  // is on, render it as dollars; persist back through dollarsToPoints
  // so the canonical points value is what hits setupStore.
  const displayValue = useCallback(
    (kidName: string): string => {
      const stored = amounts[kidName] ?? '';
      if (stored === '') return '';
      const points = parseInt(stored, 10) || 0;
      if (unitMode === 'dollars') return pointsToDollars(points);
      return String(points);
    },
    [amounts, unitMode]
  );

  const handleAmountChange = useCallback(
    (kidName: string, raw: string) => {
      if (unitMode === 'pts') {
        const digits = raw.replace(/\D/g, '').slice(0, 6);
        setAmounts(prev => ({ ...prev, [kidName]: digits }));
      } else {
        // Dollars mode — allow one decimal point + up to 2 decimals
        const cleaned = raw.replace(/[^0-9.]/g, '').slice(0, 8);
        const points = cleaned === '' ? 0 : dollarsToPoints(cleaned);
        setAmounts(prev => ({ ...prev, [kidName]: cleaned === '' ? '' : String(points) }));
      }
    },
    [unitMode]
  );

  const handleContinue = useCallback(() => {
    if (!enabled) {
      patch({ allowance: { period: 'disabled', auto_payout: false, per_user_amounts: {} } });
      router.push('/(setup)/review' as Href);
      return;
    }
    const per_user_amounts: Record<string, number> = {};
    for (const [name, str] of Object.entries(amounts)) {
      const n = parseInt(str, 10);
      if (!Number.isNaN(n) && n > 0) per_user_amounts[name] = n;
    }
    patch({
      allowance: {
        period,
        auto_payout: autoPayout,
        per_user_amounts,
      },
    });
    router.push('/(setup)/review' as Href);
  }, [enabled, period, amounts, autoPayout, patch, router]);

  // Phase 3 hotfix 9 Item 5: explicit "Set up later" skip button per
  // Bryson's spec. Routes forward the same as Continue-with-toggle-off
  // but makes the optional nature of this step visible rather than
  // requiring the user to discover the implicit "leave it off + tap
  // Continue" path.
  const handleSkip = useCallback(() => {
    patch({ allowance: { period: 'disabled', auto_payout: false, per_user_amounts: {} } });
    router.push('/(setup)/review' as Href);
  }, [patch, router]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text variant="caption" color={Colors.textSecondary}>
          Step 4 of 5
        </Text>
      </View>

      {/* KeyboardAvoidingView keeps the auto-payout toggle reachable
          above the iOS numeric keyboard when amount inputs are focused.
          Bryson reported the toggle disappeared behind the keyboard on
          his iPhone — the screen-bottom Continue button stayed visible
          but the auto-pay row sat inside the now-shorter scroll area. */}
      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 24 : 0}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text variant="h2">Allowance (optional)</Text>
          <Text variant="body" color={Colors.textSecondary}>
            Set a recurring amount per kid. You can leave this off and turn it on later from
            settings.
          </Text>

          <View style={styles.card}>
            <View style={styles.toggleRow}>
              <Text variant="body" weight="semiBold">
                Enable allowance
              </Text>
              <ToggleSwitch value={enabled} onValueChange={setEnabled} />
            </View>

            {enabled ? (
              <>
                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    How often
                  </Text>
                  <SegmentedToggle
                    options={PERIOD_OPTIONS}
                    value={period}
                    onChange={setPeriod}
                    fullWidth
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <View style={styles.amountHeaderRow}>
                    <Text variant="caption" color={Colors.textSecondary}>
                      Amount per kid
                    </Text>
                    <UnitToggle value={unitMode} onChange={setUnitMode} />
                  </View>
                  {kids.length === 0 ? (
                    <Text variant="caption" color={Colors.textTertiary}>
                      No kids added yet — go back to step 1 to add some.
                    </Text>
                  ) : (
                    kids.map(kid => (
                      <View key={kid.name} style={styles.amountRow}>
                        <Avatar
                          name={kid.name}
                          size="sm"
                          backgroundColor={kid.avatar_color ?? undefined}
                        />
                        <Text
                          variant="body"
                          style={styles.amountName}
                          numberOfLines={1}
                          ellipsizeMode="tail"
                        >
                          {kid.name}
                        </Text>
                        <View style={styles.amountInputWrap}>
                          <TextInput
                            value={displayValue(kid.name)}
                            onChangeText={value => handleAmountChange(kid.name, value)}
                            placeholder={unitMode === 'dollars' ? '0.00' : '0'}
                            keyboardType={unitMode === 'dollars' ? 'decimal-pad' : 'numeric'}
                            inputAccessoryViewID={AMOUNT_ACCESSORY_ID}
                          />
                        </View>
                      </View>
                    ))
                  )}
                </View>

                <View style={styles.toggleRow}>
                  <View style={styles.toggleLabel}>
                    <Text variant="body" weight="semiBold">
                      Auto-pay on due day
                    </Text>
                    <Text variant="caption" color={Colors.textSecondary}>
                      Skip manual approvals each cycle.
                    </Text>
                  </View>
                  <ToggleSwitch value={autoPayout} onValueChange={setAutoPayout} />
                </View>
              </>
            ) : null}
          </View>
        </ScrollView>

        <View style={styles.cta}>
          <Button title="Continue" fullWidth onPress={handleContinue} />
          <Button title="Set up later" variant="ghost" fullWidth onPress={handleSkip} />
        </View>
      </KeyboardAvoidingView>
      <KeyboardDoneAccessory nativeID={AMOUNT_ACCESSORY_ID} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  kav: { flex: 1 },
  header: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    gap: Spacing.md,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  toggleLabel: {
    flex: 1,
    gap: Spacing.xxs,
  },
  fieldGroup: {
    gap: Spacing.xs,
  },
  amountHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  amountName: {
    flex: 1,
    minWidth: 0,
  },
  amountInputWrap: {
    width: 96,
    flexShrink: 0,
  },
  cta: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
    gap: Spacing.xs,
  },
});
