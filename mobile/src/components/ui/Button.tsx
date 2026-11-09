import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, ViewStyle, TextStyle } from 'react-native';
import { Colors, Typography, BorderRadius, Spacing } from '../../constants';

type ButtonVariant = 'primary' | 'secondary' | 'ghost';

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  fullWidth?: boolean;
  disabled?: boolean;
  loading?: boolean;
  // a11y passthrough. `title` already supplies the accessible label; a hint is
  // for consequence the label can't carry — currently the two Path A link-out
  // CTAs, where the visible caption above the button says the tap leaves the
  // app and the hint is how a screen-reader user gets the same warning.
  // Undefined by default, so every existing call site is unchanged.
  accessibilityHint?: string;
  // Caps how far the label grows with the OS text size — only for buttons in a
  // pinned footer that must stay on screen at every Text Size. Undefined by
  // default (unlimited scaling), so every existing call site is unchanged.
  maxFontSizeMultiplier?: number;
}

export const Button: React.FC<ButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  fullWidth = false,
  disabled = false,
  loading = false,
  accessibilityHint,
  maxFontSizeMultiplier,
}) => {
  const containerStyle: ViewStyle[] = [
    styles.base,
    styles[`${variant}Container`],
    fullWidth && styles.fullWidth,
    disabled && styles.disabled,
  ].filter(Boolean) as ViewStyle[];

  const textStyle: TextStyle[] = [styles.baseText, styles[`${variant}Text`]].filter(
    Boolean
  ) as TextStyle[];

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [...containerStyle, pressed && !disabled && styles.pressed]}
      accessibilityRole="button"
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: disabled || loading }}
    >
      {loading ? (
        <ActivityIndicator
          color={variant === 'primary' ? Colors.white : Colors.primary}
          size="small"
        />
      ) : (
        <Text style={textStyle} maxFontSizeMultiplier={maxFontSizeMultiplier}>
          {title}
        </Text>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  fullWidth: {
    width: '100%',
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.7,
  },
  primaryContainer: {
    backgroundColor: Colors.primary,
  },
  secondaryContainer: {
    backgroundColor: Colors.white,
    borderWidth: 1.5,
    borderColor: Colors.primary,
  },
  ghostContainer: {
    // Filled + hairline border, not transparent: a fully transparent ghost
    // reads as plain text on device (no visible tap target), and the fill
    // alone is invisible on Colors.background surfaces.
    backgroundColor: Colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  baseText: {
    ...Typography.button,
  },
  primaryText: {
    color: Colors.white,
  },
  secondaryText: {
    color: Colors.primary,
  },
  ghostText: {
    color: Colors.primary,
  },
});
