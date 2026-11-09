import React, { useState } from 'react';
import { View, Pressable, ScrollView, StyleSheet, ViewStyle, Text as RNText } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing, BorderRadius, Shadows } from '../../constants';
import { rewardTemplates, type RewardTemplate } from '../../constants/rewardTemplates';
import { Modal, Text } from '../ui';

interface RewardSuggestionPickerProps {
  onSelect: (template: RewardTemplate) => void;
}

const TEMPLATE_CATEGORIES = Object.keys(rewardTemplates);

export const RewardSuggestionPicker: React.FC<RewardSuggestionPickerProps> = ({ onSelect }) => {
  const [visible, setVisible] = useState(false);
  // Default every category to expanded so users see the actual templates
  // when the modal opens, not just collapsed category headers.
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(Object.keys(rewardTemplates).map(k => [k, true]))
  );

  const toggleCategory = (cat: string) => {
    setExpandedCategories(prev => ({ ...prev, [cat]: !prev[cat] }));
  };

  const handleSelect = (template: RewardTemplate) => {
    onSelect(template);
    setVisible(false);
  };

  return (
    <View>
      <Pressable
        onPress={() => setVisible(true)}
        style={({ pressed }) => [styles.trigger, pressed && styles.triggerPressed]}
        accessibilityRole="button"
        accessibilityLabel="Choose a reward template"
      >
        <Ionicons name="bulb-outline" size={20} color={Colors.primary} />
        <Text variant="body" color={Colors.primary} style={styles.triggerText}>
          Start from suggestion
        </Text>
        <Ionicons name="chevron-down" size={18} color={Colors.textSecondary} />
      </Pressable>

      {/* scrollable={false}: the body is already a ScrollView. Nesting one
          inside the Modal's would make both compete for the same gesture. */}
      <Modal
        visible={visible}
        onClose={() => setVisible(false)}
        title="Choose a Reward"
        scrollable={false}
      >
        <ScrollView
          style={styles.modalScroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {TEMPLATE_CATEGORIES.map(cat => {
            const isOpen = expandedCategories[cat] ?? false;
            const templates = rewardTemplates[cat];
            return (
              <View key={cat} style={styles.categoryBlock}>
                <Pressable
                  onPress={() => toggleCategory(cat)}
                  style={styles.categoryHeader}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                >
                  <Ionicons
                    name={isOpen ? 'chevron-down' : 'chevron-forward'}
                    size={16}
                    color={Colors.textSecondary}
                  />
                  <Text variant="body" weight="semiBold">
                    {cat}
                  </Text>
                  <Text variant="caption" color={Colors.textTertiary}>
                    ({templates.length})
                  </Text>
                </Pressable>
                {isOpen &&
                  templates.map(tmpl => (
                    <Pressable
                      key={tmpl.name}
                      onPress={() => handleSelect(tmpl)}
                      style={({ pressed }) => [styles.templateItem, pressed && styles.itemPressed]}
                      accessibilityRole="button"
                    >
                      <View style={styles.templateLeft}>
                        <RNText style={styles.templateIcon}>{tmpl.icon}</RNText>
                        <Text variant="body" style={styles.templateName}>
                          {tmpl.name}
                        </Text>
                      </View>
                      <Text variant="caption" color={Colors.textSecondary}>
                        {tmpl.suggestedPoints} pts
                      </Text>
                    </Pressable>
                  ))}
              </View>
            );
          })}
        </ScrollView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    minHeight: 48,
    gap: Spacing.xs,
    ...Shadows.sm,
  } as ViewStyle,
  triggerPressed: { opacity: 0.7 },
  triggerText: { flex: 1 },
  modalScroll: { maxHeight: 400 },
  itemPressed: { backgroundColor: Colors.surfaceSecondary },
  categoryBlock: { marginTop: Spacing.xs },
  categoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 44,
    gap: Spacing.xs,
  },
  // A long template name wraps instead of pushing "N pts" off the right edge.
  templateName: {
    flexShrink: 1,
  },
  templateItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.xs,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.xs,
    minHeight: 44,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  templateLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginRight: Spacing.xs,
  },
  templateIcon: {
    fontSize: 20,
  },
});
