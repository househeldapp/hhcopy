/**
 * AllowanceCustomRules — the "Custom" distribution-schedule rule builder
 * for allowance (ordinal × weekday rules, e.g. "2nd Tuesday of every
 * month").
 *
 * QA-8: extracted verbatim from (admin)/allowance/settings.tsx so the
 * in-app settings screen and the setup allowance screen share one source
 * of truth (the RecurrenceConfig-reuse pattern from QA-7 PR-A). Controlled:
 * the parent owns the rules array; this component owns only the
 * in-progress "add rule" selection.
 */
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { BorderRadius, Colors, Spacing } from '../../constants';
import { Text } from '../ui';
import type { MonthlyRule } from '../../types';

const ORDINALS = [
  { value: 1, label: '1st' },
  { value: 2, label: '2nd' },
  { value: 3, label: '3rd' },
  { value: 4, label: '4th' },
  // "Last" is ordinal -1 — a true last-occurrence (resolves to the 4th or 5th
  // per month). Was 5, which silently never fired in a 4-occurrence month.
  { value: -1, label: 'Last' },
];
const ORDINAL_LABELS = ['1st', '2nd', '3rd', '4th'];

// -1 = "Last"; 5 treated as "Last" too for legacy/in-flight data.
function ordinalLabel(ordinal: number): string {
  return ordinal === -1 || ordinal === 5 ? 'Last' : (ORDINAL_LABELS[ordinal - 1] ?? '');
}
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

interface AllowanceCustomRulesProps {
  value: MonthlyRule[];
  onChange: (rules: MonthlyRule[]) => void;
}

export function AllowanceCustomRules({ value, onChange }: AllowanceCustomRulesProps) {
  const [ruleOrdinal, setRuleOrdinal] = useState(1);
  const [ruleDayOfWeek, setRuleDayOfWeek] = useState(1);

  const addCustomRule = () => {
    const exists = value.some(r => r.ordinal === ruleOrdinal && r.dayOfWeek === ruleDayOfWeek);
    if (exists) return;
    onChange([...value, { ordinal: ruleOrdinal, dayOfWeek: ruleDayOfWeek }]);
  };

  const removeCustomRule = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
  };

  return (
    <>
      <Text style={styles.label}>Schedule rules:</Text>
      {value.length > 0 && (
        <View style={styles.ruleChips}>
          {value.map((rule, idx) => (
            <View key={`${rule.ordinal}-${rule.dayOfWeek}`} style={styles.ruleChip}>
              <Text style={styles.ruleChipText}>
                {ordinalLabel(rule.ordinal)} {DAY_NAMES_FULL[rule.dayOfWeek]}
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
                  style={[styles.ruleSelectChipText, isActive && styles.ruleSelectChipTextActive]}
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
                  style={[styles.ruleSelectChipText, isActive && styles.ruleSelectChipTextActive]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Pressable onPress={addCustomRule} style={styles.addRuleButton} accessibilityRole="button">
          <Ionicons name="add-circle" size={20} color={Colors.primary} />
          <Text style={styles.addRuleButtonText}>Add Rule</Text>
        </Pressable>
      </View>

      {value.length > 0 && (
        <Text style={styles.previewText}>
          {value
            .map(r => `${ordinalLabel(r.ordinal)} ${DAY_NAMES_FULL[r.dayOfWeek]}`)
            .join(' and ')}{' '}
          of every month
        </Text>
      )}

      {value.length === 0 && (
        <View style={styles.infoBox}>
          <Ionicons name="information-circle" size={20} color={Colors.info} />
          <Text style={styles.infoText}>
            Add at least one rule (e.g. &quot;2nd Tuesday&quot;) for distribution to fire.
          </Text>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textSecondary,
    marginTop: Spacing.sm,
    marginBottom: 4,
  },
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
  previewText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textTertiary,
    fontStyle: 'italic',
    marginTop: Spacing.xs,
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
});
