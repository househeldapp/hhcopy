/**
 * OverdueGroupCard — QA-9 #6+#7 (Option A, display-only).
 *
 * Renders a group of overdue instances of the same chore as ONE collapsed row
 * ("{chore} — N missed") that expands to the individual ChoreCards. A group of
 * one renders as a plain ChoreCard (no grouping chrome). Display only — each
 * instance stays a distinct card; completion/approval/points are unchanged.
 */
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing, BorderRadius } from '../../constants';
import type { ChoreInstance } from '../../types';
import type { OverdueGroup } from '../../stores/choreStore';
import { Text } from '../ui';
import { ChoreCard } from './ChoreCard';

interface OverdueGroupCardProps {
  group: OverdueGroup;
  onCardPress: (instance: ChoreInstance) => void;
  showAssignee?: boolean;
}

// PERF-2: memoized — re-renders only when its group (stable identity from
// the screen's memoized grouping), handler, or showAssignee change. ChoreCard
// now takes the instance-receiving handler directly, so no per-render
// closures are created for the children.
function OverdueGroupCardInner({
  group,
  onCardPress,
  showAssignee = false,
}: OverdueGroupCardProps) {
  const [expanded, setExpanded] = useState(false);
  const count = group.instances.length;

  if (count <= 1) {
    const only = group.instances[0];
    return <ChoreCard instance={only} onPress={onCardPress} showAssignee={showAssignee} />;
  }

  return (
    <View style={styles.container}>
      <Pressable
        onPress={() => setExpanded(e => !e)}
        style={({ pressed }) => [styles.summary, pressed && styles.summaryPressed]}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${group.choreName}, ${count} missed`}
      >
        <Ionicons name="alert-circle" size={20} color={Colors.error} />
        <View style={styles.summaryText}>
          <Text variant="body" weight="semiBold" numberOfLines={1}>
            {group.choreName}
          </Text>
          <Text variant="caption" color={Colors.error}>
            {`${count} missed`}
          </Text>
        </View>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={Colors.textTertiary}
        />
      </Pressable>

      {expanded && (
        <View style={styles.children}>
          {group.instances.map(instance => (
            <ChoreCard
              key={instance.id}
              instance={instance}
              onPress={onCardPress}
              showAssignee={showAssignee}
            />
          ))}
        </View>
      )}
    </View>
  );
}

export const OverdueGroupCard = React.memo(OverdueGroupCardInner);

const styles = StyleSheet.create({
  container: {
    gap: Spacing.xs,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.error,
    borderRadius: BorderRadius.lg,
    padding: Spacing.smPlus,
  },
  summaryPressed: {
    opacity: 0.7,
  },
  summaryText: {
    flex: 1,
    gap: 2,
  },
  children: {
    gap: Spacing.xs,
    paddingLeft: Spacing.sm,
  },
});
