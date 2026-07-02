/**
 * PresetCardGrid — the setup preset-picker grid stack shared by
 * (setup)/chores and (setup)/rewards (Componentize PR C). Renders, in
 * order: the "Your items" section (added cards with checkmark + delete
 * chip, shown only when non-empty), the dashed "Create your own" card in
 * its own section, and the suggestion sections grouped by category.
 *
 * Extracted from two near-verbatim copies. The one behavioral divergence
 * was the card-internal gap (chores 6 / rewards 4 — accidental drift from
 * UR #14; rewards' own create card already used 6). This component
 * standardizes on GAP 6 — an INTENDED visual change to the rewards grid
 * (~2px more space between icon/label/caption), which also fixes the
 * rewards grid's internal inconsistency. One-line change here if Bryson
 * prefers 4.
 *
 * Per-type content differences stay at the call site as data: fallback
 * icon, section copy, and the optional caption line (rewards' "N pts").
 * The grid itself is dumb and presentational.
 */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { BorderRadius, Colors, Spacing } from '../../constants';
import { EmojiIcon, Text } from '../ui';

export interface PresetCardItem {
  key: string;
  icon: string | undefined;
  label: string;
  // Optional second line (e.g. rewards' "50 pts"). Omitted for chores.
  caption?: string;
}

interface PresetCardGridProps {
  addedTitle: string;
  addedItems: PresetCardItem[];
  onEditAdded: (index: number) => void;
  onRemoveAdded: (index: number) => void;
  createTitle: string;
  createAccessibilityLabel: string;
  onCreateOwn: () => void;
  suggestionSections: { title: string; items: PresetCardItem[] }[];
  onAddSuggestion: (item: PresetCardItem) => void;
  fallbackIcon: string;
  cardMinWidth?: number;
}

const DEFAULT_CARD_MIN_WIDTH = 96;

export function PresetCardGrid({
  addedTitle,
  addedItems,
  onEditAdded,
  onRemoveAdded,
  createTitle,
  createAccessibilityLabel,
  onCreateOwn,
  suggestionSections,
  onAddSuggestion,
  fallbackIcon,
  cardMinWidth = DEFAULT_CARD_MIN_WIDTH,
}: PresetCardGridProps) {
  const sizing = { minWidth: cardMinWidth, minHeight: cardMinWidth };

  return (
    <>
      {addedItems.length > 0 ? (
        <View style={styles.section}>
          <Text variant="caption" color={Colors.textSecondary} style={styles.sectionLabel}>
            {addedTitle}
          </Text>
          <View style={styles.grid}>
            {addedItems.map((item, idx) => (
              <Pressable
                key={item.key}
                style={[styles.addedCard, sizing]}
                onPress={() => onEditAdded(idx)}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${item.label}`}
              >
                <View style={styles.checkmark}>
                  <Ionicons name="checkmark" size={12} color={Colors.surface} />
                </View>
                <EmojiIcon
                  emoji={item.icon || fallbackIcon}
                  size="md"
                  containerBg={Colors.emojiTintNeutral}
                  containerRadius="md"
                />
                <Text
                  variant="caption"
                  weight="semiBold"
                  numberOfLines={2}
                  style={styles.cardLabel}
                >
                  {item.label}
                </Text>
                {item.caption ? (
                  <Text variant="caption" color={Colors.textSecondary}>
                    {item.caption}
                  </Text>
                ) : null}
                <Pressable
                  onPress={e => {
                    e.stopPropagation();
                    onRemoveAdded(idx);
                  }}
                  style={styles.deleteChip}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${item.label}`}
                >
                  <Ionicons name="close" size={12} color={Colors.error} />
                </Pressable>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {/* Blank-slate entry — its own row above the category sections. Dashed
          outline + primary "+" so it reads as "create" (QA-3 Item 2 / UR #14). */}
      <View style={styles.section}>
        <Text variant="caption" color={Colors.textSecondary} style={styles.sectionLabel}>
          {createTitle}
        </Text>
        <View style={styles.grid}>
          <Pressable
            style={[styles.createCard, sizing]}
            onPress={onCreateOwn}
            accessibilityRole="button"
            accessibilityLabel={createAccessibilityLabel}
          >
            <Ionicons name="add" size={28} color={Colors.primary} />
            <Text
              variant="caption"
              weight="semiBold"
              color={Colors.primary}
              numberOfLines={2}
              style={styles.cardLabel}
            >
              Create your own
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Suggestions grouped by category — one titled section per category. */}
      {suggestionSections.map(({ title, items }) => (
        <View key={title} style={styles.section}>
          <Text variant="caption" color={Colors.textSecondary} style={styles.sectionLabel}>
            {title}
          </Text>
          <View style={styles.grid}>
            {items.map(item => (
              <Pressable
                key={item.key}
                style={[styles.presetCard, sizing]}
                onPress={() => onAddSuggestion(item)}
                accessibilityRole="button"
                accessibilityLabel={`Add ${item.label}`}
              >
                <EmojiIcon
                  emoji={item.icon || fallbackIcon}
                  size="md"
                  containerBg={Colors.emojiTintNeutral}
                  containerRadius="md"
                />
                <Text variant="caption" numberOfLines={2} style={styles.cardLabel}>
                  {item.label}
                </Text>
                {item.caption ? (
                  <Text variant="caption" color={Colors.textSecondary}>
                    {item.caption}
                  </Text>
                ) : null}
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </>
  );
}

// Card-internal icon/label/caption gap — standardized on 6 (see header
// comment; the rewards preset/added cards previously used 4).
const CARD_CONTENT_GAP = 6;

const styles = StyleSheet.create({
  section: {
    gap: Spacing.xs,
  },
  sectionLabel: {
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  // Phase 3 hotfix 8 Item 6: flexBasis + flexGrow so cards fill the
  // row width instead of leaving a ~31px dead strip on the right.
  // 3 per row on iPhone (343pt usable); min width keeps tablets from
  // stretching cards too wide.
  presetCard: {
    flexBasis: '30%',
    flexGrow: 1,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.xs,
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: CARD_CONTENT_GAP,
  },
  addedCard: {
    flexBasis: '30%',
    flexGrow: 1,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.xs,
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: CARD_CONTENT_GAP,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  createCard: {
    flexBasis: '30%',
    flexGrow: 1,
    backgroundColor: Colors.background,
    borderRadius: BorderRadius.md,
    padding: Spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    gap: CARD_CONTENT_GAP,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderStyle: 'dashed',
  },
  cardLabel: {
    textAlign: 'center',
  },
  checkmark: {
    position: 'absolute',
    top: 4,
    left: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteChip: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
