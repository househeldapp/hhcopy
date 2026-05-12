import React, { useMemo } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { addDays, format, isSameDay, isToday, subDays } from 'date-fns';
import { Colors, BorderRadius, Spacing, Typography } from '../../constants';
import { Text } from './Text';

interface WeekStripProps {
  selectedDate: Date;
  onSelectDate: (date: Date) => void;
  startDate?: Date;
  markers?: Record<string, boolean>;
}

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;

export const WeekStrip: React.FC<WeekStripProps> = ({
  selectedDate,
  onSelectDate,
  startDate,
  markers,
}) => {
  const days = useMemo(() => {
    const anchor = startDate ?? subDays(new Date(), 3);
    return Array.from({ length: 7 }, (_, i) => addDays(anchor, i));
  }, [startDate]);

  return (
    <View style={styles.row}>
      {days.map(day => {
        const selected = isSameDay(day, selectedDate);
        const showTodayIndicator = !selected && isToday(day);
        const key = format(day, 'yyyy-MM-dd');
        const hasMarker = markers?.[key] === true;
        const letter = DAY_LETTERS[day.getDay()];

        return (
          <Pressable
            key={key}
            onPress={() => onSelectDate(day)}
            style={({ pressed }) => [
              styles.col,
              selected && styles.colSelected,
              showTodayIndicator && styles.colToday,
              pressed && !selected && styles.colPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={format(day, 'EEEE, MMMM d')}
            accessibilityState={{ selected }}
          >
            <Text
              style={[styles.letter, { color: selected ? Colors.white : Colors.textSecondary }]}
            >
              {letter}
            </Text>
            <Text style={[styles.number, { color: selected ? Colors.white : Colors.textPrimary }]}>
              {format(day, 'd')}
            </Text>
            <View
              style={[
                styles.marker,
                {
                  backgroundColor: hasMarker
                    ? selected
                      ? Colors.white
                      : Colors.weekStripMarker
                    : 'transparent',
                },
              ]}
            />
          </Pressable>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'stretch',
    gap: 4,
  },
  col: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.md,
    minHeight: 64,
  },
  colSelected: {
    backgroundColor: Colors.primary,
  },
  // Outline ring on today's cell when it isn't the user's selected day,
  // so the user can tell at a glance which is today vs which is selected.
  colToday: {
    borderWidth: 1.5,
    borderColor: Colors.primary,
  },
  colPressed: {
    backgroundColor: Colors.surfaceSecondary,
  },
  letter: {
    ...Typography.caption,
    marginBottom: 4,
  },
  number: {
    ...Typography.h4,
  },
  marker: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: 4,
  },
});
