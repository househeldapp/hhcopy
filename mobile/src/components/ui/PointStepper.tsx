import React, { useState, useCallback, useEffect, useId, useRef } from 'react';
import { View, Text, Pressable, TextInput as RNTextInput, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';
import { KeyboardDoneAccessory } from './KeyboardDoneAccessory';

interface PointStepperProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  showConversion?: boolean;
}

export function PointStepper({
  value,
  onChange,
  min = 0,
  max = 500,
  step = 5,
  showConversion = true,
}: PointStepperProps) {
  const [editing, setEditing] = useState<'points' | 'dollars' | null>(null);
  const [editText, setEditText] = useState('');
  // Per-instance accessory id so multiple steppers on one screen don't
  // collide on a shared nativeID. number-pad/decimal-pad have no native
  // return key → this Done bar is the only keypad-dismiss affordance (iOS).
  const accessoryId = useId();
  const editInputRef = useRef<RNTextInput>(null);

  // Focus the freshly-mounted editor one frame AFTER mount, never via
  // autoFocus: a mount-time autoFocus can make the input first responder
  // before iOS registers its InputAccessoryView link, so the numeric keypad
  // appears without the Done bar (and number pads have no return key to
  // fall back on). Deferring focus guarantees the accessory is attached
  // before the keyboard comes up. Only one editor mounts at a time, so a
  // single ref serves both branches.
  useEffect(() => {
    if (!editing) return;
    const frame = requestAnimationFrame(() => editInputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [editing]);

  const clamp = useCallback((v: number) => Math.min(max, Math.max(min, Math.round(v))), [min, max]);

  const dollarValue = (value / 10).toFixed(2);

  const handleDecrement = useCallback(() => {
    onChange(clamp(value - step));
  }, [value, step, clamp, onChange]);

  const handleIncrement = useCallback(() => {
    onChange(clamp(value + step));
  }, [value, step, clamp, onChange]);

  const startEditPoints = useCallback(() => {
    setEditing('points');
    setEditText(String(value));
  }, [value]);

  const startEditDollars = useCallback(() => {
    setEditing('dollars');
    setEditText((value / 10).toFixed(2));
  }, [value]);

  const handleSubmitEdit = useCallback(() => {
    if (editing === 'points') {
      const n = parseInt(editText, 10);
      if (!isNaN(n)) onChange(clamp(n));
    } else if (editing === 'dollars') {
      const d = parseFloat(editText);
      if (!isNaN(d)) onChange(clamp(Math.round(d * 10)));
    }
    setEditing(null);
  }, [editing, editText, clamp, onChange]);

  return (
    <>
      <View style={styles.container}>
        <View style={styles.row}>
          <Pressable
            onPress={handleDecrement}
            style={[styles.button, value <= min && styles.buttonDisabled]}
            disabled={value <= min}
            hitSlop={8}
          >
            <Ionicons
              name="remove"
              size={20}
              color={value <= min ? Colors.textTertiary : Colors.primary}
            />
          </Pressable>

          <View style={styles.valueArea}>
            {editing === 'points' ? (
              <RNTextInput
                ref={editInputRef}
                style={styles.editInput}
                value={editText}
                onChangeText={setEditText}
                keyboardType="number-pad"
                returnKeyType="done"
                inputAccessoryViewID={accessoryId}
                selectTextOnFocus
                onBlur={handleSubmitEdit}
                onSubmitEditing={handleSubmitEdit}
              />
            ) : (
              <Pressable onPress={startEditPoints}>
                <Text style={styles.valueText}>{value}</Text>
              </Pressable>
            )}

            {showConversion && (
              <>
                {editing === 'dollars' ? (
                  <View style={styles.dollarEditRow}>
                    <Text style={styles.dollarPrefix}>$</Text>
                    <RNTextInput
                      ref={editInputRef}
                      style={styles.dollarEditInput}
                      value={editText}
                      onChangeText={setEditText}
                      keyboardType="decimal-pad"
                      returnKeyType="done"
                      inputAccessoryViewID={accessoryId}
                      selectTextOnFocus
                      onBlur={handleSubmitEdit}
                      onSubmitEditing={handleSubmitEdit}
                    />
                  </View>
                ) : (
                  <Pressable onPress={startEditDollars}>
                    <Text style={styles.dollarText}>${dollarValue}</Text>
                  </Pressable>
                )}
              </>
            )}
          </View>

          <Pressable
            onPress={handleIncrement}
            style={[styles.button, value >= max && styles.buttonDisabled]}
            disabled={value >= max}
            hitSlop={8}
          >
            <Ionicons
              name="add"
              size={20}
              color={value >= max ? Colors.textTertiary : Colors.primary}
            />
          </Pressable>
        </View>
      </View>
      <KeyboardDoneAccessory nativeID={accessoryId} />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  button: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: {
    opacity: 0.4,
  },
  valueArea: {
    alignItems: 'center',
    minWidth: 80,
  },
  valueText: {
    ...Typography.h3,
    color: Colors.textPrimary,
    textAlign: 'center',
    minWidth: 64,
  },
  editInput: {
    ...Typography.h3,
    color: Colors.textPrimary,
    textAlign: 'center',
    minWidth: 64,
    height: 40,
    borderWidth: 1,
    borderColor: Colors.primary,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.xs,
  },
  dollarText: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 2,
  },
  dollarEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  dollarPrefix: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },
  dollarEditInput: {
    ...Typography.bodySmall,
    color: Colors.textPrimary,
    textAlign: 'center',
    minWidth: 48,
    height: 28,
    borderWidth: 1,
    borderColor: Colors.primary,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 4,
  },
});
