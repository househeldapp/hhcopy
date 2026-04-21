import React, { useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import { rewardTemplates, type RewardTemplate } from '../../constants/rewardTemplates';
import { Modal } from '../ui';

interface RewardSuggestionPickerProps {
  onSelect: (template: {
    name: string;
    icon: string;
    points: number;
    maxRedemptionsPerMonth: number | null;
  }) => void;
}

const TEMPLATE_CATEGORIES = Object.keys(rewardTemplates);

export const RewardSuggestionPicker: React.FC<RewardSuggestionPickerProps> = ({ onSelect }) => {
  const [visible, setVisible] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});

  const toggleCategory = (cat: string) => {
    setExpandedCategories(prev => ({ ...prev, [cat]: !prev[cat] }));
  };

  const handleSelect = (template: RewardTemplate) => {
    onSelect({
      name: template.name,
      icon: template.icon,
      points: template.suggestedPoints,
      maxRedemptionsPerMonth: template.maxRedemptionsPerMonth,
    });
    setVisible(false);
  };

  return (
    <View>
      <Pressable
        onPress={() => setVisible(true)}
        style={({ pressed }) => [styles.trigger, pressed && styles.triggerPressed]}
      >
        <Ionicons name="bulb-outline" size={20} color={Colors.primary} />
        <Text style={styles.triggerText}>Suggested Rewards</Text>
        <Ionicons name="chevron-down" size={18} color={Colors.textSecondary} />
      </Pressable>

      <Modal visible={visible} onClose={() => setVisible(false)} title="Choose a Reward">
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
                <Pressable onPress={() => toggleCategory(cat)} style={styles.categoryHeader}>
                  <Ionicons
                    name={isOpen ? 'chevron-down' : 'chevron-forward'}
                    size={16}
                    color={Colors.textSecondary}
                  />
                  <Text style={styles.categoryName}>{cat}</Text>
                  <Text style={styles.categoryCount}>({templates.length})</Text>
                </Pressable>

                {isOpen &&
                  templates.map(tmpl => (
                    <Pressable
                      key={tmpl.name}
                      onPress={() => handleSelect(tmpl)}
                      style={({ pressed }) => [styles.templateItem, pressed && styles.itemPressed]}
                    >
                      <View style={styles.templateLeft}>
                        <Text style={styles.templateIcon}>{tmpl.icon}</Text>
                        <Text style={styles.templateName}>{tmpl.name}</Text>
                      </View>
                      <Text style={styles.templatePoints}>{tmpl.suggestedPoints} pts</Text>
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
  triggerPressed: {
    opacity: 0.7,
  },
  triggerText: {
    ...Typography.body,
    color: Colors.primary,
    flex: 1,
  },
  modalScroll: {
    maxHeight: 400,
  },
  itemPressed: {
    backgroundColor: Colors.surfaceSecondary,
  },
  categoryBlock: {
    marginTop: Spacing.xs,
  },
  categoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 44,
    gap: Spacing.xs,
  },
  categoryName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  categoryCount: {
    ...Typography.caption,
    color: Colors.textTertiary,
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
  templateName: {
    ...Typography.body,
    color: Colors.textPrimary,
  },
  templatePoints: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
});
