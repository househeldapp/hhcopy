import React from 'react';
import { Pressable, View, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, BorderRadius } from '../../constants';

export type ChoreStatusDotStatus = 'approved' | 'awaiting_approval' | 'incomplete' | 'empty';

interface Props {
  status: ChoreStatusDotStatus;
  size?: number;
  onPress?: () => void;
}

// The chart's per-(date, profile, chore) status pip. Lifted out of
// ChoreChart so other surfaces (Home, My Chores) can adopt the same
// vocabulary later without re-implementing the three-state circle.
export function ChoreStatusDot({ status, size = 22, onPress }: Props) {
  if (status === 'empty') {
    // Reserve the layout slot so the row doesn't reflow when an empty
    // cell sits beside a filled one.
    return <View style={{ width: size, height: size }} />;
  }

  const dim = { width: size, height: size, borderRadius: BorderRadius.circle };

  let inner: React.ReactNode;
  if (status === 'approved') {
    inner = (
      <View style={[styles.filled, dim, { backgroundColor: Colors.success }]}>
        <Ionicons name="checkmark" size={Math.round(size * 0.55)} color={Colors.white} />
      </View>
    );
  } else if (status === 'awaiting_approval') {
    inner = (
      <View style={[styles.filled, dim, { backgroundColor: Colors.warning }]}>
        <Ionicons name="time" size={Math.round(size * 0.55)} color={Colors.white} />
      </View>
    );
  } else {
    // incomplete
    inner = <View style={[styles.empty, dim]} />;
  }

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [pressed && styles.pressed]}
        accessibilityRole="button"
      >
        {inner}
      </Pressable>
    );
  }

  return <>{inner}</>;
}

const styles = StyleSheet.create({
  filled: {
    justifyContent: 'center',
    alignItems: 'center',
  } as ViewStyle,
  empty: {
    borderWidth: 2,
    borderColor: Colors.border,
    backgroundColor: 'transparent',
  } as ViewStyle,
  pressed: {
    opacity: 0.6,
  } as ViewStyle,
});
