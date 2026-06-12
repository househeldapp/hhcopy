import React, { useState, useId } from 'react';
import { View, Pressable, TextInput as RNTextInput, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius } from '../../constants';
import { DateWheelPicker } from '../ui/DateWheelPicker';
import { Text, SegmentedToggle, KeyboardDoneAccessory } from '../ui';
import type { MonthlyRule } from '../../types';

interface RecurrenceConfigProps {
  scheduleType: 'recurring' | 'on_request';
  recurrencePattern: 'daily' | 'weekly' | 'monthly' | 'custom';
  recurrenceInterval: number;
  recurrenceDays: number[];
  completeByTime: string;
  monthlyDays: number[];
  monthlyRules: MonthlyRule[];
  // δ-3 #11: start_date support.
  startDate: string | null;
  onChangeStartDate: (date: string) => void;
  // δ-3 #11: when true, the schedule UI's pattern/interval pickers are
  // hidden — chore won't auto-generate instances. For on-request chores
  // the parent defaults this to true (preserves on-demand-only behaviour
  // pre-δ-3); for recurring chores it defaults to false.
  neverRecur: boolean;
  onChangeNeverRecur: (next: boolean) => void;
  onChangePattern: (p: string) => void;
  onChangeInterval: (n: number) => void;
  onChangeDays: (days: number[]) => void;
  onChangeTime: (time: string) => void;
  onChangeMonthlyDays: (days: number[]) => void;
  onChangeMonthlyRules: (rules: MonthlyRule[]) => void;
}

const PATTERN_OPTIONS: { value: string; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'custom', label: 'Custom' },
];

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

