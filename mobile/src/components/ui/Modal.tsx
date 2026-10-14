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
  /**
   * Rendered BELOW the body, as a sibling of the ScrollView rather than a child
   * of it — so it stays on screen at any content height and at any keyboard
   * inset.
   *
   * `scrollable` fixed the older, louder bug (the last child clipped off the
   * card with no indication more content existed). It left a quieter one: a
   * Cancel button passed as the last child is now inside the scroll body, so at
   * a tall content height — or when the keyboard shrinks this 80%-capped card
   * under KeyboardAvoidingView — the only way out of the modal is to scroll to
   * find it. On a parental gate that is the wrong failure mode: the user least
   * able to satisfy the challenge is the one who most needs Cancel.
   *
   * Put dismissal and confirmation affordances here, not in `children`.
   */
  footer?: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  visible,
  onClose,
  title,
  children,
  scrollable = true,
  footer,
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
              <IconButton
                icon="close"
                size={40}
                color={Colors.textSecondary}
                onPress={onClose}
                accessibilityLabel="Close"
              />
            </View>
            {scrollable ? (
              <ScrollView
                style={styles.scrollBody}
                contentContainerStyle={styles.scrollContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator
              >
                {children}
              </ScrollView>
            ) : (
              <View style={styles.content}>{children}</View>
            )}
            {/* Sibling of the body, never a child of it. The card is a flex
                column under a maxHeight cap, so the body absorbs the squeeze
                and this stays put — no height math, and nothing to re-tune if
                the cap or the body ever changes. */}
            {footer ? <View style={styles.footer}>{footer}</View> : null}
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
  scrollBody: {
    // ★ Read the note on `content` above before touching this — the two look
    // contradictory and are not. `flexShrink: 1` on a plain View compresses the
    // CONTENT out of view, which is the clipping bug that note describes. On a
    // ScrollView it compresses the VIEWPORT and the content scrolls, which is
    // the whole point of the element. That is what lets the body yield to the
    // footer under the card's height cap instead of pushing it off the bottom.
    //
    // No effect when the body is short enough to fit: nothing needs to shrink.
    flexShrink: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  footer: {
    // flexShrink: 0 is the default; stated because it is the invariant that
    // makes the footer a footer. The body yields, this does not.
    flexShrink: 0,
    marginTop: Spacing.sm,
  },
});
