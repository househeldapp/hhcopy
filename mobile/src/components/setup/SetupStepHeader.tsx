/**
 * SetupStepHeader — the setup wizard's back-chevron + "Step X of Y" header
 * row (Componentize PR B). Extracted from five byte-identical hand-rolled
 * copies in (setup)/members, chores, rewards, allowance, and review; all
 * five rendered the same chevron, caption, and spacing, so the only prop
 * that varies is the step number.
 */
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing } from '../../constants';
import { Text } from '../ui';

interface SetupStepHeaderProps {
  step: number;
  total?: number;
  onBack: () => void;
}

export function SetupStepHeader({ step, total = 5, onBack }: SetupStepHeaderProps) {
  return (
    <View style={styles.header}>
      <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
        <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
      </Pressable>
      <Text variant="caption" color={Colors.textSecondary}>
        Step {step} of {total}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
