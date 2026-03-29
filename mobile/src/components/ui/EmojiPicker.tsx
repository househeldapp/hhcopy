import React from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  Modal as RNModal,
  Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';
import type { IconCategory } from '../../constants';

interface EmojiPickerProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (emoji: string) => void;
  categories: IconCategory[];
  title: string;
  selectedEmoji?: string;
}

const CELL_SIZE = 46;
const GAP = 8;
const PADDING = 20;
const { height: SCREEN_HEIGHT } = Dimensions.get('window');

export function EmojiPicker({
  visible,
  onClose,
  onSelect,
  categories,
  title,
  selectedEmoji,
}: EmojiPickerProps) {
  const handleSelect = (emoji: string) => {
    onSelect(emoji);
    onClose();
  };

  return (
    <RNModal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.card}>
          {/* Handle bar */}
          <View style={styles.handleBar} />

          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <Pressable onPress={onClose} style={styles.closeButton} hitSlop={8}>
              <Ionicons name="close" size={24} color={Colors.textSecondary} />
            </Pressable>
          </View>

          {/* Emoji grid */}
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {categories.map(category => (
              <View key={category.name} style={styles.categorySection}>
                <Text style={styles.categoryName}>{category.name}</Text>
                <View style={styles.emojiGrid}>
                  {category.emojis.map((emoji, index) => {
                    const isSelected = emoji === selectedEmoji;
                    return (
                      <Pressable
                        key={`${category.name}-${index}`}
                        onPress={() => handleSelect(emoji)}
                        style={[styles.emojiCell, isSelected && styles.emojiCellSelected]}
                      >
                        <Text style={styles.emoji}>{emoji}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </RNModal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  card: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: BorderRadius.lg,
    borderTopRightRadius: BorderRadius.lg,
    height: SCREEN_HEIGHT * 0.7,
  },
  handleBar: {
    width: 36,
    height: 4,
    backgroundColor: Colors.border,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: Spacing.xs,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: PADDING,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  title: {
    ...Typography.h3,
    color: Colors.textPrimary,
  },
  closeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: PADDING,
    paddingBottom: Spacing.xl,
  },
  categorySection: {
    marginBottom: Spacing.md,
  },
  categoryName: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: Spacing.xs,
  },
  emojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GAP,
  },
  emojiCell: {
    width: CELL_SIZE,
    height: CELL_SIZE,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiCellSelected: {
    borderWidth: 2,
    borderColor: Colors.primary,
    backgroundColor: Colors.surface,
  },
  emoji: {
    fontSize: 22,
  },
});
