import React from 'react';
import { Modal as RNModal, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KeyboardDoneBar } from './KeyboardDoneBar';

interface PortalSafeModalProps {
  visible: boolean;
  onRequestClose: () => void;
  animationType?: 'none' | 'slide' | 'fade';
  children: React.ReactNode;
}

/**
 * Renders RN.Modal on native but a portaled absolute overlay on web.
 *
 * On React Native Web, RN.Modal portals into document.body, which escapes
 * the desktop iPhone frame (#root is the positioned container per
 * app/+html.tsx). This wrapper keeps web modals visually clipped inside
 * #root by portaling a `position: absolute; inset: 0` overlay directly to
 * #root via react-dom.createPortal — without portaling, the overlay would
 * be positioned relative to its immediate React parent (RN-web Views are
 * position: relative by default), which clips the dimmer to whatever
 * component happens to host the modal (e.g. DayDetailPanel).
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
    const overlay = <View style={styles.webRoot}>{children}</View>;
    if (typeof document === 'undefined') return overlay;
    const target = document.getElementById('root') ?? document.body;
    if (!target) return overlay;
    // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
    const { createPortal } = require('react-dom') as {
      createPortal: (children: React.ReactNode, container: Element) => React.ReactPortal;
    };
    return createPortal(overlay, target);
  }
  // Phase 3 hotfix 10 Item 2: RNModal creates a separate native window
  // on iOS, and React Context (including SafeAreaInsetsContext) does NOT
  // propagate across that boundary. Wrap the modal's children in a
  // nested SafeAreaProvider so any SafeAreaView / useSafeAreaInsets()
  // inside the modal measures correctly on first render. Fixes the
  // "first-tap header behind status bar" race on SetupChoreEditor +
  // SetupRewardEditor.
  return (
    <RNModal
      visible={visible}
      transparent
      animationType={animationType}
      onRequestClose={onRequestClose}
    >
      <SafeAreaProvider>
        {children}
        {/* Modal inputs need their own bar — a root-level one can't layer
            over this native modal window. Renders only while a text field
            inside the modal is focused. */}
        <KeyboardDoneBar />
      </SafeAreaProvider>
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
