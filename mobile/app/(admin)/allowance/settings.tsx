import { useState, useEffect } from 'react';
import { View, StyleSheet, ScrollView, StatusBar, Pressable } from 'react-native';
import { addDays, addMonths, parseISO } from 'date-fns';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useProfileStore, useAllowanceStore } from '../../../src/stores';
import { useUnsavedChangesGuard } from '../../../src/hooks';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import { pointsToDollars } from '../../../src/utils/conversions';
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
} from '../../../src/components/ui';
import { dollarsToPoints } from '../../../src/utils/conversions';

const PER_USER_ACCESSORY_ID = 'allowance-per-user-amount-done';
import { TutorialPopup } from '../../../src/components/tutorial/TutorialPopup';
import {
  AllowancePeriod,
  AllowanceConfig as AllowanceConfigType,
} from '../../../src/mocks/allowance';
import type { MonthlyRule } from '../../../src/types';

const MONTH_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

const ORDINALS = [
  { value: 1, label: '1st' },
  { value: 2, label: '2nd' },
  { value: 3, label: '3rd' },
  { value: 4, label: '4th' },
  { value: 5, label: 'Last' },
];

const DAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES_FULL = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
const ORDINAL_LABELS = ['1st', '2nd', '3rd', '4th', 'Last'];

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

const DATE_FORMAT: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
};

function computeNextPaymentDate(lastDate: Date, period: AllowancePeriod): Date {
  switch (period) {
    case 'daily':
      return addDays(lastDate, 1);
    case 'weekly':
      return addDays(lastDate, 7);
    case 'monthly':
      return addMonths(lastDate, 1);
    default:
      return lastDate;
  }
}

function PaymentSchedule({
  period,
  config,
}: {
  period: AllowancePeriod;
  config: AllowanceConfigType;
}) {
  const lastPayment = config.lastPaymentDate ? parseISO(config.lastPaymentDate) : null;
  const nextPayment = lastPayment ? computeNextPaymentDate(lastPayment, period) : null;

  return (
    <View style={scheduleStyles.container}>
      <Text style={scheduleStyles.title}>Payment Schedule</Text>
      <View style={scheduleStyles.row}>
        <Text style={scheduleStyles.label}>Last payment:</Text>
        <Text style={scheduleStyles.date}>
          {lastPayment ? lastPayment.toLocaleDateString('en-US', DATE_FORMAT) : 'None yet'}
        </Text>
      </View>
      {nextPayment && (
        <View style={scheduleStyles.row}>
          <Text style={scheduleStyles.label}>Next payment:</Text>
          <Text style={scheduleStyles.nextDate}>
            {nextPayment.toLocaleDateString('en-US', DATE_FORMAT)}
          </Text>
        </View>
      )}
    </View>
  );
}

const scheduleStyles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginHorizontal: Spacing.md,
    marginTop: Spacing.sm,
    gap: Spacing.xs,
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 28,
  },
  label: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textSecondary,
  },
  date: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textPrimary,
  },
  nextDate: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.info,
  },
});

const PERIODS: { value: AllowancePeriod; label: string }[] = [
  { value: 'disabled', label: 'Disabled' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'custom', label: 'Custom' },
];

