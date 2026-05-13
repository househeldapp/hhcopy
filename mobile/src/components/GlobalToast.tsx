import React from 'react';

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
  const hide = useToastStore(s => s.hide);

  return <Toast message={message} type={type} visible={visible} onHide={hide} />;
}
