import React, { useState, useCallback, useId } from 'react';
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
  // ONE ACCESSORY PER INPUT — never a shared nativeID across two inputs that
  // are mounted at the same time. On Fabric the accessory finds the input,
  // not the reverse: RCTInputAccessoryComponentView.didMoveToWindow runs
  // RCTFindTextInputWithNativeId(window, nativeID), which returns the FIRST
  // depth-first match and assigns _contentView to that one input only
  // (_textInput is a single weak ref, and the lookup never re-runs). With one
  // shared id the points input won that race by tree order and the dollar
  // input got no bar at all — the exact half-fix #571 shipped. Two ids off
  // one useId() base: still per-instance (several steppers on one screen
  // can't collide) and now also per-input. Mirrors the app-wide TextInput
  // wrapper, which mints one accessory per instance for the same reason
  // (facebook/react-native#47865). number-pad/decimal-pad have no native
  // return key → these Done bars are the only keypad-dismiss affordance (iOS).
  const accessoryBaseId = useId();
  const pointsAccessoryId = `${accessoryBaseId}-points`;
  const dollarsAccessoryId = `${accessoryBaseId}-dollars`;

  const clamp = useCallback((v: number) => Math.min(max, Math.max(min, Math.round(v))), [min, max]);

  const dollarValue = (value / 10).toFixed(2);

  const handleDecrement = useCallback(() => {
    onChange(clamp(value - step));
  }, [value, step, clamp, onChange]);

  const handleIncrement = useCallback(() => {
    onChange(clamp(value + step));
  }, [value, step, clamp, onChange]);

  // Both editors are PERMANENTLY mounted (styled as plain text while idle,
  // edit border on focus) — never conditionally mounted on tap. The
  // inputAccessoryViewID→nativeID link is a ONE-SHOT native lookup performed
  // by the ACCESSORY at its own mount (didMoveToWindow), never re-resolved at
  // focus and never re-run afterwards. An input born mid-interaction (the old
  // Pressable→TextInput swap) misses that lookup permanently on Fabric and
  // its Done bar never appears, regardless of focus timing
  // (POINTSTEPPER_DONE_BAR_SEQUEL_RECON — #563's deferred focus couldn't
  // fix it). Mounted with the screen, the link resolves exactly like every
  // other working input in the app. Do NOT reintroduce a conditional mount
  // or any focus-delay scheme here — and keep each input on its own
  // accessory id (see accessoryBaseId above).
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
            <RNTextInput
              style={[styles.valueInput, editing === 'points' && styles.valueInputFocused]}
              value={editing === 'points' ? editText : String(value)}
              onChangeText={setEditText}
              keyboardType="number-pad"
              returnKeyType="done"
              inputAccessoryViewID={pointsAccessoryId}
              selectTextOnFocus
              onFocus={startEditPoints}
              onBlur={handleSubmitEdit}
              onSubmitEditing={handleSubmitEdit}
            />

            {showConversion && (
              <View style={styles.dollarRow}>
                <Text
                  style={[styles.dollarPrefix, editing === 'dollars' && styles.dollarPrefixFocused]}
                >
                  $
                </Text>
                <RNTextInput
                  style={[styles.dollarInput, editing === 'dollars' && styles.dollarInputFocused]}
                  value={editing === 'dollars' ? editText : dollarValue}
                  onChangeText={setEditText}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  inputAccessoryViewID={dollarsAccessoryId}
                  selectTextOnFocus
                  onFocus={startEditDollars}
                  onBlur={handleSubmitEdit}
                  onSubmitEditing={handleSubmitEdit}
                />
              </View>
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
      {/* Both accessories render AFTER the container: the accessory resolves
          its input at ITS OWN mount, so the inputs must already be in the
          tree. The dollar accessory is gated on the same showConversion as
          its input so the pair always co-mounts. */}
      <KeyboardDoneAccessory nativeID={pointsAccessoryId} />
      {showConversion && <KeyboardDoneAccessory nativeID={dollarsAccessoryId} />}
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
  // Idle = the old valueText look (plain h3 number, invisible border keeps
  // the box from shifting on focus); focused = the old editInput look.
  valueInput: {
    ...Typography.h3,
    color: Colors.textPrimary,
    textAlign: 'center',
    minWidth: 64,
    height: 40,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.xs,
    paddingVertical: 0,
  },
  valueInputFocused: {
    borderColor: Colors.primary,
  },
  dollarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  dollarPrefix: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },
  dollarPrefixFocused: {
    color: Colors.textPrimary,
  },
  // Idle = the old dollarText look; focused = the old dollarEditInput look.
  dollarInput: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    textAlign: 'center',
    minWidth: 48,
    height: 28,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 4,
    paddingVertical: 0,
  },
  dollarInputFocused: {
    color: Colors.textPrimary,
    borderColor: Colors.primary,
  },
});
