import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius } from '../../constants';
import { Text } from '../ui';
import type { ChecklistItem } from '../../types';

interface ChecklistViewProps {
  items: ChecklistItem[];
  completed: Record<string, boolean>;
  onToggle: (itemId: string) => void;
  readOnly?: boolean;
}

export const ChecklistView: React.FC<ChecklistViewProps> = ({
  items,
  completed,
  onToggle,
  readOnly = false,
}) => {
  const completedCount = items.filter(item => completed[item.id]).length;
  const totalCount = items.length;
  const progress = totalCount > 0 ? completedCount / totalCount : 0;

  return (
    <View style={styles.container}>
      <View style={styles.progressHeader}>
        <Text variant="bodySmall" color={Colors.textSecondary} style={styles.progressTextSpacing}>
          {completedCount} of {totalCount} steps done
        </Text>
        <View style={styles.progressBarTrack}>
          <View style={[styles.progressBarFill, { width: `${progress * 100}%` }]} />
        </View>
      </View>

      {items.map(item => {
        const isCompleted = !!completed[item.id];
        return (
          <Pressable
            key={item.id}
            onPress={() => {
              if (!readOnly) {
                onToggle(item.id);
              }
            }}
            disabled={readOnly}
            style={styles.itemRow}
            hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isCompleted, disabled: readOnly }}
          >
            <View style={styles.checkboxArea}>
              <Ionicons
                name={isCompleted ? 'checkbox' : 'square-outline'}
                size={24}
                color={isCompleted ? Colors.success : Colors.textTertiary}
              />
            </View>
            <Text
              variant="body"
              color={isCompleted ? Colors.textTertiary : Colors.textPrimary}
              style={[styles.itemText, isCompleted && styles.itemTextCompleted]}
              numberOfLines={2}
            >
              {item.description}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: Spacing.xs,
  },
  progressHeader: {
    marginBottom: Spacing.xs,
  },
  progressTextSpacing: {
    marginBottom: 4,
  },
  progressBarTrack: {
    height: 4,
    backgroundColor: Colors.border,
    borderRadius: BorderRadius.sm,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: 4,
    backgroundColor: Colors.success,
    borderRadius: BorderRadius.sm,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingVertical: 4,
  },
  checkboxArea: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemText: {
    flex: 1,
  },
  itemTextCompleted: {
    textDecorationLine: 'line-through',
  },
});
