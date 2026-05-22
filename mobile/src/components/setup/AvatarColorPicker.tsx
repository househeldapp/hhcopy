/**
 * AvatarColorPicker — horizontal grid of color swatches for choosing
 * a member's avatar color during setup.
 *
 * The Avatar component already accepts a backgroundColor prop; this
 * picker just emits the selected hex. The (auth)/you-first.tsx already
 * uses the same AVATAR_PALETTE; we slice the same range here for
 * consistency with the rest of the app.
 */

import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { AVATAR_PALETTE } from '../../constants/avatarPalette';
import { BorderRadius, Colors, Spacing } from '../../constants';

const COLORS = AVATAR_PALETTE.slice(0, 12);

interface AvatarColorPickerProps {
  value: string | undefined;
  onChange: (color: string) => void;
}

export function AvatarColorPicker({ value, onChange }: AvatarColorPickerProps) {
  return (
    <View style={styles.row}>
      {COLORS.map(color => {
        const selected = value === color;
        return (
          <Pressable
            key={color}
            onPress={() => onChange(color)}
            style={[styles.swatch, { backgroundColor: color }, selected && styles.swatchSelected]}
            accessibilityRole="button"
            accessibilityLabel={`Avatar color ${color}`}
            accessibilityState={{ selected }}
            hitSlop={4}
          >
            {selected ? <Ionicons name="checkmark" size={18} color={Colors.white} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  swatch: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.circle,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchSelected: {
    borderColor: Colors.textPrimary,
  },
});
