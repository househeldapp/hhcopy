/**
 * SetupTitleArea — h2 title + secondary subtitle block used by the two
 * setup preset-picker screens (Componentize PR C). Extracted alongside
 * PresetCardGrid because these two screens' blocks were byte-identical;
 * the other setup screens' title blocks live in structurally different
 * containers and stay hand-rolled (finding-3 leftover, post-launch).
 *
 * Rendered as the first child of the screen's padded ScrollView, so it
 * scrolls away with the suggestions: fixed above them, at Accessibility XL
 * it left the grid a sliver (S-42). The ScrollView supplies the side padding.
 */
import { StyleSheet, View } from 'react-native';

import { Colors, Spacing } from '../../constants';
import { Text } from '../ui';

interface SetupTitleAreaProps {
  title: string;
  subtitle: string;
}

export function SetupTitleArea({ title, subtitle }: SetupTitleAreaProps) {
  return (
    <View style={styles.titleArea}>
      <Text variant="h2">{title}</Text>
      <Text variant="body" color={Colors.textSecondary}>
        {subtitle}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  titleArea: {
    paddingBottom: Spacing.sm,
    gap: Spacing.xs,
  },
});
