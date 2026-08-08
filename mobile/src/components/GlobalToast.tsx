import React from 'react';
import { Platform } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';

import { Toast } from './ui';
import { useToastStore } from '../stores/toastStore';

// Single root-mounted bridge between useToastStore and the existing
// Toast component. Subscribes to the store and forwards visible/message/
// type props. Mount once at the app root (inside ErrorBoundary, above
// <Stack>) — every apiErrorAlert / showAlert call surfaces here without
// per-screen wiring.
export function GlobalToast() {
  const message = useToastStore(s => s.message);
  const type = useToastStore(s => s.type);
  const visible = useToastStore(s => s.visible);
  const durationMs = useToastStore(s => s.durationMs);
  const hide = useToastStore(s => s.hide);

  const toast = (
    <Toast message={message} type={type} visible={visible} durationMs={durationMs} onHide={hide} />
  );

  // iOS presents Modals in a layer above the root view hierarchy, so a
  // root-hosted toast is occluded by any open modal — and error handlers
  // deliberately keep their modal open for retry, which made error feedback
  // fired from a modal invisible (recon B4). FullWindowOverlay attaches a
  // native window ABOVE modal presentations, so every alert surfaces over
  // any current or future modal with no per-surface wiring. Mounted only
  // while a toast is showing (store `visible` stays true through the
  // fade-out, so the overlay outlives the animation); no idle native
  // window sits over the app otherwise. Android/web keep the root host —
  // toast-behind-dialog remains a known Android limitation.
  if (Platform.OS === 'ios' && visible) {
    return <FullWindowOverlay>{toast}</FullWindowOverlay>;
  }

  return toast;
}
