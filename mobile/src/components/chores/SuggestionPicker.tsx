import React, { useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import { choreTemplates, type ChoreTemplate } from '../../mocks/choreTemplates';
import { EffortDots } from './EffortDots';
import { Modal } from '../ui';

interface SuggestionPickerProps {
  onSelect: (template: {
    name: string;
    icon: string;
    effort: 1 | 2 | 3;
    points: number;
    room: string;
    category: string;
  }) => void;
}

const TEMPLATE_CATEGORIES = Object.keys(choreTemplates);

export const SuggestionPicker: React.FC<SuggestionPickerProps> = ({ onSelect }) => {
  const [visible, setVisible] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});

  const toggleCategory = (cat: string) => {
    setExpandedCategories(prev => ({ ...prev, [cat]: !prev[cat] }));
  };

  const handleSelect = (template: ChoreTemplate) => {
    onSelect({
      name: template.name,
      icon: template.icon,
      effort: template.suggestedEffort,
      points: template.suggestedPoints,
      room: template.room,
      category: template.category,
    });
    setVisible(false);
  };

  const handleBlankTemplate = () => {
    setVisible(false);
  };

  return (
    <View>
      <Pressable
        onPress={() => setVisible(true)}
        style={({ pressed }) => [styles.trigger, pressed && styles.triggerPressed]}
      >
        <Ionicons name="bulb-outline" size={20} color={Colors.primary} />
        <Text style={styles.triggerText}>Start from suggestion</Text>
        <Ionicons name="chevron-down" size={18} color={Colors.textSecondary} />
      </Pressable>

      <Modal visible={visible} onClose={() => setVisible(false)} title="Choose a Template">
        <ScrollView
          style={styles.modalScroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Blank Template option */}
          <Pressable
            onPress={handleBlankTemplate}
            style={({ pressed }) => [styles.blankOption, pressed && styles.itemPressed]}
          >
            <Ionicons name="document-outline" size={20} color={Colors.textSecondary} />
            <Text style={styles.blankText}>Blank Template</Text>
          </Pressable>

          {/* Category groups */}
          {TEMPLATE_CATEGORIES.map(cat => {
            const isOpen = expandedCategories[cat] ?? false;
            const templates = choreTemplates[cat];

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
                        <Text style={styles.templateName}>{tmpl.name}</Text>
                      </View>
                      <View style={styles.templateRight}>
                        <EffortDots level={tmpl.suggestedEffort} size={6} />
                        <Text style={styles.templatePoints}>{tmpl.suggestedPoints} pts</Text>
                      </View>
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
  blankOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    minHeight: 48,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  blankText: {
    ...Typography.body,
    color: Colors.textSecondary,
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
    marginRight: Spacing.xs,
  },
  templateName: {
    ...Typography.body,
    color: Colors.textPrimary,
  },
  templateRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  templatePoints: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
});
