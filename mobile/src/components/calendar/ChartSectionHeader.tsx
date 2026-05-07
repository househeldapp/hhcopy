import React from 'react';
import { Pressable, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing } from '../../constants';
import { Text } from '../ui';

interface Props {
  leading: React.ReactNode;
  label: string;
  expanded: boolean;
  onToggle: () => void;
}

export const CHART_SECTION_HEADER_HEIGHT = 44;

// Section header inside the chart's name-column. Two flavours of this
// were inlined in ChoreChart for "By User" and "By chore" modes,
// differing only in their leading slot (Avatar vs EffortDots).
export function ChartSectionHeader({ leading, label, expanded, onToggle }: Props) {
  return (
    <Pressable onPress={onToggle} style={styles.row} accessibilityRole="button">
      {leading}
      <Text
        variant="bodySmall"
        weight="semiBold"
        style={styles.label}
        numberOfLines={1}
        ellipsizeMode="tail"
      >
        {label}
      </Text>
      <Ionicons
        name={expanded ? 'chevron-down' : 'chevron-forward'}
        size={14}
        color={Colors.textTertiary}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    height: CHART_SECTION_HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xs,
    gap: Spacing.xxs,
    backgroundColor: Colors.surfaceSecondary,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  } as ViewStyle,
  label: {
    flex: 1,
  },
});
