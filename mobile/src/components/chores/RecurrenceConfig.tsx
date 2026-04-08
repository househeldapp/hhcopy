import React, { useState } from 'react';
import { View, Text, Pressable, TextInput as RNTextInput, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';
import { DateWheelPicker } from '../ui/DateWheelPicker';
import type { MonthlyRule } from '../../types';

interface RecurrenceConfigProps {
  scheduleType: 'recurring' | 'on_request';
  recurrencePattern: 'daily' | 'weekly' | 'bi_weekly' | 'monthly' | 'custom';
  recurrenceInterval: number;
  recurrenceDays: number[]; // 0=Sun..6=Sat for weekly
  completeByTime: string;
  monthlyDays: number[];
  monthlyRules: MonthlyRule[];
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
  { value: 'bi_weekly', label: 'Bi-Weekly' },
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

export const RecurrenceConfig: React.FC<RecurrenceConfigProps> = ({
  scheduleType,
  recurrencePattern,
  recurrenceInterval,
  recurrenceDays,
  completeByTime,
  monthlyDays,
  monthlyRules,
  onChangePattern,
  onChangeInterval,
  onChangeDays,
  onChangeTime,
  onChangeMonthlyDays,
  onChangeMonthlyRules,
}) => {
  // Custom rule builder state
  const [ruleOrdinal, setRuleOrdinal] = useState(1);
  const [ruleDayOfWeek, setRuleDayOfWeek] = useState(1);

  if (scheduleType !== 'recurring') return null;

  const toggleWeekday = (dayIndex: number) => {
    if (recurrenceDays.includes(dayIndex)) {
      onChangeDays(recurrenceDays.filter(d => d !== dayIndex));
    } else {
      onChangeDays([...recurrenceDays, dayIndex].sort((a, b) => a - b));
    }
  };

  const addCustomRule = () => {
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

  return (
    <View style={styles.container}>
      {/* Pattern Selector */}
      <View style={styles.section}>
        <Text style={styles.label}>Recurrence Pattern</Text>
        <View style={styles.patternRow}>
          {PATTERN_OPTIONS.map(opt => {
            const isActive = recurrencePattern === opt.value;
            return (
              <Pressable
                key={opt.value}
                onPress={() => onChangePattern(opt.value)}
                style={[styles.patternPill, isActive && styles.patternPillActive]}
              >
                <Text style={[styles.patternPillText, isActive && styles.patternPillTextActive]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Daily: interval input */}
      {recurrencePattern === 'daily' && (
        <View style={styles.section}>
          <Text style={styles.label}>Repeat every</Text>
          <View style={styles.intervalRow}>
            <Pressable
              onPress={() => onChangeInterval(Math.max(1, recurrenceInterval - 1))}
              style={styles.stepperButton}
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
              selectTextOnFocus
            />
            <Pressable
              onPress={() => onChangeInterval(recurrenceInterval + 1)}
              style={styles.stepperButton}
            >
              <Ionicons name="add" size={20} color={Colors.primary} />
            </Pressable>
            <Text style={styles.intervalSuffix}>{recurrenceInterval === 1 ? 'day' : 'days'}</Text>
          </View>
        </View>
      )}

      {/* Weekly / Bi-Weekly: interval + day toggles */}
      {(recurrencePattern === 'weekly' || recurrencePattern === 'bi_weekly') && (
        <View style={styles.section}>
          {recurrencePattern === 'weekly' && (
            <>
              <Text style={styles.label}>Repeat every</Text>
              <View style={styles.intervalRow}>
                <Pressable
                  onPress={() => onChangeInterval(Math.max(1, recurrenceInterval - 1))}
                  style={styles.stepperButton}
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
                  selectTextOnFocus
                />
                <Pressable
                  onPress={() => onChangeInterval(recurrenceInterval + 1)}
                  style={styles.stepperButton}
                >
                  <Ionicons name="add" size={20} color={Colors.primary} />
                </Pressable>
                <Text style={styles.intervalSuffix}>
                  {recurrenceInterval === 1 ? 'week' : 'weeks'}
                </Text>
              </View>
            </>
          )}
          {recurrencePattern === 'bi_weekly' && (
            <Text style={styles.infoText}>Repeats every 2 weeks</Text>
          )}

          <Text style={[styles.label, { marginTop: Spacing.sm }]}>On days</Text>
          <View style={styles.weekdayRow}>
            {WEEKDAY_LABELS.map((label, index) => {
              const isSelected = recurrenceDays.includes(index);
              return (
                <Pressable
                  key={index}
                  onPress={() => toggleWeekday(index)}
                  style={[styles.weekdayButton, isSelected && styles.weekdayButtonSelected]}
                >
                  <Text style={[styles.weekdayText, isSelected && styles.weekdayTextSelected]}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {/* Monthly: Day-of-month grid (1-28) — multi-select */}
      {recurrencePattern === 'monthly' && (
        <View style={styles.section}>
          <Text style={styles.label}>Days of Month</Text>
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
                >
                  <Text style={[styles.monthDayText, isActive && styles.monthDayTextActive]}>
                    {day}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.previewText}>
            {monthlyDays.length === 1
              ? `${getOrdinalSuffix(monthlyDays[0])} of every month`
              : monthlyDays.length === 2
                ? `${getOrdinalSuffix(monthlyDays[0])} and ${getOrdinalSuffix(monthlyDays[1])} of every month`
                : `${monthlyDays.slice(0, -1).map(getOrdinalSuffix).join(', ')}, and ${getOrdinalSuffix(monthlyDays[monthlyDays.length - 1])} of every month`}
          </Text>
        </View>
      )}

      {/* Custom: Multiple ordinal+day-of-week rules */}
      {recurrencePattern === 'custom' && (
        <View style={styles.section}>
          <Text style={styles.label}>Schedule Rules</Text>

          {/* Existing rule chips */}
          <View style={styles.ruleChips}>
            {monthlyRules.map((rule, idx) => (
              <View key={`${rule.ordinal}-${rule.dayOfWeek}`} style={styles.ruleChip}>
                <Text style={styles.ruleChipText}>
                  {ORDINAL_LABELS[rule.ordinal - 1]} {DAY_NAMES_FULL[rule.dayOfWeek]}
                </Text>
                <Pressable
                  onPress={() => removeCustomRule(idx)}
                  hitSlop={8}
                  disabled={monthlyRules.length <= 1}
                  style={monthlyRules.length <= 1 ? { opacity: 0.3 } : undefined}
                >
                  <Ionicons name="close-circle" size={18} color={Colors.error} />
                </Pressable>
              </View>
            ))}
          </View>

          {/* Add rule selector */}
          <View style={styles.addRuleSection}>
            <View style={styles.addRuleRow}>
              {ORDINALS.map(o => {
                const isActive = ruleOrdinal === o.value;
                return (
                  <Pressable
                    key={o.value}
                    onPress={() => setRuleOrdinal(o.value)}
                    style={[styles.ruleSelectChip, isActive && styles.ruleSelectChipActive]}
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

          {/* Preview */}
          {monthlyRules.length > 0 && (
            <Text style={styles.previewText}>
              {monthlyRules
                .map(r => `${ORDINAL_LABELS[r.ordinal - 1]} ${DAY_NAMES_FULL[r.dayOfWeek]}`)
                .join(' and ')}{' '}
              of every month
            </Text>
          )}
        </View>
      )}

      {/* Complete By Time */}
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
  );
};

const styles = StyleSheet.create({
  container: {
    gap: Spacing.sm,
  },
  section: {
    gap: 6,
  },
  label: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },
  patternRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  patternPill: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSecondary,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  patternPillActive: {
    backgroundColor: Colors.primary,
  },
  patternPillText: {
    ...Typography.buttonSmall,
    color: Colors.textSecondary,
  },
  patternPillTextActive: {
    color: Colors.white,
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
  intervalInput: {
    width: 56,
    height: 44,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    textAlign: 'center',
    ...Typography.body,
    color: Colors.textPrimary,
  },
  intervalSuffix: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginLeft: 4,
  },
  infoText: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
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
  weekdayText: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  weekdayTextSelected: {
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
  },
  // Monthly day-of-month grid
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
  monthDayText: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.medium,
    color: Colors.textSecondary,
  },
  monthDayTextActive: {
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
  },
  previewText: {
    ...Typography.bodySmall,
    color: Colors.textTertiary,
    fontStyle: 'italic',
    marginTop: 4,
  },
  // Custom rules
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
  ruleChipText: {
    ...Typography.bodySmall,
    color: Colors.white,
    fontFamily: Typography.fontFamily.medium,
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
  ruleSelectChipText: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  ruleSelectChipTextActive: {
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
  },
  addRuleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: Spacing.xs,
    minHeight: 44,
  },
  addRuleButtonText: {
    ...Typography.body,
    color: Colors.primary,
    fontFamily: Typography.fontFamily.semiBold,
  },
});
