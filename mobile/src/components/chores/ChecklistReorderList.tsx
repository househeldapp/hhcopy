/**
 * ChecklistReorderList — drag-to-reorder editable checklist steps. QA-9 #13.
 *
 * Replaces the per-row up/down arrows with a 3-line drag handle, mirroring
 * RotationOrderList:
 *   - iOS / Android: long-press the ≡ handle → drag to reorder
 *     (react-native-draggable-flatlist over the GestureHandlerRootView at
 *     app/_layout.tsx). Each row keeps its editable TextInput + remove.
 *   - Web: react-native-gesture-handler drag is unreliable, so render the same
 *     rows with ↑/↓ arrow buttons (the prior behavior). jest takes this path's
 *     logic too — react-native-draggable-flatlist is mocked to null in
 *     jest.setup, so the arrow fallback is what's exercised in tests.
 *
 * Shared by SetupChoreEditor + (admin)/chores/create + edit so the three
 * checklist editors stay identical (parity rule).
 */
import React, { useCallback } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DraggableFlatList, {
  type RenderItemParams,
  ShadowDecorator,
} from 'react-native-draggable-flatlist';

import { Colors, Spacing } from '../../constants';
import { Text, TextInput } from '../ui';

export interface ChecklistReorderItem {
  id: string;
  description: string;
}

interface ChecklistReorderListProps<T extends ChecklistReorderItem> {
  items: T[];
  onChangeText: (id: string, text: string) => void;
  onRemove: (id: string) => void;
  onReorder: (items: T[]) => void;
}

export function ChecklistReorderList<T extends ChecklistReorderItem>({
  items,
  onChangeText,
  onRemove,
  onReorder,
}: ChecklistReorderListProps<T>) {
  const isWeb = Platform.OS === 'web';

  const moveBy = useCallback(
    (idx: number, delta: number) => {
      const target = idx + delta;
      if (target < 0 || target >= items.length) return;
      const next = [...items];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      onReorder(next);
    },
    [items, onReorder]
  );

  const number = (idx: number) => (
    <Text variant="caption" weight="semiBold" style={styles.number}>
      {idx + 1}
    </Text>
  );

  const field = (item: T, idx: number) => (
    <View style={styles.input}>
      <TextInput
        value={item.description}
        onChangeText={t => onChangeText(item.id, t)}
        placeholder={`Step ${idx + 1}`}
        autoCapitalize="sentences"
      />
    </View>
  );

  const removeBtn = (item: T, idx: number) => (
    <Pressable
      onPress={() => onRemove(item.id)}
      style={styles.iconBtn}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`Remove step ${idx + 1}`}
    >
      <Ionicons name="close-circle" size={20} color={Colors.error} />
    </Pressable>
  );

  if (isWeb) {
    return (
      <View style={styles.container}>
        {items.map((item, idx) => (
          <View key={item.id} style={styles.row}>
            {number(idx)}
            {field(item, idx)}
            <Pressable
              onPress={() => moveBy(idx, -1)}
              disabled={idx === 0}
              style={[styles.iconBtn, idx === 0 && styles.iconBtnDisabled]}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={`Move step ${idx + 1} up`}
            >
              <Ionicons name="arrow-up" size={18} color={Colors.textSecondary} />
            </Pressable>
            <Pressable
              onPress={() => moveBy(idx, 1)}
              disabled={idx === items.length - 1}
              style={[styles.iconBtn, idx === items.length - 1 && styles.iconBtnDisabled]}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={`Move step ${idx + 1} down`}
            >
              <Ionicons name="arrow-down" size={18} color={Colors.textSecondary} />
            </Pressable>
            {removeBtn(item, idx)}
          </View>
        ))}
      </View>
    );
  }

  const renderItem = ({ item, drag, isActive, getIndex }: RenderItemParams<T>) => {
    const idx = getIndex() ?? 0;
    return (
      <ShadowDecorator>
        <View style={[styles.row, isActive && styles.rowActive]}>
          {number(idx)}
          {field(item, idx)}
          <Pressable
            onLongPress={drag}
            disabled={isActive}
            style={styles.iconBtn}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Reorder step ${idx + 1}. Long-press to drag.`}
          >
            <Ionicons name="reorder-three-outline" size={22} color={Colors.textTertiary} />
          </Pressable>
          {removeBtn(item, idx)}
        </View>
      </ShadowDecorator>
    );
  };

  return (
    <View style={styles.container}>
      <DraggableFlatList
        data={items}
        keyExtractor={item => item.id}
        renderItem={renderItem}
        onDragEnd={({ data }) => onReorder(data)}
        activationDistance={8}
        nestedScrollEnabled
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  rowActive: { opacity: 0.9 },
  number: {
    width: 18,
    textAlign: 'center',
    color: Colors.textSecondary,
  },
  input: { flex: 1 },
  iconBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  iconBtnDisabled: { opacity: 0.4 },
});
