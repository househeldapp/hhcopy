import React from 'react';
import { Pressable, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, BorderRadius } from '../../constants';

interface IconButtonProps {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  size?: number;
  color?: string;
  backgroundColor?: string;
  // Sweep S-02: required. An icon-only button has no visible text, so
  // without a label a screen reader announced the icon font's private-use
  // glyph (the bell read as "\uf47f").
  accessibilityLabel: string;
}

export const IconButton: React.FC<IconButtonProps> = ({
  icon,
  onPress,
  size = 44,
  color = Colors.textSecondary,
  backgroundColor,
  accessibilityLabel,
}) => {
  const iconSize = Math.round(size * 0.5);

  const containerStyle: ViewStyle = {
    width: Math.max(size, 44),
    height: Math.max(size, 44),
    borderRadius: BorderRadius.circle,
    backgroundColor: backgroundColor ?? 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  };

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [containerStyle, pressed && styles.pressed]}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Ionicons
        name={icon}
        size={iconSize}
        color={color}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
    </Pressable>
  );
};

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.6,
  },
});
