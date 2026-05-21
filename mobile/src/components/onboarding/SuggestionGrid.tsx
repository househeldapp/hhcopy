import React, { useState, useCallback, useMemo } from 'react';
import { View, Pressable, ScrollView, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius, Shadows } from '../../constants';
import { Text } from '../ui';

// Each grid card needs at minimum a stable id, a display name, and an icon.
// The renderCard prop takes a fully-typed item and a selection flag, which
// lets the caller render whatever metadata fits the domain (points, effort,
// max redemptions, etc.) without this component knowing.
export interface SuggestionItem {
  id: string;
  name: string;
  icon: string;
}

export interface SuggestionGridProps<T extends SuggestionItem> {
  items: T[];
  preselectedIds?: string[];
  onSelectionChange: (selectedIds: string[]) => void;
  renderCardMeta?: (item: T) => React.ReactNode;
  emptyLabel?: string;
}

export function SuggestionGrid<T extends SuggestionItem>({
  items,
  preselectedIds = [],
  onSelectionChange,
  renderCardMeta,
  emptyLabel = 'No suggestions available',
}: SuggestionGridProps<T>) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(preselectedIds));

  // Notify the parent on every change so it can keep the count chip and the
  // Continue handler in sync.
  const updateSelection = useCallback(
    (next: Set<string>) => {
      setSelectedIds(next);
      onSelectionChange(Array.from(next));
    },
    [onSelectionChange]
  );

  const toggle = useCallback(
    (id: string) => {
      const next = new Set(selectedIds);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      updateSelection(next);
    },
    [selectedIds, updateSelection]
  );

  // Pre-selected items float to the top so the user sees the "default
  // setup" state visually grouped, then everything else.
  const sortedItems = useMemo(() => {
    const preselect = new Set(preselectedIds);
    return [...items].sort((a, b) => {
      const aPre = preselect.has(a.id) ? 0 : 1;
      const bPre = preselect.has(b.id) ? 0 : 1;
      if (aPre !== bPre) return aPre - bPre;
      return a.name.localeCompare(b.name);
    });
  }, [items, preselectedIds]);

  if (items.length === 0) {
    return (
      <View style={styles.empty}>
        <Text variant="body" color={Colors.textTertiary}>
          {emptyLabel}
        </Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.gridContent} showsVerticalScrollIndicator={false}>
      <View style={styles.grid}>
        {sortedItems.map(item => {
          const isSelected = selectedIds.has(item.id);
          return (
            <Pressable
              key={item.id}
              onPress={() => toggle(item.id)}
              style={({ pressed }) => [
                styles.card,
                isSelected && styles.cardSelected,
                pressed && styles.cardPressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${isSelected ? 'Deselect' : 'Select'} ${item.name}`}
            >
              <View style={styles.cardTopRow}>
                <Text style={styles.cardIcon}>{item.icon}</Text>
                <View style={[styles.checkBadge, isSelected && styles.checkBadgeSelected]}>
                  {isSelected ? <Ionicons name="checkmark" size={14} color={Colors.white} /> : null}
                </View>
              </View>
              <Text
                variant="bodySmall"
                weight={isSelected ? 'semiBold' : 'regular'}
                style={styles.cardName}
                numberOfLines={2}
              >
                {item.name}
              </Text>
              {renderCardMeta ? <View style={styles.cardMeta}>{renderCardMeta(item)}</View> : null}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const CARD_WIDTH = '48%' as const; // 2 columns with gap

const styles = StyleSheet.create({
  gridContent: {
    paddingBottom: Spacing.md,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  empty: {
    padding: Spacing.lg,
    alignItems: 'center',
  },
  card: {
    width: CARD_WIDTH,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderColor: Colors.border,
    padding: Spacing.sm,
    minHeight: 88,
    ...Shadows.sm,
  } as ViewStyle,
  cardSelected: {
    borderColor: Colors.primary,
    backgroundColor: `${Colors.primary}08`,
  },
  cardPressed: {
    opacity: 0.85,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  cardIcon: {
    fontSize: 24,
    lineHeight: 29,
  },
  checkBadge: {
    width: 20,
    height: 20,
    borderRadius: BorderRadius.circle,
    borderWidth: 1.5,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
  },
  checkBadgeSelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  cardName: {
    color: Colors.textPrimary,
  },
  cardMeta: {
    marginTop: 4,
  },
});
