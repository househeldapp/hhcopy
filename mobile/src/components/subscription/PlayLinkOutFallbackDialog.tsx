/**
 * Shown when an Android link-out is refused — Play's external content links
 * programme is unavailable, or we could not mint and persist a reporting token.
 *
 * ★ Precedent: `ui/ConfirmDialog`. Same shared `Modal` primitive, same
 * footer-not-body button placement. That placement is not style — it is the
 * #628 lesson: a long `message` grows the modal body past the card's cap, and a
 * button rendered inside the scroll body goes out of reach exactly when the
 * text is longest. This message contains a URL a parent has to read and type,
 * so it is long by design and lands squarely in that case.
 *
 * ★ Deviates from `ConfirmDialog` in exactly one way — ONE action, not two.
 * ConfirmDialog always renders a Cancel beside its Confirm, which is correct
 * for a decision and wrong here: there is nothing to decline. A second button
 * that does the same thing as the first is a worse dialog, not a more
 * consistent one.
 *
 * ★ Why a dialog rather than the global toast: the toast auto-dismisses after
 * ~3 seconds and this asks the parent to read a hostname, leave the app, and
 * type it. Three seconds is not enough, and a money instruction that vanishes
 * is a dead end — which is the one thing the fail-closed design must not
 * produce.
 *
 * ★ Nothing here is tappable except dismissal. No link, no button to the site,
 * no copy-to-clipboard. When the billing programme is unavailable we are not
 * permitted to link out at all; a text reference is the escape hatch and every
 * one of those affordances would re-create the prohibited link.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Colors, Spacing } from '../../constants';
import {
  PLAY_LINK_OUT_FALLBACK_BODY,
  PLAY_LINK_OUT_FALLBACK_TITLE,
} from '../../constants/playLinkOutCopy';
import { Button, Modal, Text } from '../ui';

interface PlayLinkOutFallbackDialogProps {
  visible: boolean;
  onDismiss: () => void;
}

export const PlayLinkOutFallbackDialog: React.FC<PlayLinkOutFallbackDialogProps> = ({
  visible,
  onDismiss,
}) => (
  <Modal
    visible={visible}
    onClose={onDismiss}
    title={PLAY_LINK_OUT_FALLBACK_TITLE}
    footer={<Button title="Got it" variant="primary" fullWidth onPress={onDismiss} />}
  >
    <View style={styles.body}>
      <Text variant="body" color={Colors.textSecondary} style={styles.message}>
        {PLAY_LINK_OUT_FALLBACK_BODY}
      </Text>
    </View>
  </Modal>
);

const styles = StyleSheet.create({
  body: {
    paddingBottom: Spacing.sm,
  },
  message: {
    lineHeight: 22,
  },
});