const ORDINALS = [
  { value: 1, label: '1st' },
  { value: 2, label: '2nd' },
  { value: 3, label: '3rd' },
  { value: 4, label: '4th' },
  // "Last" is ordinal -1 — a true last-occurrence (resolves to the 4th or 5th
  // per month). Was 5, which silently never fired in a 4-occurrence month.
  { value: -1, label: 'Last' },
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
const ORDINAL_LABELS = ['1st', '2nd', '3rd', '4th'];

// Map a stored ordinal to its chip label. -1 = "Last"; 5 is treated as "Last"
// too for any legacy/in-flight data not yet remapped by the migration.
function ordinalLabel(ordinal: number): string {
  return ordinal === -1 || ordinal === 5 ? 'Last' : (ORDINAL_LABELS[ordinal - 1] ?? '');
}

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

export const RecurrenceConfig: React.FC<RecurrenceConfigProps> = ({
  scheduleType,
  recurrencePattern,
  recurrenceInterval,
  recurrenceDays,
  completeByTime,
  monthlyDays,
  monthlyRules,
  startDate,
  onChangeStartDate,
  neverRecur,
  onChangeNeverRecur,
  onChangePattern,
  onChangeInterval,
  onChangeDays,
  onChangeTime,
  onChangeMonthlyDays,
  onChangeMonthlyRules,
}) => {
  // Phase 3 hotfix 9 Item 7: sentinel defaults so no ordinal/day
  // chip renders as active until the user explicitly taps both.
  // Bryson reported the "1st" + "Mon" pre-highlight read as "already
  // configured" and silently committed a phantom rule on Add.
  const [ruleOrdinal, setRuleOrdinal] = useState(0);
  const [ruleDayOfWeek, setRuleDayOfWeek] = useState(-1);
  // Shared Done accessory for the number-pad interval inputs (no native
  // return key on iOS number pads). Per-instance id; declared before the
  // early return below to satisfy the Rules of Hooks.
  const accessoryId = useId();

  // δ-3 #11: render even for on_request schedule. Bryson asked for the
  // schedule section to be visible across both chore types so the start
  // date + Never pill are reachable uniformly. Pattern/interval pickers
  // still hide when neverRecur is checked.
  if (scheduleType !== 'recurring' && scheduleType !== 'on_request') return null;

  const toggleWeekday = (dayIndex: number) => {
    if (recurrenceDays.includes(dayIndex)) {
      onChangeDays(recurrenceDays.filter(d => d !== dayIndex));
    } else {
      onChangeDays([...recurrenceDays, dayIndex].sort((a, b) => a - b));
    }
  };

  const canAddCustomRule = ruleOrdinal > 0 && ruleDayOfWeek >= 0;
  const addCustomRule = () => {
    if (!canAddCustomRule) return;
    const exists = monthlyRules.some(
      r => r.ordinal === ruleOrdinal && r.dayOfWeek === ruleDayOfWeek
    );
    if (exists) return;
    onChangeMonthlyRules([...monthlyRules, { ordinal: ruleOrdinal, dayOfWeek: ruleDayOfWeek }]);
  };

  const removeCustomRule = (index: number) => {
    if (monthlyRules.length <= 1) return;
    onChangeMonthlyRules(monthlyRules.filter((_, i) => i !== index));
  };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const startDateValue = startDate ? new Date(`${startDate}T00:00:00`) : today;

  return (
    <>
      <View style={styles.container}>
        {/* δ-3 #11: start date — available for both recurring + on_request */}
        <View style={styles.section}>
          <DateWheelPicker
            label="Start Date"
            value={startDateValue}
            onChange={(date: Date) => {
              // Clamp to today if user picks a past date. Backend doesn't
              // enforce this — UI does so create flow can't author an
              // already-stale start date.
              const picked = new Date(date);
              picked.setHours(0, 0, 0, 0);
              const clamped = picked < today ? today : picked;
              const yyyy = clamped.getFullYear();
              const mm = String(clamped.getMonth() + 1).padStart(2, '0');
              const dd = String(clamped.getDate()).padStart(2, '0');
              onChangeStartDate(`${yyyy}-${mm}-${dd}`);
            }}
            mode="date"
          />
        </View>

        {/* δ-3 #11: Never pill — when checked, hides pattern/interval inputs
          and tells backend not to generate instances. On-request chores
          default to checked from the parent. */}
        <View style={styles.section}>
          <Pressable
            onPress={() => onChangeNeverRecur(!neverRecur)}
            style={[styles.neverPill, neverRecur && styles.neverPillActive]}
            accessibilityRole="button"
            accessibilityState={{ selected: neverRecur }}
            accessibilityLabel="Never Recurring"
          >
            <Ionicons
              name={neverRecur ? 'checkbox' : 'square-outline'}
              size={18}
              color={neverRecur ? Colors.white : Colors.textSecondary}
            />
            <Text
              variant="bodySmall"
              weight="semiBold"
              color={neverRecur ? Colors.white : Colors.textSecondary}
            >
              Never Recurring
            </Text>
          </Pressable>
        </View>

        {!neverRecur && (
          <View style={styles.section}>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              Recurrence Pattern
            </Text>
            <SegmentedToggle
              options={PATTERN_OPTIONS}
              value={recurrencePattern}
              onChange={v => onChangePattern(v)}
              size="sm"
            />
          </View>
        )}

        {!neverRecur && recurrencePattern === 'daily' && (
          <View style={styles.section}>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              Repeat every
            </Text>
            <View style={styles.intervalRow}>
              <Pressable
                onPress={() => onChangeInterval(Math.max(1, recurrenceInterval - 1))}
                style={styles.stepperButton}
                accessibilityRole="button"
                accessibilityLabel="Decrease interval"
              >
                <Ionicons name="remove" size={20} color={Colors.primary} />
              </Pressable>
              <RNTextInput
                style={styles.intervalInput}
                value={String(recurrenceInterval)}
                onChangeText={(t: string) => {
                  const n = parseInt(t, 10);
                  if (!isNaN(n) && n > 0) onChangeInterval(n);
                }}
                keyboardType="number-pad"
                returnKeyType="done"
                inputAccessoryViewID={accessoryId}
                selectTextOnFocus
              />
              <Pressable
                onPress={() => onChangeInterval(recurrenceInterval + 1)}
                style={styles.stepperButton}
                accessibilityRole="button"
                accessibilityLabel="Increase interval"
              >
                <Ionicons name="add" size={20} color={Colors.primary} />
              </Pressable>
              <Text variant="body" color={Colors.textSecondary} style={styles.intervalSuffix}>
                {recurrenceInterval === 1 ? 'day' : 'days'}
              </Text>
            </View>
          </View>
        )}

        {!neverRecur && recurrencePattern === 'weekly' && (
          <View style={styles.section}>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              Repeat every
            </Text>
            <View style={styles.intervalRow}>
              <Pressable
                onPress={() => onChangeInterval(Math.max(1, recurrenceInterval - 1))}
                style={styles.stepperButton}
                accessibilityRole="button"
                accessibilityLabel="Decrease interval"
              >
                <Ionicons name="remove" size={20} color={Colors.primary} />
              </Pressable>
              <RNTextInput
                style={styles.intervalInput}
                value={String(recurrenceInterval)}
                onChangeText={(t: string) => {
                  const n = parseInt(t, 10);
                  if (!isNaN(n) && n > 0) onChangeInterval(n);
                }}
                keyboardType="number-pad"
                returnKeyType="done"
                inputAccessoryViewID={accessoryId}
                selectTextOnFocus
              />
              <Pressable
                onPress={() => onChangeInterval(recurrenceInterval + 1)}
                style={styles.stepperButton}
                accessibilityRole="button"
                accessibilityLabel="Increase interval"
              >
                <Ionicons name="add" size={20} color={Colors.primary} />
              </Pressable>
              <Text variant="body" color={Colors.textSecondary} style={styles.intervalSuffix}>
                {recurrenceInterval === 1 ? 'week' : 'weeks'}
              </Text>
            </View>

            <Text variant="bodySmall" color={Colors.textSecondary} style={styles.labelMarginTop}>
              On days
            </Text>
            <View style={styles.weekdayRow}>
              {WEEKDAY_LABELS.map((label, index) => {
                const isSelected = recurrenceDays.includes(index);
                return (
                  <Pressable
                    key={index}
                    onPress={() => toggleWeekday(index)}
                    style={[styles.weekdayButton, isSelected && styles.weekdayButtonSelected]}
                    accessibilityRole="button"
                  >
                    <Text
                      variant="caption"
                      weight={isSelected ? 'semiBold' : 'regular'}
                      color={isSelected ? Colors.white : Colors.textSecondary}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        {!neverRecur && recurrencePattern === 'monthly' && (
          <View style={styles.section}>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              Repeat every
            </Text>
            <View style={styles.intervalRow}>
              <Pressable
                onPress={() => onChangeInterval(Math.max(1, recurrenceInterval - 1))}
                style={styles.stepperButton}
                accessibilityRole="button"
                accessibilityLabel="Decrease interval"
              >
                <Ionicons name="remove" size={20} color={Colors.primary} />
              </Pressable>
              <RNTextInput
                style={styles.intervalInput}
                value={String(recurrenceInterval)}
                onChangeText={(t: string) => {
                  const n = parseInt(t, 10);
                  if (!isNaN(n) && n > 0) onChangeInterval(n);
                }}
                keyboardType="number-pad"
                returnKeyType="done"
                inputAccessoryViewID={accessoryId}
                selectTextOnFocus
              />
              <Pressable
                onPress={() => onChangeInterval(recurrenceInterval + 1)}
                style={styles.stepperButton}
                accessibilityRole="button"
                accessibilityLabel="Increase interval"
              >
                <Ionicons name="add" size={20} color={Colors.primary} />
              </Pressable>
              <Text variant="body" color={Colors.textSecondary} style={styles.intervalSuffix}>
                {recurrenceInterval === 1 ? 'month' : 'months'}
              </Text>
            </View>

            <Text variant="bodySmall" color={Colors.textSecondary} style={styles.labelMarginTop}>
              Days of Month
            </Text>
            <View style={styles.monthGrid}>
              {MONTH_DAYS.map(day => {
                const isActive = monthlyDays.includes(day);
                return (
                  <Pressable
                    key={day}
                    onPress={() => {
                      if (isActive) {
                        if (monthlyDays.length > 1) {
                          onChangeMonthlyDays(monthlyDays.filter(d => d !== day));
                        }
                      } else {
                        onChangeMonthlyDays([...monthlyDays, day].sort((a, b) => a - b));
                      }
                    }}
                    style={[styles.monthDayCell, isActive && styles.monthDayCellActive]}
                    accessibilityRole="button"
                  >
                    <Text
                      variant="bodySmall"
                      weight={isActive ? 'semiBold' : 'medium'}
                      color={isActive ? Colors.white : Colors.textSecondary}
                    >
                      {day}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text variant="bodySmall" color={Colors.textTertiary} style={styles.previewText}>
              {monthlyDays.length === 1
                ? `${getOrdinalSuffix(monthlyDays[0])} of every month`
                : monthlyDays.length === 2
                  ? `${getOrdinalSuffix(monthlyDays[0])} and ${getOrdinalSuffix(monthlyDays[1])} of every month`
                  : `${monthlyDays.slice(0, -1).map(getOrdinalSuffix).join(', ')}, and ${getOrdinalSuffix(monthlyDays[monthlyDays.length - 1])} of every month`}
            </Text>
          </View>
        )}

        {!neverRecur && recurrencePattern === 'custom' && (
          <View style={styles.section}>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              Schedule Rules
            </Text>

            <View style={styles.ruleChips}>
              {monthlyRules.map((rule, idx) => (
                <View key={`${rule.ordinal}-${rule.dayOfWeek}`} style={styles.ruleChip}>
                  <Text variant="bodySmall" weight="medium" color={Colors.white}>
                    {ordinalLabel(rule.ordinal)} {DAY_NAMES_FULL[rule.dayOfWeek]}
                  </Text>
                  <Pressable
                    onPress={() => removeCustomRule(idx)}
                    hitSlop={8}
                    disabled={monthlyRules.length <= 1}
                    style={monthlyRules.length <= 1 ? styles.disabledRemove : undefined}
                    accessibilityRole="button"
                    accessibilityLabel="Remove rule"
                  >
                    <Ionicons name="close-circle" size={18} color={Colors.error} />
                  </Pressable>
                </View>
              ))}
            </View>

            <View style={styles.addRuleSection}>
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
                        variant="caption"
                        weight={isActive ? 'semiBold' : 'regular'}
                        color={isActive ? Colors.white : Colors.textSecondary}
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
                        variant="caption"
                        weight={isActive ? 'semiBold' : 'regular'}
                        color={isActive ? Colors.white : Colors.textSecondary}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Pressable
                onPress={addCustomRule}
                style={[styles.addRuleButton, !canAddCustomRule && styles.addRuleButtonDisabled]}
                disabled={!canAddCustomRule}
                accessibilityRole="button"
                accessibilityState={{ disabled: !canAddCustomRule }}
              >
                <Ionicons
                  name="add-circle"
                  size={20}
                  color={canAddCustomRule ? Colors.primary : Colors.textTertiary}
                />
                <Text
                  variant="body"
                  weight="semiBold"
                  color={canAddCustomRule ? Colors.primary : Colors.textTertiary}
                >
                  Add Rule
                </Text>
              </Pressable>
            </View>

            {monthlyRules.length > 0 && (
              <Text variant="bodySmall" color={Colors.textTertiary} style={styles.previewText}>
                {monthlyRules
                  .map(r => `${ordinalLabel(r.ordinal)} ${DAY_NAMES_FULL[r.dayOfWeek]}`)
                  .join(' and ')}{' '}
                of every month
              </Text>
            )}
          </View>
        )}

        <View style={styles.section}>
          <DateWheelPicker
            label="Complete By Time"
            value={(() => {
              const [h, m] = completeByTime.split(':').map(Number);
              const d = new Date();
              d.setHours(h || 18, m || 0, 0, 0);
              return d;
            })()}
            onChange={(date: Date) => {
              const h = String(date.getHours()).padStart(2, '0');
              const m = String(date.getMinutes()).padStart(2, '0');
              onChangeTime(`${h}:${m}`);
            }}
            mode="time"
          />
        </View>
      </View>
      <KeyboardDoneAccessory nativeID={accessoryId} />
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: Spacing.sm,
  },
  section: {
    gap: 6,
  },
  labelMarginTop: {
    marginTop: Spacing.sm,
  },
  intervalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  stepperButton: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Numeric interval editor — numeric-pad-only, carve-out from TextInput primitive
  // (the primitive is form-oriented with labels/errors; overkill for a stepper).
  intervalInput: {
    width: 56,
    height: 44,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textPrimary,
  },
  intervalSuffix: {
    marginLeft: 4,
  },
  infoText: {
    fontStyle: 'italic',
  },
  weekdayRow: {
    flexDirection: 'row',
    gap: 6,
  },
  weekdayButton: {
    flex: 1,
    height: 44,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayButtonSelected: {
    backgroundColor: Colors.primary,
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  monthDayCell: {
    width: '12.5%',
    flexGrow: 1,
    maxWidth: 44,
    height: 40,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthDayCellActive: {
    backgroundColor: Colors.primary,
  },
  previewText: {
    fontStyle: 'italic',
    marginTop: 4,
  },
  ruleChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  ruleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    backgroundColor: Colors.primaryLight,
    borderRadius: BorderRadius.full,
    minHeight: 36,
  },
  disabledRemove: {
    opacity: 0.3,
  },
  addRuleSection: {
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
  addRuleRow: {
    flexDirection: 'row',
    gap: 6,
  },
  ruleSelectChip: {
    paddingHorizontal: Spacing.sm,
    height: 36,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ruleSelectChipActive: {
    backgroundColor: Colors.primary,
  },
  addRuleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: Spacing.xs,
    minHeight: 44,
  },
  addRuleButtonDisabled: {
    opacity: 0.6,
  },
  neverPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSecondary,
    minHeight: 36,
  },
  neverPillActive: {
    backgroundColor: Colors.primary,
  },
});
