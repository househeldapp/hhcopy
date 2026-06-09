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

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';

import { BorderRadius, Colors, Spacing } from '../../src/constants';
import {
  Avatar,
  Button,
  SegmentedToggle,
  Text,
  TextInput,
  Toast,
  ToggleSwitch,
} from '../../src/components/ui';
import { AllowanceCustomRules } from '../../src/components/allowance/AllowanceCustomRules';
import { pointsToDollars } from '../../src/utils/conversions';
import type { SetupAllowance } from '../../src/services/setup';
import type { MonthlyRule } from '../../src/types';
import { useSetupStore } from '../../src/stores';

type Period = NonNullable<SetupAllowance['period']>;

// QA-8: mirror the in-app (admin)/allowance/settings.tsx period selector
// exactly — including Disabled (replaces the old "Enable allowance" toggle)
// and Custom (the ordinal×weekday rule builder).
const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: 'disabled', label: 'None' }, // QA-9 #14: relabel (value stays 'disabled')
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'custom', label: 'Custom' },
];

function getOrdinalSuffix(n: number): string {
  if (n >= 11 && n <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function monthlyPreview(days: number[]): string {
  if (days.length === 0) return '';
  if (days.length === 1) return `${getOrdinalSuffix(days[0])} of every month`;
  if (days.length === 2)
    return `${getOrdinalSuffix(days[0])} and ${getOrdinalSuffix(days[1])} of every month`;
  return `${days.slice(0, -1).map(getOrdinalSuffix).join(', ')}, and ${getOrdinalSuffix(
    days[days.length - 1]
  )} of every month`;
}

// QA-3 Item 8: payout-day pickers. Index 0 = Monday to match the backend
// AllowanceConfig.day_of_week convention (mocks/allowance: "0=Mon") and
// the in-app (admin)/allowance/settings.tsx picker. Month grid stops at
// 28 to dodge the 30/31 short-month edge cases, same as the in-app grid.
const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTH_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

export default function SetupAllowanceScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const members = useSetupStore(s => s.members);
  const allowance = useSetupStore(s => s.allowance);
  const patch = useSetupStore(s => s.patch);

  const kids = useMemo(() => members.filter(m => m.role === 'member'), [members]);

  // QA-8: period drives everything (Disabled = off), mirroring in-app —
  // the separate "Enable allowance" toggle is gone. Fresh setup defaults to
  // Disabled (allowance is opt-in).
  // QA-9 #15 (HELD — pending Bryson confirm): default the period selector to
  // Custom. Reverses the shipped opt-in default-disabled.
  const [period, setPeriod] = useState<Period>((allowance.period ?? 'custom') as Period);
  const [customRules, setCustomRules] = useState<MonthlyRule[]>(allowance.custom_rules ?? []);
  // QA-9 #15: error popup when Continue is tapped on Custom with no rules.
  const [customError, setCustomError] = useState(false);
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    const seed: Record<string, string> = {};
    for (const kid of kids) {
      const prev = allowance.per_user_amounts?.[kid.name];
      seed[kid.name] = prev != null ? String(prev) : '';
    }
    return seed;
  });
  // QA-9 #16: auto-payout default lives in the store seed (EMPTY_ALLOWANCE,
  // ON) — read it directly so a deliberate OFF persists and fresh setups
  // default ON. (Previously `?? true` here was dead: the store seeded false.)
  const [autoPayout, setAutoPayout] = useState(allowance.auto_payout);
  // QA-3 Item 8: payout-day state. day_of_week defaults to Monday (0);
  // monthly days seed from saved config or default to the 1st (mirrors
  // the in-app editor's [1] default + min-1 invariant below).
  const [dayOfWeek, setDayOfWeek] = useState<number>(allowance.day_of_week ?? 0);
  const [monthlyDays, setMonthlyDays] = useState<number[]>(
    allowance.monthly_days && allowance.monthly_days.length > 0 ? allowance.monthly_days : [1]
  );

  // PR-FIX-5: keyboard-listener Done bar (the PR #198 SetupRewardEditor
  // pattern). Do NOT switch back to InputAccessoryView here: the per-kid
  // amount inputs would share one inputAccessoryViewID, which hits a known
  // RN ≥0.76 regression (facebook/react-native#47865 — the native bar
  // vanishes when focus moves between inputs sharing an ID).
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const toggleMonthDay = useCallback((day: number) => {
    setMonthlyDays(prev => {
      if (prev.includes(day)) {
        // Min-1 guard: monthly distribution must fire on at least one day.
        return prev.length > 1 ? prev.filter(d => d !== day) : prev;
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  }, []);

  // QA-8: points-only entry (UnitToggle removed). `amounts` stores point
  // strings; the dynamic "= $X" caption shows the dollar conversion.
  const displayValue = useCallback((kidName: string): string => amounts[kidName] ?? '', [amounts]);

  const handleAmountChange = useCallback((kidName: string, raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 6);
    setAmounts(prev => ({ ...prev, [kidName]: digits }));
  }, []);

  const handleContinue = useCallback(() => {
    if (period === 'disabled') {
      patch({ allowance: { period: 'disabled', auto_payout: false, per_user_amounts: {} } });
      router.push('/(setup)/review' as Href);
      return;
    }
    // QA-9 #15: Custom requires at least one rule — prompt rather than proceed
    // with an empty custom schedule (no auto-seed, no silent fallback to None).
    if (period === 'custom' && customRules.length === 0) {
      setCustomError(true);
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
        // day_of_week only matters for weekly; monthly_days only for
        // monthly; custom_rules only for custom (carried at claim).
        day_of_week: dayOfWeek,
        monthly_days: period === 'monthly' ? monthlyDays : [],
        custom_rules: period === 'custom' ? customRules : [],
      },
    });
    router.push('/(setup)/review' as Href);
  }, [period, amounts, autoPayout, dayOfWeek, monthlyDays, customRules, patch, router]);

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
    <SafeAreaView style={styles.safe} edges={['top']}>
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
          but the auto-pay row sat inside the now-shorter scroll area.
          PR-FIX-5: no keyboardVerticalOffset — the KAV's bottom edge sits
          at the screen bottom, so any offset over-pads by that amount and
          leaves dead space above the keyboard. */}
      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scrollGrow} keyboardShouldPersistTaps="handled">
          {/* PR-FIX-5: tap on any non-interactive area dismisses the keyboard
              (cross-platform fallback to the iOS Done bar below). Children
              that are responders (inputs, pills, toggles) win the touch, so
              only genuinely blank taps land here. */}
          <Pressable
            style={styles.content}
            onPress={() => Keyboard.dismiss()}
            accessible={false}
            testID="allowance-dismiss-area"
          >
            <Text variant="h2">Allowance (optional)</Text>
            <Text variant="body" color={Colors.textSecondary}>
              Set a recurring amount per kid. You can leave this off and turn it on later from
              settings.
            </Text>

            <View style={styles.card}>
              {/* QA-8: mirror in-app — period selector drives everything;
                Disabled is the off state (no separate Enable toggle). */}
              <View style={styles.fieldGroup}>
                <Text variant="caption" color={Colors.textSecondary}>
                  Distribution Period
                </Text>
                <SegmentedToggle
                  options={PERIOD_OPTIONS}
                  value={period}
                  onChange={setPeriod}
                  size="sm"
                  fullWidth
                />
              </View>

              {period === 'disabled' ? (
                <View style={styles.infoBox}>
                  <Ionicons name="information-circle" size={20} color={Colors.info} />
                  <Text variant="caption" color={Colors.textSecondary} style={styles.infoText}>
                    Allowance is currently disabled. Points are only earned through chores.
                  </Text>
                </View>
              ) : (
                <>
                  {/* Weekly → pick the payout day; monthly → day(s) of the
                    month; custom → ordinal×weekday rules. Mirrors in-app. */}
                  {period === 'weekly' ? (
                    <View style={styles.fieldGroup}>
                      <Text variant="caption" color={Colors.textSecondary}>
                        Distribute on:
                      </Text>
                      <View style={styles.dayRow}>
                        {DAYS_OF_WEEK.map((day, idx) => {
                          const selected = dayOfWeek === idx;
                          return (
                            <Pressable
                              key={day}
                              style={[styles.dayPill, selected && styles.dayPillActive]}
                              onPress={() => setDayOfWeek(idx)}
                              accessibilityRole="button"
                              accessibilityLabel={`Distribute on ${day}`}
                              accessibilityState={{ selected }}
                            >
                              <Text
                                variant="caption"
                                weight={selected ? 'semiBold' : 'medium'}
                                color={selected ? Colors.surface : Colors.textPrimary}
                              >
                                {day.slice(0, 3)}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}

                  {period === 'monthly' ? (
                    <View style={styles.fieldGroup}>
                      <Text variant="caption" color={Colors.textSecondary}>
                        Distribute on days:
                      </Text>
                      <View style={styles.monthGrid}>
                        {MONTH_DAYS.map(day => {
                          const selected = monthlyDays.includes(day);
                          return (
                            <Pressable
                              key={day}
                              style={[styles.monthCell, selected && styles.monthCellActive]}
                              onPress={() => toggleMonthDay(day)}
                              accessibilityRole="button"
                              accessibilityLabel={`Toggle day ${day}`}
                              accessibilityState={{ selected }}
                            >
                              <Text
                                variant="caption"
                                weight={selected ? 'semiBold' : 'medium'}
                                color={selected ? Colors.surface : Colors.textPrimary}
                              >
                                {day}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      {monthlyDays.length > 0 ? (
                        <Text
                          variant="caption"
                          color={Colors.textTertiary}
                          style={styles.previewText}
                        >
                          {monthlyPreview(monthlyDays)}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}

                  {period === 'custom' ? (
                    <View style={styles.fieldGroup}>
                      <AllowanceCustomRules value={customRules} onChange={setCustomRules} />
                    </View>
                  ) : null}

                  <View style={styles.fieldGroup}>
                    <Text variant="caption" color={Colors.textSecondary}>
                      Per-User Amounts
                    </Text>
                    {kids.length === 0 ? (
                      <Text variant="caption" color={Colors.textTertiary}>
                        No kids added yet — go back to step 1 to add some.
                      </Text>
                    ) : (
                      kids.map(kid => {
                        const points = parseInt(amounts[kid.name] ?? '', 10) || 0;
                        return (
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
                                placeholder="0"
                                keyboardType="numeric"
                              />
                              <Text
                                variant="caption"
                                color={Colors.secondary}
                                style={styles.amountDollar}
                                numberOfLines={1}
                                ellipsizeMode="tail"
                              >
                                = ${pointsToDollars(points)}
                              </Text>
                            </View>
                          </View>
                        );
                      })
                    )}
                  </View>

                  <View style={styles.toggleRow}>
                    <View style={styles.toggleLabel}>
                      <Text variant="body" weight="semiBold">
                        Auto-payout
                      </Text>
                      <Text variant="caption" color={Colors.textSecondary}>
                        {autoPayout
                          ? 'Automatic — points distributed automatically on schedule'
                          : "Manual — you'll be notified to approve each distribution"}
                      </Text>
                    </View>
                    <ToggleSwitch value={autoPayout} onValueChange={setAutoPayout} />
                  </View>
                </>
              )}
            </View>
          </Pressable>
        </ScrollView>

        {/* PR-FIX-4: single bottom-inset owner. SafeAreaView no longer adds a
            bottom edge; the CTA pads itself by the device inset (+ a small base)
            so notched devices clear the home indicator without the old
            inset+paddingBottom double-stack, and non-notched stay snug.
            PR-FIX-5: keyboard-aware — while the keyboard is up the CTA is no
            longer at the screen bottom, so the home-indicator inset would just
            be dead space above the keyboard; pad by the small base only. */}
        <View
          style={[
            styles.cta,
            { paddingBottom: keyboardOpen ? Spacing.xs : insets.bottom + Spacing.xs },
          ]}
        >
          <Button title="Continue" fullWidth onPress={handleContinue} />
          <Button title="Set up later" variant="ghost" fullWidth onPress={handleSkip} />
        </View>

        {/* PR-FIX-5: in-tree Done bar, sits directly above the open keyboard
            (iOS numeric keypads have no return key; see listener note above
            for why this is not an InputAccessoryView). */}
        {Platform.OS === 'ios' && keyboardOpen ? (
          <Pressable
            onPress={() => Keyboard.dismiss()}
            style={styles.keyboardDoneBar}
            accessibilityRole="button"
            accessibilityLabel="Dismiss keyboard"
          >
            <Text variant="button" color={Colors.primary}>
              Done
            </Text>
          </Pressable>
        ) : null}
      </KeyboardAvoidingView>
      {/* QA-9 #15: Custom-with-no-rules prompt (same voice as editor errors). */}
      <Toast
        message="Add at least one custom rule, or choose a different period."
        type="error"
        visible={customError}
        onHide={() => setCustomError(false)}
      />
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
  // PR-FIX-5: the scroll content is a full-height dismiss Pressable, so taps
  // on the blank area below the card also close the keyboard.
  scrollGrow: {
    flexGrow: 1,
  },
  content: {
    flexGrow: 1,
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
  // QA-3 Item 8: weekly day pills + monthly day grid. Mirrors the
  // SetupChoreEditor weekly/monthly pickers for visual consistency.
  dayRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    flexWrap: 'wrap',
  },
  dayPill: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.circle,
    borderWidth: 1,
    borderColor: Colors.border,
    minWidth: 44,
    alignItems: 'center',
  },
  dayPillActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xxsPlus,
  },
  monthCell: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthCellActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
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
    // Column so the "= $X" caption sits under the input (mirrors in-app).
    width: 120,
    flexShrink: 0,
    gap: 2,
  },
  amountDollar: {
    textAlign: 'right',
  },
  infoBox: {
    flexDirection: 'row',
    gap: Spacing.xs,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
  },
  infoText: {
    flex: 1,
  },
  previewText: {
    fontStyle: 'italic',
    marginTop: Spacing.xs,
  },
  cta: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
    // paddingBottom is applied dynamically (PR-FIX-4 single inset owner,
    // PR-FIX-5 keyboard-aware) so it isn't double-counted with a SafeAreaView
    // bottom edge or stacked against the open keyboard.
    gap: Spacing.xs,
  },
  // PR-FIX-5: mirrors SetupRewardEditor's keyboardDoneBar (PR #198).
  keyboardDoneBar: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    backgroundColor: Colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    alignItems: 'flex-end',
  },
});
