import React, { useState } from 'react';
import { View, Pressable, ScrollView, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing, BorderRadius, Shadows } from '../../constants';
import { choreTemplates, type ChoreTemplate } from '../../mocks/choreTemplates';
import { EffortDots } from './EffortDots';
import { Modal, Text } from '../ui';

interface SuggestionPickerProps {
  onSelect: (template: {
    name: string;
    icon: string;
    // Bryson #4: the preset's authored description — previously dropped on
    // this path (the setup wizard always copied it).
    description: string;
    effort: 1 | 2 | 3;
    points: number;
    room: string;
    category: string;
    // PR-FIX-1: forward the preset's FULL schedule so the Create-Chore form
    // seeds the real cadence (daily/weekly/monthly/custom) instead of falling
    // back to its WEEKLY default. `reminderInterval` is forwarded for contract
    // parity only — the admin form has no per-chore reminder control
    // (hotfix-6 Item 4); the caller does not consume it.
    defaultScheduleType?: ChoreTemplate['defaultScheduleType'];
    recurrencePattern?: ChoreTemplate['recurrencePattern'];
    recurrenceDays?: ChoreTemplate['recurrenceDays'];
    recurrenceInterval?: ChoreTemplate['recurrenceInterval'];
    monthlyDays?: ChoreTemplate['monthlyDays'];
    monthlyRules?: ChoreTemplate['monthlyRules'];
    reminderInterval?: ChoreTemplate['reminderInterval'];
    // Bryson UR #12: forward the preset's default assignment mode so the
    // Create-Chore form seeds Rotate for the flagged presets.
    defaultAssignmentMode?: ChoreTemplate['defaultAssignmentMode'];
  }) => void;
  // Bryson #4: "Blank Template" means start fresh — the host clears its
  // description (a leftover from a prior pick shouldn't survive).
  onBlank?: () => void;
}

const TEMPLATE_CATEGORIES = Object.keys(choreTemplates);

export const SuggestionPicker: React.FC<SuggestionPickerProps> = ({ onSelect, onBlank }) => {
  const [visible, setVisible] = useState(false);
  // Default every category to expanded so users see the actual templates
  // when the modal opens, not just collapsed category headers.
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(Object.keys(choreTemplates).map(k => [k, true]))
  );

  const toggleCategory = (cat: string) => {
    setExpandedCategories(prev => ({ ...prev, [cat]: !prev[cat] }));
  };

  const handleSelect = (template: ChoreTemplate) => {
    onSelect({
      name: template.name,
      icon: template.icon,
      description: template.description,
      effort: template.suggestedEffort,
      points: template.suggestedPoints,
      room: template.room,
      category: template.category,
      defaultScheduleType: template.defaultScheduleType,
      recurrencePattern: template.recurrencePattern,
      recurrenceDays: template.recurrenceDays,
      recurrenceInterval: template.recurrenceInterval,
      monthlyDays: template.monthlyDays,
      monthlyRules: template.monthlyRules,
      reminderInterval: template.reminderInterval,
      defaultAssignmentMode: template.defaultAssignmentMode,
    });
    setVisible(false);
  };

  const handleBlankTemplate = () => {
    onBlank?.();
    setVisible(false);
  };

  return (
    <View>
      <Pressable
        onPress={() => setVisible(true)}
        style={({ pressed }) => [styles.trigger, pressed && styles.triggerPressed]}
        accessibilityRole="button"
        accessibilityLabel="Choose a chore template"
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
        title="Choose a Template"
        scrollable={false}
      >
        <ScrollView
          style={styles.modalScroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Pressable
            onPress={handleBlankTemplate}
            style={({ pressed }) => [styles.blankOption, pressed && styles.itemPressed]}
            accessibilityRole="button"
          >
            <Ionicons name="document-outline" size={20} color={Colors.textSecondary} />
            <Text variant="body" color={Colors.textSecondary}>
              Blank Template
            </Text>
          </Pressable>

          {TEMPLATE_CATEGORIES.map(cat => {
            const isOpen = expandedCategories[cat] ?? false;
            const templates = choreTemplates[cat];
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
                        {/* Bryson QA #9: the preset's own icon leads the card */}
                        <Text variant="body">{tmpl.icon}</Text>
                        <Text variant="body" style={styles.templateName} numberOfLines={1}>
                          {tmpl.name}
                        </Text>
                      </View>
                      <View style={styles.templateRight}>
                        <EffortDots level={tmpl.suggestedEffort} size={6} />
                        <Text variant="caption" color={Colors.textSecondary}>
                          {tmpl.suggestedPoints} pts
                        </Text>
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
  triggerPressed: { opacity: 0.7 },
  triggerText: { flex: 1 },
  modalScroll: { maxHeight: 400 },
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
  itemPressed: { backgroundColor: Colors.surfaceSecondary },
  categoryBlock: { marginTop: Spacing.xs },
  categoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 44,
    gap: Spacing.xs,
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  templateName: { flexShrink: 1 },
  templateRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
});
