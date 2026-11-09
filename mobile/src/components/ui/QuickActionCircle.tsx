import React from 'react';
import { View, Pressable, StyleSheet, ViewStyle } from 'react-native';
import { Colors, BorderRadius, Layout, Spacing, Typography, Shadows } from '../../constants';
import { Text } from './Text';

type QuickActionVariant = 'primary' | 'default';

interface QuickActionCircleProps {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
  variant?: QuickActionVariant;
  tintColor?: string;
  badgeCount?: number;
  disabled?: boolean;
  size?: number;
}

export const QuickActionCircle: React.FC<QuickActionCircleProps> = ({
  icon,
  label,
  onPress,
  variant = 'default',
  tintColor,
  badgeCount,
  disabled,
  size = 64,
}) => {
  const bg = variant === 'primary' ? Colors.primary : (tintColor ?? Colors.surfaceSecondary);

  const circleStyle: ViewStyle = {
    width: size,
    height: size,
    borderRadius: BorderRadius.circle,
    backgroundColor: bg,
    alignItems: 'center',
    justifyContent: 'center',
    // Primary tile gets a soft elevation to distinguish it from the
    // tinted-bg sibling tiles. Default tiles stay flat.
    ...(variant === 'primary' ? (Shadows.md as object) : {}),
  };

  const showBadge = typeof badgeCount === 'number' && badgeCount > 0;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.wrapper,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <View style={styles.circleWrap}>
        <View style={circleStyle}>{icon}</View>
        {showBadge && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badgeCount > 9 ? '9+' : String(badgeCount)}</Text>
          </View>
        )}
      </View>
      <Text
        variant="caption"
        color={Colors.textPrimary}
        style={styles.label}
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
      >
        {label}
      </Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'flex-start',
    // Lets a row of tiles share a narrow window: each tile can shrink below
    // its caption's natural width, and the caption then shrinks to fit.
    flexShrink: 1,
  },
  circleWrap: {
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: Colors.background,
  },
  badgeText: {
    ...Typography.caption,
    color: Colors.white,
    fontFamily: Typography.fontFamily.bold,
  },
  label: {
    marginTop: Spacing.xs,
    textAlign: 'center',
    alignSelf: 'stretch',
  },
  pressed: {
    opacity: 0.7,
  },
  disabled: {
    opacity: 0.4,
  },
});
