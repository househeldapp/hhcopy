import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Colors, Spacing, BorderRadius, Typography } from '../../constants';
import { Modal } from './Modal';
import { Text } from './Text';

export interface ActionSheetAction {
  label: string;
  onPress: () => void | Promise<void>;
  style?: 'default' | 'destructive';
}

interface ActionSheetProps {
  visible: boolean;
  title?: string;
  message?: string;
  actions: ActionSheetAction[];
  onCancel: () => void;
  cancelLabel?: string;
}

// Vertical stack of action buttons + Cancel at bottom. Renders via
// Modal → PortalSafeModal so it works correctly on web (Alert.alert
// with a buttons array silently no-ops on react-native-web). Mirrors
// the ConfirmDialog API for the multi-button case where ConfirmDialog's
// two-button shape (confirm/cancel) isn't enough.
//
// Destructive actions render in Colors.error; default actions in
// Colors.primary. Cancel is always last and uses ghost styling.
export function ActionSheet({
  visible,
  title,
  message,
  actions,
  onCancel,
  cancelLabel = 'Cancel',
}: ActionSheetProps) {
  return (
    <Modal visible={visible} onClose={onCancel} title={title}>
      <View style={styles.body}>
        {message ? (
          <Text variant="body" color={Colors.textSecondary} style={styles.message}>
            {message}
          </Text>
        ) : null}
        {actions.map((action, idx) => (
          <Pressable
            key={`${action.label}-${idx}`}
            onPress={action.onPress}
            accessibilityRole="button"
            style={({ pressed }) => [styles.actionButton, pressed && styles.actionButtonPressed]}
          >
            <Text
              variant="button"
              color={action.style === 'destructive' ? Colors.error : Colors.primary}
              style={styles.actionText}
            >
              {action.label}
            </Text>
          </Pressable>
        ))}
        <Pressable
          onPress={onCancel}
          accessibilityRole="button"
          style={({ pressed }) => [styles.cancelButton, pressed && styles.actionButtonPressed]}
        >
          <Text
            variant="button"
            color={Colors.textSecondary}
            style={[styles.actionText, Typography.button]}
          >
            {cancelLabel}
          </Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingTop: Spacing.xs,
    gap: Spacing.xs,
  },
  message: {
    marginBottom: Spacing.sm,
  },
  actionButton: {
    minHeight: 48,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonPressed: {
    opacity: 0.7,
  },
  cancelButton: {
    minHeight: 48,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    // Same filled treatment as the action rows — an unfilled cancel row
    // reads as plain text on device (no visible tap target).
    backgroundColor: Colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.xs,
  },
  actionText: {
    textAlign: 'center',
  },
});
