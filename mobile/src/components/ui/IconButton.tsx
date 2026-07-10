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
  accessibilityLabel?: string;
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
      <Ionicons name={icon} size={iconSize} color={color} />
    </Pressable>
  );
};

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.6,
  },
});
