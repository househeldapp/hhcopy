import React, { useId } from 'react';
import { View, TextInput as RNTextInput, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius } from '../../constants';
import { Text, KeyboardDoneAccessory } from '../ui';

interface RecurrenceIntervalRowProps {
  value: number;
  onChange: (value: number) => void;
  /** Singular unit word — pluralised with a trailing 's' when value !== 1. */
  unit: 'day' | 'week' | 'month';
}

/**
 * "Repeat every [− N +] days" — the interval editor shared by the daily,
 * weekly and monthly recurrence branches (previously triplicated inline in
 * RecurrenceConfig, byte-identical apart from the unit word).
 *
 * Extracted so each branch gets its OWN input + its OWN co-mounted Done
 * accessory. The branches are mutually exclusive, so only one of these is
 * ever mounted — and on Fabric the accessory resolves its input exactly once,
 * at the accessory's own mount (RCTInputAccessoryComponentView.didMoveToWindow
 * → RCTFindTextInputWithNativeId, first depth-first match, never re-run). With
 * the old single accessory hoisted to RecurrenceConfig's stable top level, it
 * bound to whichever branch happened to be showing at screen mount and never
 * re-bound afterwards: the Done bar worked on the initial frequency and
 * vanished for good once the user switched. Minting the accessory here — a
 * later sibling of its own input inside the same subtree — means the pair
 * mounts and unmounts together, so every branch switch produces a freshly
 * resolved link. Same one-accessory-per-input rule as the TextInput wrapper
 * and PointStepper; do NOT hoist this accessory back out of the row.
 *
 * number-pad has no native return key, so this bar is the only keypad-dismiss
 * affordance on iOS.
 */
export const RecurrenceIntervalRow: React.FC<RecurrenceIntervalRowProps> = ({
  value,
  onChange,
  unit,
}) => {
  const accessoryId = useId();

  return (
    <>
      <Text variant="bodySmall" color={Colors.textSecondary}>
        Repeat every
      </Text>
      <View style={styles.intervalRow}>
        <Pressable
          onPress={() => onChange(Math.max(1, value - 1))}
          style={styles.stepperButton}
          accessibilityRole="button"
          accessibilityLabel="Decrease interval"
        >
          <Ionicons name="remove" size={20} color={Colors.primary} />
        </Pressable>
        <RNTextInput
          style={styles.intervalInput}
          value={String(value)}
          onChangeText={(t: string) => {
            const n = parseInt(t, 10);
            if (!isNaN(n) && n > 0) onChange(n);
          }}
          keyboardType="number-pad"
          returnKeyType="done"
          inputAccessoryViewID={accessoryId}
          selectTextOnFocus
        />
        <Pressable
          onPress={() => onChange(value + 1)}
          style={styles.stepperButton}
          accessibilityRole="button"
          accessibilityLabel="Increase interval"
        >
          <Ionicons name="add" size={20} color={Colors.primary} />
        </Pressable>
        <Text variant="body" color={Colors.textSecondary} style={styles.intervalSuffix}>
          {value === 1 ? unit : `${unit}s`}
        </Text>
      </View>
      <KeyboardDoneAccessory nativeID={accessoryId} />
    </>
  );
};

const styles = StyleSheet.create({
  intervalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  stepperButton: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Numeric interval editor — numeric-pad-only, carve-out from TextInput primitive
  // (the primitive is form-oriented with labels/errors; overkill for a stepper).
  intervalInput: {
    width: 56,
    height: 44,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textPrimary,
  },
  intervalSuffix: {
    marginLeft: 4,
  },
});
