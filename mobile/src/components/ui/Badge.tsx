import React from 'react';
import { View, Text, StyleSheet, ViewStyle, TextStyle } from 'react-native';
import { Colors, Typography, BorderRadius } from '../../constants';

type BadgeVariant = 'primary' | 'success' | 'warning' | 'error' | 'neutral';
type BadgeSize = 'sm' | 'md';

interface BadgeProps {
  label: string;
  variant?: BadgeVariant;
  size?: BadgeSize;
}

interface VariantColors {
  background: string;
  text: string;
}

const VARIANT_COLORS: Record<BadgeVariant, VariantColors> = {
  primary: {
    background: Colors.primaryLight,
    text: Colors.primaryDark,
  },
  success: {
    background: 'rgba(34, 197, 94, 0.15)',
    text: Colors.success,
  },
  warning: {
    background: 'rgba(245, 158, 11, 0.15)',
    text: Colors.warning,
  },
  error: {
    background: 'rgba(239, 68, 68, 0.15)',
    text: Colors.error,
  },
  neutral: {
    background: Colors.surfaceSecondary,
    text: Colors.textSecondary,
  },
};

/**
 * Map common role labels to badge variants.
 */
function getVariantForRole(label: string): BadgeVariant | null {
  const lowerLabel = label.toLowerCase();
  if (lowerLabel === 'parent') return 'primary';
  if (lowerLabel === 'child') return 'neutral';
  return null;
}

export const Badge: React.FC<BadgeProps> = ({
  label,
  variant,
  size = 'md',
}) => {
  const resolvedVariant = variant ?? getVariantForRole(label) ?? 'neutral';
  const colors = VARIANT_COLORS[resolvedVariant];

  const containerStyle: ViewStyle = {
    ...styles.base,
    backgroundColor: colors.background,
    ...(size === 'sm' ? styles.sm : styles.md),
  };

  const textStyle: TextStyle = {
    ...(size === 'sm' ? Typography.caption : Typography.bodySmall),
    color: colors.text,
  };

  return (
    <View style={containerStyle}>
      <Text style={textStyle}>{label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  base: {
    borderRadius: BorderRadius.full,
    alignSelf: 'flex-start',
  },
  sm: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  md: {
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
});
