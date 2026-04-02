import React from 'react';
import { View, Text, Pressable, TextInput as RNTextInput, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';
import { MonthlyDayPicker } from './MonthlyDayPicker';

interface RecurrenceConfigProps {
  scheduleType: 'recurring' | 'one_time' | 'on_request';
  recurrencePattern: 'daily' | 'weekly' | 'bi_weekly' | 'monthly';
  recurrenceInterval: number;
  recurrenceDays: number[]; // 0=Sun..6=Sat for weekly
  completeByTime: string;
  monthlyOrdinal: number;
  monthlyDayOfWeek: number;
  biWeeklyWeek?: 1 | 2;
  onChangePattern: (p: string) => void;
  onChangeInterval: (n: number) => void;
  onChangeDays: (days: number[]) => void;
  onChangeTime: (time: string) => void;
  onChangeMonthlyOrdinal: (n: number) => void;
  onChangeMonthlyDayOfWeek: (d: number) => void;
  onChangeBiWeeklyWeek?: (w: 1 | 2) => void;
}

const PATTERN_OPTIONS: { value: string; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'bi_weekly', label: 'Bi-Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const RecurrenceConfig: React.FC<RecurrenceConfigProps> = ({
  scheduleType,
  recurrencePattern,
  recurrenceInterval,
  recurrenceDays,
  completeByTime,
  monthlyOrdinal,
  monthlyDayOfWeek,
  onChangePattern,
  onChangeInterval,
  onChangeDays,
  onChangeTime,
  onChangeMonthlyOrdinal,
  onChangeMonthlyDayOfWeek,
  biWeeklyWeek = 1,
  onChangeBiWeeklyWeek,
}) => {
  if (scheduleType !== 'recurring') return null;

  const toggleWeekday = (dayIndex: number) => {
    if (recurrenceDays.includes(dayIndex)) {
      onChangeDays(recurrenceDays.filter(d => d !== dayIndex));
    } else {
      onChangeDays([...recurrenceDays, dayIndex].sort((a, b) => a - b));
    }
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
              onChangeText={t => {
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
                  onChangeText={t => {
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
            <View style={{ gap: 6 }}>
              <Text style={styles.infoText}>Repeats every 2 weeks</Text>
              <Text style={[styles.label, { marginTop: Spacing.xs }]}>Starting Week</Text>
              <View style={styles.weekdayRow}>
                {([1, 2] as const).map(week => {
                  const isActive = biWeeklyWeek === week;
                  return (
                    <Pressable
                      key={week}
                      onPress={() => onChangeBiWeeklyWeek?.(week)}
                      style={[
                        styles.weekdayButton,
                        isActive && styles.weekdayButtonSelected,
                        { flex: 1 },
                      ]}
                    >
                      <Text style={[styles.weekdayText, isActive && styles.weekdayTextSelected]}>
                        Week {week}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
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

      {/* Monthly: MonthlyDayPicker */}
      {recurrencePattern === 'monthly' && (
        <View style={styles.section}>
          <MonthlyDayPicker
            ordinal={monthlyOrdinal}
            dayOfWeek={monthlyDayOfWeek}
            onChangeOrdinal={onChangeMonthlyOrdinal}
            onChangeDayOfWeek={onChangeMonthlyDayOfWeek}
          />
        </View>
      )}

      {/* Complete By Time */}
      <View style={styles.section}>
        <Text style={styles.label}>Complete By Time</Text>
        <View style={styles.timeRow}>
          <Ionicons name="time-outline" size={20} color={Colors.textSecondary} />
          <RNTextInput
            style={styles.timeInput}
            value={completeByTime}
            onChangeText={onChangeTime}
            placeholder="18:00"
            placeholderTextColor={Colors.textTertiary}
          />
        </View>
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
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    height: 48,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
  },
  timeInput: {
    flex: 1,
    height: '100%',
    ...Typography.body,
    color: Colors.textPrimary,
  },
});
