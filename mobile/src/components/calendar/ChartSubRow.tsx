import React from 'react';
import { Pressable, View, StyleSheet, ViewStyle } from 'react-native';
import { Colors, Spacing } from '../../constants';
import { Text } from '../ui';

interface Props {
  leading: React.ReactNode;
  label: string;
  timeLabel?: string;
  onPress?: () => void;
}

export const CHART_SUB_ROW_HEIGHT = 44;

// Sub-row inside an expanded chart section. Two near-identical inline
// JSX blocks for "By User" (chore underneath profile) and "By chore"
// (profile underneath chore) — same shape, different leading slot,
// different press behaviour.
export function ChartSubRow({ leading, label, timeLabel, onPress }: Props) {
  const content = (
    <>
      {leading}
      <Text
        variant="caption"
        color={Colors.textSecondary}
        style={styles.label}
        numberOfLines={1}
        ellipsizeMode="tail"
      >
        {label}
      </Text>
      {timeLabel ? (
        <Text variant="caption" color={Colors.textTertiary} numberOfLines={1}>
          {timeLabel}
        </Text>
      ) : null}
    </>
  );

  if (onPress) {
    return (
      <Pressable onPress={onPress} style={styles.row} accessibilityRole="button">
        {content}
      </Pressable>
    );
  }

  return <View style={styles.row}>{content}</View>;
}

const styles = StyleSheet.create({
  row: {
    height: CHART_SUB_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xs,
    gap: Spacing.xxs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  } as ViewStyle,
  label: {
    flex: 1,
  },
});
