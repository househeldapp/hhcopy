import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';

interface MonthlyDayPickerProps {
  selectedDays: number[];
  onToggleDay: (day: number) => void;
}

const DAYS = Array.from({ length: 28 }, (_, i) => i + 1);
const COLUMNS = 7;

export const MonthlyDayPicker: React.FC<MonthlyDayPickerProps> = ({
  selectedDays,
  onToggleDay,
}) => {
  const rows: number[][] = [];
  for (let i = 0; i < DAYS.length; i += COLUMNS) {
    rows.push(DAYS.slice(i, i + COLUMNS));
  }

  return (
    <View style={styles.container}>
      <Text style={styles.label}>Days of Month</Text>
      <View style={styles.grid}>
        {rows.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.row}>
            {row.map(day => {
              const isSelected = selectedDays.includes(day);
              return (
                <Pressable
                  key={day}
                  onPress={() => onToggleDay(day)}
                  style={[styles.dayCell, isSelected && styles.dayCellSelected]}
                >
                  <Text style={[styles.dayText, isSelected && styles.dayTextSelected]}>{day}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: Spacing.xs,
  },
  label: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },
  grid: {
    gap: 6,
  },
  row: {
    flexDirection: 'row',
    gap: 6,
  },
  dayCell: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCellSelected: {
    backgroundColor: Colors.primary,
  },
  dayText: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.medium,
    color: Colors.textSecondary,
  },
  dayTextSelected: {
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
  },
});
