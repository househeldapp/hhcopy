import React from 'react';
import { View, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Colors, Spacing, BorderRadius } from '../../constants';
import { Text } from '../ui';

interface MonthlyDayPickerProps {
  ordinal: number;
  dayOfWeek: number;
  onChangeOrdinal: (n: number) => void;
  onChangeDayOfWeek: (d: number) => void;
}

const ORDINALS = [
  { value: 1, label: '1st' },
  { value: 2, label: '2nd' },
  { value: 3, label: '3rd' },
  { value: 4, label: '4th' },
];

const DAYS_OF_WEEK = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
];

const ORDINAL_LABELS = ['1st', '2nd', '3rd', '4th'];
const DAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const MonthlyDayPicker: React.FC<MonthlyDayPickerProps> = ({
  ordinal,
  dayOfWeek,
  onChangeOrdinal,
  onChangeDayOfWeek,
}) => {
  const preview = `${ORDINAL_LABELS[ordinal - 1]} ${DAY_LABELS[dayOfWeek]} of every month`;

  return (
    <View style={styles.container}>
      <Text variant="bodySmall" color={Colors.textSecondary}>
        Week
      </Text>
      <View style={styles.row}>
        {ORDINALS.map(o => {
          const isActive = ordinal === o.value;
          return (
            <Pressable
              key={o.value}
              onPress={() => onChangeOrdinal(o.value)}
              style={[styles.chip, isActive && styles.chipActive]}
              accessibilityRole="button"
            >
              <Text
                variant="bodySmall"
                weight={isActive ? 'semiBold' : 'medium'}
                color={isActive ? Colors.white : Colors.textSecondary}
              >
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text variant="bodySmall" color={Colors.textSecondary}>
        Day
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.row}>
          {DAYS_OF_WEEK.map(d => {
            const isActive = dayOfWeek === d.value;
            return (
              <Pressable
                key={d.value}
                onPress={() => onChangeDayOfWeek(d.value)}
                style={[styles.chip, isActive && styles.chipActive]}
                accessibilityRole="button"
              >
                <Text
                  variant="bodySmall"
                  weight={isActive ? 'semiBold' : 'medium'}
                  color={isActive ? Colors.white : Colors.textSecondary}
                >
                  {d.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <Text variant="bodySmall" color={Colors.textTertiary} style={styles.preview}>
        {preview}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    gap: 6,
  },
  chip: {
    paddingHorizontal: Spacing.sm,
    height: 40,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: Colors.primary,
  },
  preview: {
    fontStyle: 'italic',
    marginTop: 4,
  },
});