const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function AllowanceSettingsScreen() {
  const router = useRouter();
  const profiles = useProfileStore(s => s.profiles);
  const { config, updateConfig, load, pendingPayments } = useAllowanceStore();

  useEffect(() => {
    load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [period, setPeriod] = useState(config.period);
  const [dayOfWeek, setDayOfWeek] = useState(config.dayOfWeek);
  // Seed multi-select from legacy single-day on first mount, so existing
  // configs surface their old day in the grid rather than appearing empty.
  const [monthlyDays, setMonthlyDays] = useState<number[]>(() => {
    if (config.monthlyDays.length > 0) return config.monthlyDays;
    if (config.dayOfMonth) return [config.dayOfMonth];
    return [1];
  });
  const [customRules, setCustomRules] = useState<MonthlyRule[]>(config.customRules);
  const [submitting, setSubmitting] = useState(false);
  const [ruleOrdinal, setRuleOrdinal] = useState(1);
  const [ruleDayOfWeek, setRuleDayOfWeek] = useState(1);
  const [autoPayout, setAutoPayout] = useState(config.autoPayout);
  const [amounts, setAmounts] = useState<Record<string, number>>(config.perUserAmounts);
  // Phase 3 hotfix 7 (Item 6): unit toggle for the per-user amount
  // inputs. Storage stays points-canonical; the toggle only changes
  // input display + onChangeText conversion.
  const [unitMode, setUnitMode] = useState<UnitMode>('pts');

  // Re-seed local form state whenever the store config changes (e.g. async
  // hydration from `loadFromApi` after a hard refresh). useState initializers
  // only fire once at mount, so without this the form sticks at EMPTY_CONFIG
  // defaults even after the saved config arrives from the backend.
  useEffect(() => {
    setPeriod(config.period);
    setDayOfWeek(config.dayOfWeek);
    setMonthlyDays(
      config.monthlyDays.length > 0
        ? config.monthlyDays
        : config.dayOfMonth
          ? [config.dayOfMonth]
          : [1]
    );
    setCustomRules(config.customRules);
    setAutoPayout(config.autoPayout);
    setAmounts(config.perUserAmounts);
  }, [config]);

  // Diff vs the loaded config. amounts is a Record so we compare key
  // count + per-key values; the other length-1 changes (period,
  // dayOfWeek, autoPayout) catch the high-frequency knobs.
  const amountsChanged =
    Object.keys(amounts).length !== Object.keys(config.perUserAmounts).length ||
    Object.entries(amounts).some(([k, v]) => config.perUserAmounts[k] !== v);
  const isDirty =
    !submitting &&
    (period !== config.period ||
      dayOfWeek !== config.dayOfWeek ||
      autoPayout !== config.autoPayout ||
      monthlyDays.length !== (config.monthlyDays.length || (config.dayOfMonth ? 1 : 1)) ||
      customRules.length !== config.customRules.length ||
      amountsChanged);
  useUnsavedChangesGuard(isDirty);

  const members = profiles.filter(p => p.role === 'member');
  const hasPending = pendingPayments.some(p => p.status === 'pending');

  const addCustomRule = () => {
    const exists = customRules.some(
      r => r.ordinal === ruleOrdinal && r.dayOfWeek === ruleDayOfWeek
    );
    if (exists) return;
    setCustomRules([...customRules, { ordinal: ruleOrdinal, dayOfWeek: ruleDayOfWeek }]);
  };

  const removeCustomRule = (index: number) => {
    setCustomRules(customRules.filter((_, i) => i !== index));
  };

  const handleSave = async () => {
    setSubmitting(true);
    try {
      await updateConfig({
        period,
        dayOfWeek,
        // Keep the legacy single-day field synced to the first selected day so
        // back-end consumers that still read day_of_month don't break.
        dayOfMonth: monthlyDays[0] ?? 1,
        monthlyDays,
        customRules,
        autoPayout,
        perUserAmounts: amounts,
        lastPaymentDate: config.lastPaymentDate,
      });
      router.back();
    } catch (err) {
      apiErrorAlert(err, 'Failed to save settings');
      setSubmitting(false);
    }
  };

  const setAmount = (profileId: string, raw: string) => {
    // Tap-to-type input — keep digits only, cap at 6 (matches setup-flow
    // amount field). Empty input falls through to 0 so the dollar caption
    // doesn't render NaN; explicit 0 lets a parent zero-out a kid's
    // allowance temporarily without removing them from the config.
    if (unitMode === 'pts') {
      const digits = raw.replace(/\D/g, '').slice(0, 6);
      const next = digits === '' ? 0 : parseInt(digits, 10);
      setAmounts(prev => ({ ...prev, [profileId]: next }));
    } else {
      // Dollars mode: accept decimals, convert to points internally.
      const cleaned = raw.replace(/[^0-9.]/g, '').slice(0, 8);
      const next = cleaned === '' ? 0 : dollarsToPoints(cleaned);
      setAmounts(prev => ({ ...prev, [profileId]: next }));
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Allowance Settings</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={styles.form}>
        {/* Pending distribution link */}
        {hasPending && (
          <Pressable
            style={styles.pendingBanner}
            onPress={() => router.push('/(admin)/allowance/distribute' as Href)}
          >
            <Ionicons name="alert-circle" size={20} color={Colors.warning} />
            <Text style={styles.pendingText}>Pending Distribution — Tap to review</Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.warning} />
          </Pressable>
        )}

        {/* Period selector */}
        <Text style={styles.sectionTitle}>Distribution Period</Text>
        <SegmentedToggle options={PERIODS} value={period} onChange={setPeriod} size="sm" />

        {period === 'disabled' && (
          <View style={styles.infoBox}>
            <Ionicons name="information-circle" size={20} color={Colors.info} />
            <Text style={styles.infoText}>
              Allowance is currently disabled. Points are only earned through chores.
            </Text>
          </View>
        )}

        {period === 'weekly' && (
          <>
            <Text style={styles.label}>Distribute on:</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.dayRow}>
              {DAYS_OF_WEEK.map((day, idx) => (
                <Pressable
                  key={day}
                  style={[styles.dayPill, dayOfWeek === idx && styles.dayPillActive]}
                  onPress={() => setDayOfWeek(idx)}
                >
                  <Text style={[styles.dayPillText, dayOfWeek === idx && styles.dayPillTextActive]}>
                    {day.slice(0, 3)}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </>
        )}

        {period === 'monthly' && (
          <>
            <Text style={styles.label}>Distribute on days:</Text>
            <View style={styles.monthGrid}>
              {MONTH_DAYS.map(day => {
                const isActive = monthlyDays.includes(day);
                return (
                  <Pressable
                    key={day}
                    onPress={() => {
                      if (isActive) {
                        // Min-1 guard: monthly distribution must fire on at least one day.
                        if (monthlyDays.length > 1) {
                          setMonthlyDays(monthlyDays.filter(d => d !== day));
                        }
                      } else {
                        setMonthlyDays([...monthlyDays, day].sort((a, b) => a - b));
                      }
                    }}
                    style={[styles.monthDayCell, isActive && styles.monthDayCellActive]}
                    accessibilityRole="button"
                  >
                    <Text
                      style={[styles.monthDayCellText, isActive && styles.monthDayCellTextActive]}
                    >
                      {day}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {monthlyDays.length > 0 && (
              <Text style={styles.previewText}>
                {monthlyDays.length === 1
                  ? `${getOrdinalSuffix(monthlyDays[0])} of every month`
                  : monthlyDays.length === 2
                    ? `${getOrdinalSuffix(monthlyDays[0])} and ${getOrdinalSuffix(monthlyDays[1])} of every month`
                    : `${monthlyDays
                        .slice(0, -1)
                        .map(getOrdinalSuffix)
                        .join(', ')}, and ${getOrdinalSuffix(
                        monthlyDays[monthlyDays.length - 1]
                      )} of every month`}
              </Text>
            )}
          </>
        )}

        {period === 'custom' && (
          <>
            <Text style={styles.label}>Schedule rules:</Text>
            {customRules.length > 0 && (
              <View style={styles.ruleChips}>
                {customRules.map((rule, idx) => (
                  <View key={`${rule.ordinal}-${rule.dayOfWeek}`} style={styles.ruleChip}>
                    <Text style={styles.ruleChipText}>
                      {ORDINAL_LABELS[rule.ordinal - 1]} {DAY_NAMES_FULL[rule.dayOfWeek]}
                    </Text>
                    <Pressable
                      onPress={() => removeCustomRule(idx)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Remove rule"
                    >
                      <Ionicons name="close-circle" size={18} color={Colors.error} />
                    </Pressable>
                  </View>
                ))}
              </View>
            )}

            <View style={styles.addRuleSection}>
              <Text style={styles.addRuleLabel}>Add rule:</Text>
              <View style={styles.addRuleRow}>
                {ORDINALS.map(o => {
                  const isActive = ruleOrdinal === o.value;
                  return (
                    <Pressable
                      key={o.value}
                      onPress={() => setRuleOrdinal(o.value)}
                      style={[styles.ruleSelectChip, isActive && styles.ruleSelectChipActive]}
                      accessibilityRole="button"
                    >
                      <Text
                        style={[
                          styles.ruleSelectChipText,
                          isActive && styles.ruleSelectChipTextActive,
                        ]}
                      >
                        {o.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.addRuleRow}>
                {DAY_NAMES_SHORT.map((label, index) => {
                  const isActive = ruleDayOfWeek === index;
                  return (
                    <Pressable
                      key={index}
                      onPress={() => setRuleDayOfWeek(index)}
                      style={[styles.ruleSelectChip, isActive && styles.ruleSelectChipActive]}
                      accessibilityRole="button"
                    >
                      <Text
                        style={[
                          styles.ruleSelectChipText,
                          isActive && styles.ruleSelectChipTextActive,
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Pressable
                onPress={addCustomRule}
                style={styles.addRuleButton}
                accessibilityRole="button"
              >
                <Ionicons name="add-circle" size={20} color={Colors.primary} />
                <Text style={styles.addRuleButtonText}>Add Rule</Text>
              </Pressable>
            </View>

            {customRules.length > 0 && (
              <Text style={styles.previewText}>
                {customRules
                  .map(r => `${ORDINAL_LABELS[r.ordinal - 1]} ${DAY_NAMES_FULL[r.dayOfWeek]}`)
                  .join(' and ')}{' '}
                of every month
              </Text>
            )}

            {customRules.length === 0 && (
              <View style={styles.infoBox}>
                <Ionicons name="information-circle" size={20} color={Colors.info} />
                <Text style={styles.infoText}>
                  Add at least one rule (e.g. &quot;2nd Tuesday&quot;) for distribution to fire.
                </Text>
              </View>
            )}
          </>
        )}

        {period !== 'disabled' && (
          <>
            {/* Auto-payout */}
            <View style={styles.toggleRow}>
              <View style={styles.toggleInfo}>
                <Text style={styles.toggleLabel}>Auto-payout</Text>
                <Text style={styles.toggleHelper}>
                  {autoPayout
                    ? 'Automatic — points distributed automatically on schedule'
                    : "Manual — you'll be notified to approve each distribution"}
                </Text>
              </View>
              <ToggleSwitch value={autoPayout} onValueChange={setAutoPayout} />
            </View>

            {/* Per-user amounts — tap-to-type input mirrors the per-user
                price entry on /(admin)/rewards/create.tsx. Phase 3
                hotfix 7 (Item 6): unit toggle lets the parent enter in
                pts OR dollars; storage stays points-canonical. */}
            <View style={styles.perUserHeaderRow}>
              <Text style={styles.sectionTitle}>Per-User Amounts</Text>
              <UnitToggle value={unitMode} onChange={setUnitMode} />
            </View>
            {members.map(member => {
              const amount = amounts[member.id] ?? 0;
              const dollarValue = pointsToDollars(amount);
              const displayed =
                amount === 0
                  ? ''
                  : unitMode === 'dollars'
                    ? pointsToDollars(amount)
                    : String(amount);
              return (
                <View key={member.id} style={styles.userRow}>
                  <Avatar
                    name={member.name}
                    imageUrl={member.avatarUrl}
                    size="sm"
                    backgroundColor={member.avatarColor ?? undefined}
                  />
                  <Text style={styles.userName}>{member.name}</Text>
                  {/* Phase 3 hotfix 10 Item 1: column flex so the gold
                      "= $X" caption hangs below the input rather than
                      competing for row width. Long values like
                      "= $99999.99" used to push past the wrap. */}
                  <View style={styles.amountInputWrap}>
                    <TextInput
                      value={displayed}
                      onChangeText={raw => setAmount(member.id, raw)}
                      placeholder={unitMode === 'dollars' ? '0.00' : '0'}
                      keyboardType={unitMode === 'dollars' ? 'decimal-pad' : 'numeric'}
                      inputAccessoryViewID={PER_USER_ACCESSORY_ID}
                    />
                    <Text style={styles.amountDollar} numberOfLines={1} ellipsizeMode="tail">
                      = ${dollarValue}
                    </Text>
                  </View>
                </View>
              );
            })}

            {/* Info box */}
            <View style={styles.infoBox}>
              <Text style={styles.infoText}>
                Allowance works alongside chore reward points. Children earn points from both
                sources.
              </Text>
            </View>
          </>
        )}

        {/* Payment Schedule */}
        {period !== 'disabled' && <PaymentSchedule period={period} config={config} />}

        {/* Nav links */}
        <View style={styles.navLinks}>
          <Pressable
            style={styles.navLink}
            onPress={() => router.push('/(admin)/allowance/distribute' as Href)}
          >
            <Text style={styles.navLinkText}>Manage Distribution</Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
          </Pressable>
          <Pressable
            style={styles.navLink}
            onPress={() => router.push('/(admin)/allowance/adjust' as Href)}
          >
            <Text style={styles.navLinkText}>Adjust Points</Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
          </Pressable>
        </View>

        <Button
          title={submitting ? 'Saving…' : 'Save Settings'}
          onPress={handleSave}
          disabled={submitting}
          fullWidth
        />
      </ScrollView>
      <TutorialPopup tutorialId="allowance_view" />
      <KeyboardDoneAccessory nativeID={PER_USER_ACCESSORY_ID} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backButton: { width: 44, height: 44, justifyContent: 'center' },
  headerTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  form: { padding: Spacing.md, paddingBottom: Spacing.xl },
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.warningLight,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.md,
  },
  pendingText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.warning,

    flex: 1,
  },
  perUserHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textSecondary,
    marginTop: Spacing.sm,
    marginBottom: 4,
  },
  dayRow: { flexDirection: 'row', marginVertical: Spacing.xs },
  dayPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: 'transparent',
    marginRight: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  dayPillActive: {
    backgroundColor: Colors.surface,
    borderColor: Colors.primary,
  },
  dayPillText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textSecondary,
  },
  dayPillTextActive: {
    color: Colors.primary,
    fontFamily: 'Nunito_600SemiBold',
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
    marginVertical: Spacing.xs,
  },
  stepperButton: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.surfaceSecondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepperValueText: {
    fontSize: 20,
    lineHeight: 28,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 52,
    marginTop: Spacing.sm,
  },
  toggleInfo: { flex: 1, marginRight: Spacing.sm },
  toggleLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
  },
  toggleHelper: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textTertiary,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    ...Shadows.sm,
  },
  userName: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
    flex: 1,
    marginLeft: Spacing.xs,
  },
  amountInputWrap: {
    // Column-flex so the dollar caption stacks under the input rather
    // than competing with it horizontally. Width unchanged so existing
    // row layout (Avatar + name + input column) keeps its proportions.
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 2,
    width: 140,
  },
  amountText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_700Bold',
    color: Colors.textPrimary,
  },
  amountDollar: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Nunito_500Medium',
    color: Colors.secondary,
    textAlign: 'right',
  },
  infoBox: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginTop: Spacing.sm,
  },
  infoText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textSecondary,
    flex: 1,
  },
  navLinks: { marginTop: Spacing.md, marginBottom: Spacing.md },
  navLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    minHeight: 44,
  },
  navLinkText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.primary,
  },

  // Monthly 28-box grid (#11)
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginVertical: Spacing.xs,
  },
  monthDayCell: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthDayCellActive: {
    backgroundColor: Colors.primary,
  },
  monthDayCellText: {
    fontSize: 13,
    lineHeight: 16,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textSecondary,
  },
  monthDayCellTextActive: {
    color: Colors.white,
    fontFamily: 'Nunito_600SemiBold',
  },
  previewText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textTertiary,
    fontStyle: 'italic',
    marginTop: Spacing.xs,
  },

  // Custom rules editor (#8)
  ruleChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginVertical: Spacing.xs,
  },
  ruleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: Spacing.sm,
    paddingRight: 6,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
    minHeight: 36,
  },
  ruleChipText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.white,
  },
  addRuleSection: {
    gap: Spacing.xs,
    marginTop: Spacing.sm,
    padding: Spacing.sm,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
  },
  addRuleLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textSecondary,
  },
  addRuleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  ruleSelectChip: {
    paddingHorizontal: Spacing.sm,
    height: 36,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 44,
  },
  ruleSelectChipActive: {
    backgroundColor: Colors.primary,
  },
  ruleSelectChipText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textSecondary,
  },
  ruleSelectChipTextActive: {
    color: Colors.white,
    fontFamily: 'Nunito_600SemiBold',
  },
  addRuleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: Spacing.sm,
    minHeight: 44,
  },
  addRuleButtonText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.primary,
  },
});
