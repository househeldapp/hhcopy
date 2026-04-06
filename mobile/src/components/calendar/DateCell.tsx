import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Colors, Typography, BorderRadius } from '../../constants';

interface DateCellProps {
  date: number;
  isToday?: boolean;
  isSelected?: boolean;
  isCurrentMonth?: boolean;
  dots: string[];
  onPress: () => void;
}

const MAX_VISIBLE_DOTS = 3;

export const DateCell: React.FC<DateCellProps> = ({
  date,
  isToday = false,
  isSelected = false,
  isCurrentMonth = true,
  dots,
  onPress,
}) => {
  const visibleDots = dots.slice(0, MAX_VISIBLE_DOTS);
  const extraCount = dots.length - MAX_VISIBLE_DOTS;

  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.cell,
        isSelected && styles.cellSelected,
        isToday && styles.cellToday,
        isToday && isSelected && styles.cellTodaySelected,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Day ${date}${isToday ? ', today' : ''}${isSelected ? ', selected' : ''}${dots.length > 0 ? `, ${dots.length} chores` : ''}`}
    >
      <Text
        style={[
          styles.dateText,
          isSelected && styles.dateTextSelected,
          isToday && styles.dateTextToday,
          isToday && isSelected && styles.dateTextTodaySelected,
          !isCurrentMonth && !isSelected && styles.dateTextMuted,
        ]}
      >
        {date}
      </Text>
      <View style={styles.dotsRow}>
        {visibleDots.map((color, i) => (
          <View key={i} style={[styles.dot, { backgroundColor: color }]} />
        ))}
        {extraCount > 0 && <Text style={styles.moreText}>+{extraCount}</Text>}
      </View>
    </Pressable>
  );
};

const CELL_MIN_HEIGHT = 48;

const styles = StyleSheet.create({
  cell: {
    flex: 1,
    minHeight: CELL_MIN_HEIGHT,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 4,
    paddingBottom: 2,
    borderRadius: BorderRadius.sm,
  },
  cellSelected: {
    backgroundColor: `${Colors.primaryDark}15`,
    borderWidth: 2,
    borderColor: Colors.primaryDark,
  },
  cellToday: {
    borderWidth: 2,
    borderColor: Colors.primary,
    backgroundColor: `${Colors.primary}0D`,
  },
  cellTodaySelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  dateText: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.medium,
    color: Colors.textPrimary,
  },
  dateTextSelected: {
    color: Colors.primaryDark,
    fontFamily: Typography.fontFamily.bold,
  },
  dateTextToday: {
    color: Colors.primary,
    fontFamily: Typography.fontFamily.bold,
  },
  dateTextTodaySelected: {
    color: Colors.white,
  },
  dateTextMuted: {
    color: Colors.textTertiary,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    gap: 2,
    minHeight: 10,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  moreText: {
    ...Typography.caption,
    fontSize: 8,
    color: Colors.textTertiary,
    marginLeft: 1,
  },
});
