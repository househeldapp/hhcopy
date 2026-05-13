import { create } from 'zustand';

// Global toast store. Powers the cross-platform replacement for
// Platform-branched apiErrorAlert: a single GlobalToast component
// renders at the root and reads from this store.
//
// Single-replace semantics: a new show() supersedes whatever's
// currently visible. Auto-hide is delegated to the Toast component's
// internal AUTO_DISMISS_MS timer (3 seconds); the store just toggles
// `visible`. No queue — simpler, and stacking error messages is
// usually noise.

type ToastType = 'success' | 'error' | 'info';

interface ToastState {
  message: string;
  type: ToastType;
  visible: boolean;
  show: (message: string, type?: ToastType) => void;
  hide: () => void;
}

export const useToastStore = create<ToastState>(set => ({
  message: '',
  type: 'info',
  visible: false,
  show: (message, type = 'info') => set({ message, type, visible: true }),
  hide: () => set({ visible: false }),
}));
