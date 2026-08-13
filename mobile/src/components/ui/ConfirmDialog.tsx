import React from 'react';
import { View, Pressable, StyleSheet, Text as RNText } from 'react-native';

import { Colors, Spacing, BorderRadius, Typography } from '../../constants';
import { Button } from './Button';
import { Modal } from './Modal';
import { Text } from './Text';

interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

/**
 * In-frame confirm dialog. Replaces `Alert.alert(title, message,
 * [{cancel}, {destructive}])` for destructive flows where RN-web's
 * `Alert.alert` falls back to `window.confirm()` and renders outside
 * the desktop iPhone-frame container.
 *
 * Wraps the shared `Modal` primitive (which portals into #root via
 * `PortalSafeModal`), so the dialog appears centered inside the app
 * frame on web and follows native modal behavior on iOS/Android.
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}) => {
  const handleConfirm = async () => {
    await onConfirm();
  };

  return (
    <Modal
      visible={visible}
      onClose={onCancel}
      title={title}
      // ★ The WHOLE button row moves to the footer, not just Cancel — they are
      // a pair, and splitting them would put the destructive action inside the
      // scroll body while its Cancel sat outside it. This is the shape that
      // actually clipped in #628: a long `message` grows the body past the
      // card's cap, which is exactly when the row scrolls out of reach.
      footer={
        <View style={styles.buttonRow}>
          <View style={styles.buttonHalf}>
            <Button title={cancelLabel} variant="ghost" fullWidth onPress={onCancel} />
          </View>
          <View style={styles.buttonHalf}>
            {destructive ? (
              <Pressable
                onPress={handleConfirm}
                style={({ pressed }) => [
                  styles.destructiveButton,
                  pressed && styles.destructivePressed,
                ]}
                accessibilityRole="button"
              >
                <RNText style={styles.destructiveText}>{confirmLabel}</RNText>
              </Pressable>
            ) : (
              <Button title={confirmLabel} variant="primary" fullWidth onPress={handleConfirm} />
            )}
          </View>
        </View>
      }
    >
      <View style={styles.body}>
        <Text variant="body" color={Colors.textSecondary} style={styles.message}>
          {message}
        </Text>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  body: {
    paddingTop: Spacing.xs,
    gap: Spacing.md,
  },
  message: {
    lineHeight: 22,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  buttonHalf: {
    flex: 1,
  },
  destructiveButton: {
    minHeight: 48,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.error,
  },
  destructivePressed: {
    opacity: 0.7,
  },
  destructiveText: {
    ...Typography.button,
    color: Colors.white,
  },
});
