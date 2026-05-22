/**
 * UnitToggle — pts ↔ $ segmented toggle.
 *
 * Phase 3 hotfix 7 (Item 6): allowance amount inputs need a points-or-
 * dollars switch. Internally the household economy is points (10 pts =
 * $1 per the project conversion ratio); this control just changes how
 * the input shows the value and which conversion the caller runs on
 * user input.
 *
 * Tight visual scope on purpose — meant to live inline next to a numeric
 * TextInput, not as a full SegmentedToggle row.
 */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BorderRadius, Colors, Spacing } from '../../constants';
import { Text } from './Text';

export type UnitMode = 'pts' | 'dollars';

interface UnitToggleProps {
  value: UnitMode;
  onChange: (next: UnitMode) => void;
}

export function UnitToggle({ value, onChange }: UnitToggleProps) {
  return (
    <View style={styles.container}>
      <Pressable
        onPress={() => onChange('pts')}
        style={[styles.segment, value === 'pts' && styles.segmentActive]}
        accessibilityRole="button"
        accessibilityLabel="Show as points"
        accessibilityState={{ selected: value === 'pts' }}
      >
        <Text
          variant="caption"
          weight={value === 'pts' ? 'semiBold' : 'medium'}
          color={value === 'pts' ? Colors.surface : Colors.textSecondary}
        >
          pts
        </Text>
      </Pressable>
      <Pressable
        onPress={() => onChange('dollars')}
        style={[styles.segment, value === 'dollars' && styles.segmentActive]}
        accessibilityRole="button"
        accessibilityLabel="Show as dollars"
        accessibilityState={{ selected: value === 'dollars' }}
      >
        <Text
          variant="caption"
          weight={value === 'dollars' ? 'semiBold' : 'medium'}
          color={value === 'dollars' ? Colors.surface : Colors.textSecondary}
        >
          $
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.sm,
    padding: 2,
  },
  segment: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: BorderRadius.sm,
    minWidth: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: Colors.primary,
  },
});
