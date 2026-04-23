import React from 'react';
import { View, Pressable, StyleSheet, ViewStyle, TextStyle } from 'react-native';
import { Colors, Typography, BorderRadius, Spacing } from '../../constants';
import { Text } from './Text';

type ChipVariant = 'default' | 'primary' | 'warning' | 'success' | 'subtle';
type ChipSize = 'sm' | 'md';

interface ChipProps {
  label: string;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  variant?: ChipVariant;
  size?: ChipSize;
  onPress?: () => void;
}

interface VariantColors {
  background: string;
  text: string;
}

const VARIANT_COLORS: Record<ChipVariant, VariantColors> = {
  default: { background: Colors.surfaceSecondary, text: Colors.textPrimary },
  primary: { background: Colors.primary, text: Colors.white },
  warning: { background: Colors.streakChipBg, text: Colors.streakChipText },
  success: { background: Colors.successLight, text: Colors.success },
  subtle: { background: Colors.surfaceSecondary, text: Colors.textSecondary },
};

export const Chip: React.FC<ChipProps> = ({
  label,
  leading,
  trailing,
  variant = 'default',
  size = 'md',
  onPress,
}) => {
  const palette = VARIANT_COLORS[variant];
  const paddingV = size === 'sm' ? 4 : Spacing.xs;
  const paddingH = size === 'sm' ? Spacing.xs : Spacing.sm;
  const textStyle: TextStyle = {
    ...(size === 'sm' ? Typography.caption : Typography.bodySmall),
    fontFamily: Typography.fontFamily.semiBold,
    color: palette.text,
  };
  const containerStyle: ViewStyle = {
    ...styles.base,
    backgroundColor: palette.background,
    paddingVertical: paddingV,
    paddingHorizontal: paddingH,
  };

  const content = (
    <>
      {leading != null && <View style={styles.slot}>{leading}</View>}
      <Text style={textStyle}>{label}</Text>
      {trailing != null && <View style={styles.slot}>{trailing}</View>}
    </>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [containerStyle, pressed && styles.pressed]}
        accessibilityRole="button"
      >
        {content}
      </Pressable>
    );
  }

  return <View style={containerStyle}>{content}</View>;
};

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: BorderRadius.circle,
    gap: 4,
  },
  slot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.85,
  },
});
