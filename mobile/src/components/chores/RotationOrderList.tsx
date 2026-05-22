/**
 * RotationOrderList — drag-to-reorder picker for chore rotation order
 * (Phase 3 hotfix 8 Item 1).
 *
 * The list of selected assignees IS the rotation order. Reordering
 * the array changes who gets the next instance in a rotating chore.
 * Used inside (admin)/chores/create.tsx and edit/[id].tsx when
 * rotationMode === 'rotate' AND selectedAssignees.length >= 2.
 *
 * iOS / Android: long-press an avatar row → drag handle activates →
 * drag to reorder. Uses react-native-draggable-flatlist on top of
 * the GestureHandlerRootView mounted at app/_layout.tsx:83.
 *
 * Web: react-native-gesture-handler has degraded web support and
 * long-press-drag doesn't work reliably under react-native-web.
 * Render the same rows with explicit ↑ / ↓ arrow buttons instead,
 * which mutate the same array. Both paths feed the same
 * onChangeOrder callback.
 */

import React, { useCallback } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DraggableFlatList, {
  type RenderItemParams,
  ScaleDecorator,
  ShadowDecorator,
} from 'react-native-draggable-flatlist';

import { BorderRadius, Colors, Spacing } from '../../constants';
import { Avatar, Text } from '../ui';
import type { Profile } from '../../types';

interface RotationOrderListProps {
  /** Selected profile IDs in current rotation order. */
  value: string[];
  /** Pool to resolve IDs against (typically `profiles` from useProfileStore). */
  profiles: Profile[];
  /** Called with the new order on each reorder commit. */
  onChange: (next: string[]) => void;
}

// Resolves the profile IDs into rich rows. Filtering out unresolvable
// IDs keeps the UI from crashing if a kid is removed mid-edit.
function buildRows(value: string[], profiles: Profile[]): Profile[] {
  const byId = new Map(profiles.map(p => [p.id, p] as const));
  const rows: Profile[] = [];
  for (const id of value) {
    const p = byId.get(id);
    if (p) rows.push(p);
  }
  return rows;
}

export function RotationOrderList({ value, profiles, onChange }: RotationOrderListProps) {
  const rows = buildRows(value, profiles);
  const isWeb = Platform.OS === 'web';

  const moveBy = useCallback(
    (idx: number, delta: number) => {
      const target = idx + delta;
      if (target < 0 || target >= value.length) return;
      const next = [...value];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      onChange(next);
    },
    [value, onChange]
  );

  // Web fallback: same row layout but with up/down arrow buttons in
  // place of the drag handle. The render shape stays consistent so
  // visual review on Vercel matches TestFlight (just no long-press).
  if (isWeb) {
    return (
      <View style={styles.container}>
        {rows.map((profile, idx) => (
          <View key={profile.id} style={styles.row}>
            <View style={styles.orderBadge}>
              <Text variant="caption" weight="semiBold" color={Colors.textSecondary}>
                {idx + 1}
              </Text>
            </View>
            <Avatar
              name={profile.name}
              size="sm"
              backgroundColor={profile.avatarColor}
              imageUrl={profile.avatarUrl}
            />
            <Text variant="body" weight="medium" style={styles.rowName}>
              {profile.name}
            </Text>
            <View style={styles.arrowGroup}>
              <Pressable
                onPress={() => moveBy(idx, -1)}
                disabled={idx === 0}
                style={({ pressed }) => [
                  styles.arrowButton,
                  pressed && styles.arrowButtonPressed,
                  idx === 0 && styles.arrowButtonDisabled,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Move ${profile.name} up`}
                hitSlop={6}
              >
                <Ionicons
                  name="chevron-up"
                  size={16}
                  color={idx === 0 ? Colors.textTertiary : Colors.textPrimary}
                />
              </Pressable>
              <Pressable
                onPress={() => moveBy(idx, 1)}
                disabled={idx === rows.length - 1}
                style={({ pressed }) => [
                  styles.arrowButton,
                  pressed && styles.arrowButtonPressed,
                  idx === rows.length - 1 && styles.arrowButtonDisabled,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Move ${profile.name} down`}
                hitSlop={6}
              >
                <Ionicons
                  name="chevron-down"
                  size={16}
                  color={idx === rows.length - 1 ? Colors.textTertiary : Colors.textPrimary}
                />
              </Pressable>
            </View>
          </View>
        ))}
      </View>
    );
  }

  const renderItem = ({ item, drag, isActive, getIndex }: RenderItemParams<Profile>) => {
    const idx = getIndex() ?? 0;
    return (
      <ScaleDecorator activeScale={1.04}>
        <ShadowDecorator>
          <Pressable
            onLongPress={drag}
            disabled={isActive}
            style={[styles.row, isActive && styles.rowActive]}
            accessibilityRole="button"
            accessibilityLabel={`${item.name}, position ${idx + 1} of ${rows.length}. Long-press to drag.`}
          >
            <View style={styles.orderBadge}>
              <Text variant="caption" weight="semiBold" color={Colors.textSecondary}>
                {idx + 1}
              </Text>
            </View>
            <Avatar
              name={item.name}
              size="sm"
              backgroundColor={item.avatarColor}
              imageUrl={item.avatarUrl}
            />
            <Text variant="body" weight="medium" style={styles.rowName}>
              {item.name}
            </Text>
            <Ionicons name="reorder-three-outline" size={22} color={Colors.textTertiary} />
          </Pressable>
        </ShadowDecorator>
      </ScaleDecorator>
    );
  };

  return (
    <View style={styles.container}>
      <DraggableFlatList
        data={rows}
        keyExtractor={item => item.id}
        renderItem={renderItem}
        onDragEnd={({ data }) => onChange(data.map(p => p.id))}
        activationDistance={8}
        // The form is inside a ScrollView; without nestedScrollEnabled
        // (and the long-press gating below) the parent steals the
        // vertical pan and the row never drags. Long-press to grab
        // resolves the gesture conflict.
        nestedScrollEnabled
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: Spacing.xs,
  },
  rowActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.surfaceSecondary,
  },
  rowName: {
    flex: 1,
  },
  orderBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowGroup: {
    flexDirection: 'row',
    gap: 4,
  },
  arrowButton: {
    width: 32,
    height: 32,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowButtonPressed: {
    opacity: 0.7,
  },
  arrowButtonDisabled: {
    opacity: 0.4,
  },
});
