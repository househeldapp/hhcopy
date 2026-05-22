/**
 * Checkbox — labelled boolean control used by the dual COPPA consent
 * checkboxes on /(setup)/account. The Toggle component covers binary
 * toggles inside a settings row; this is the more compact "click box,
 * read label" affordance that consent forms expect.
 */

import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { BorderRadius, Colors, Spacing } from '../../constants';
import { Text } from './Text';

interface CheckboxProps {
  value: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}

export function Checkbox({ value, onChange, label, description, disabled }: CheckboxProps) {
  return (
    <Pressable
      style={[styles.row, disabled && styles.rowDisabled]}
      onPress={() => !disabled && onChange(!value)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={label}
      hitSlop={4}
    >
      <View style={[styles.box, value && styles.boxChecked]}>
        {value ? <Ionicons name="checkmark" size={16} color={Colors.white} /> : null}
      </View>
      <View style={styles.text}>
        <Text variant="body">{label}</Text>
        {description ? (
          <Text variant="caption" color={Colors.textSecondary}>
            {description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  rowDisabled: {
    opacity: 0.6,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: BorderRadius.sm,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  boxChecked: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  text: {
    flex: 1,
    gap: Spacing.xxs,
  },
});
