import React from 'react';
import { View, Pressable, Text, StyleSheet, ViewStyle, TextStyle } from 'react-native';
import { Colors, BorderRadius, Shadows } from '../../constants';

export interface SegmentedToggleOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedToggleProps<T extends string> {
  options: readonly SegmentedToggleOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
}

// Visual treatment mirrors the Schedule Type segmented control in
// chores/create.tsx. That look is the codebase's accepted "minimal toggle" —
// Bryson's feedback was aimed at heavy solid-fill pill rows, not this lift.
export function SegmentedToggle<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
}: SegmentedToggleProps<T>) {
  const sizing = size === 'sm' ? SIZING.sm : SIZING.md;

  return (
    <View style={[styles.track, { padding: sizing.trackPadding }]}>
      {options.map(opt => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            onPress={() => onChange(opt.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={[
              styles.cell,
              { height: sizing.cellHeight, borderRadius: sizing.cellRadius },
              active && styles.cellActive,
            ]}
          >
            <Text
              style={[
                styles.label,
                { fontSize: sizing.fontSize, lineHeight: sizing.lineHeight },
                active ? styles.labelActive : styles.labelInactive,
              ]}
              numberOfLines={1}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const SIZING = {
  md: {
    trackPadding: 4,
    cellHeight: 44,
    cellRadius: BorderRadius.sm,
    fontSize: 14,
    lineHeight: 18,
  },
  sm: {
    trackPadding: 3,
    cellHeight: 36,
    cellRadius: BorderRadius.sm,
    fontSize: 12,
    lineHeight: 16,
  },
};

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
  } as ViewStyle,
  cell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  } as ViewStyle,
  cellActive: {
    backgroundColor: Colors.surface,
    ...Shadows.sm,
  } as ViewStyle,
  label: {
    fontFamily: 'Nunito_500Medium',
  } as TextStyle,
  labelInactive: {
    color: Colors.textSecondary,
  } as TextStyle,
  labelActive: {
    color: Colors.primary,
    fontFamily: 'Nunito_600SemiBold',
  } as TextStyle,
});
