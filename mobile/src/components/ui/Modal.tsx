import React from 'react';
import { View, Pressable, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { Colors, Spacing, BorderRadius } from '../../constants';
import { IconButton } from './IconButton';
import { KeyboardDoneBar } from './KeyboardDoneBar';
import { PortalSafeModal } from './PortalSafeModal';
import { Text } from './Text';

interface ModalProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  // Opt-in: show a keyboard-dismiss "Done" bar at the overlay level, driven
  // by the focus of a multiline input inside the modal (which has no iOS
  // Return Done). Left off by default so input-less modals are unaffected.
  keyboardDoneBarVisible?: boolean;
}

export const Modal: React.FC<ModalProps> = ({
  visible,
  onClose,
  title,
  children,
  keyboardDoneBarVisible = false,
}) => {
  return (
    <PortalSafeModal visible={visible} onRequestClose={onClose} animationType="fade">
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.centered}
          pointerEvents="box-none"
        >
          <View style={styles.card}>
            <View style={styles.header}>
              {title ? (
                <Text variant="h3" numberOfLines={2} style={styles.title}>
                  {title}
                </Text>
              ) : (
                <View style={styles.title} />
              )}
              <IconButton icon="close" size={40} color={Colors.textSecondary} onPress={onClose} />
            </View>
            <View style={styles.content}>{children}</View>
          </View>
        </KeyboardAvoidingView>
        {/* Keyboard-dismiss bar at the overlay (full-screen) level so a
            multiline input inside the modal gets a Done affordance, scoped
            to that input's focus via keyboardDoneBarVisible. */}
        <KeyboardDoneBar visible={keyboardDoneBarVisible} />
      </View>
    </PortalSafeModal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: Colors.modalBackdrop,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    width: '100%',
    maxWidth: 400,
    maxHeight: '80%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  title: {
    flex: 1,
    marginRight: Spacing.xs,
  },
  content: {
    flexShrink: 1,
  },
});
