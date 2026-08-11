import React from 'react';
import {
  View,
  Pressable,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Colors, Spacing, BorderRadius } from '../../constants';
import { IconButton } from './IconButton';
import { PortalSafeModal } from './PortalSafeModal';
import { Text } from './Text';

interface ModalProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  /**
   * Scroll the body when it exceeds the card's 80%-height cap. Defaults to
   * true, because that is the safe behaviour: the failure mode without it is
   * silent — the last child (usually the Cancel button) is clipped off the
   * bottom with nothing to indicate more content exists.
   *
   * Pass false only when the child is ALREADY a scrolling container. Nesting
   * a FlatList/ScrollView inside this one makes both scroll views fight for
   * the same gesture and breaks virtualization.
   */
  scrollable?: boolean;
}

export const Modal: React.FC<ModalProps> = ({
  visible,
  onClose,
  title,
  children,
  scrollable = true,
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
            {scrollable ? (
              <ScrollView
                contentContainerStyle={styles.scrollContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator
              >
                {children}
              </ScrollView>
            ) : (
              <View style={styles.content}>{children}</View>
            )}
          </View>
        </KeyboardAvoidingView>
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
    // NOTE: no `flexShrink: 1` here. It used to be on the body wrapper and was
    // the actual cause of the clipping: inside the maxHeight-80% card, a
    // shrinkable body compresses to fit rather than overflowing, so the last
    // child is squeezed out of view instead of becoming scrollable. The
    // scrollable branch above solves the same problem correctly.
    flexGrow: 0,
  },
  scrollContent: {
    flexGrow: 1,
  },
});
