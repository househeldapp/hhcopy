import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Colors, Typography, BorderRadius, Spacing } from '../../constants';

interface DateCellProps {
  date: number;
  isToday?: boolean;
  isCurrentMonth?: boolean;
  dots: string[];
  onPress: () => void;
}

const MAX_VISIBLE_DOTS = 3;

export const DateCell: React.FC<DateCellProps> = ({
  date,
  isToday = false,
  isCurrentMonth = true,
  dots,
  onPress,
}) => {
  const visibleDots = dots.slice(0, MAX_VISIBLE_DOTS);
  const extraCount = dots.length - MAX_VISIBLE_DOTS;

  return (
    <Pressable
      onPress={onPress}
      style={[styles.cell, isToday && styles.cellToday]}
      accessibilityRole="button"
      accessibilityLabel={`Day ${date}${isToday ? ', today' : ''}${dots.length > 0 ? `, ${dots.length} chores` : ''}`}
    >
      <Text
        style={[
          styles.dateText,
          isToday && styles.dateTextToday,
          !isCurrentMonth && styles.dateTextMuted,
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
  cellToday: {
    borderWidth: 2,
    borderColor: Colors.primary,
    backgroundColor: `${Colors.primary}0D`,
  },
  dateText: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.medium,
    color: Colors.textPrimary,
  },
  dateTextToday: {
    color: Colors.primary,
    fontFamily: Typography.fontFamily.bold,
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
