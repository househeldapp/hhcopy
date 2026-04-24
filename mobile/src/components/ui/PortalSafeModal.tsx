import React from 'react';
import { Modal as RNModal, Platform, StyleSheet, View } from 'react-native';

interface PortalSafeModalProps {
  visible: boolean;
  onRequestClose: () => void;
  animationType?: 'none' | 'slide' | 'fade';
  children: React.ReactNode;
}

/**
 * Renders RN.Modal on native but an inline absolute overlay on web.
 *
 * On React Native Web, RN.Modal portals into document.body, which escapes
 * the desktop iPhone frame (#root is the positioned container per
 * app/+html.tsx). This wrapper keeps web modals visually clipped inside
 * #root by rendering a `position: absolute; inset: 0` sibling overlay.
 *
 * On native, behavior is identical to RN.Modal with `transparent` set.
 */
export const PortalSafeModal: React.FC<PortalSafeModalProps> = ({
  visible,
  onRequestClose,
  animationType = 'slide',
  children,
}) => {
  if (Platform.OS === 'web') {
    if (!visible) return null;
    return <View style={styles.webRoot}>{children}</View>;
  }
  return (
    <RNModal
      visible={visible}
      transparent
      animationType={animationType}
      onRequestClose={onRequestClose}
    >
      {children}
    </RNModal>
  );
};

const styles = StyleSheet.create({
  webRoot: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
  },
});
