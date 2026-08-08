import { create } from 'zustand';

// Global toast store. Powers the cross-platform replacement for
// Platform-branched apiErrorAlert: a single GlobalToast component
// renders at the root and reads from this store.
//
// Single-replace semantics: a new show() supersedes whatever's
// currently visible. Auto-hide is delegated to the Toast component's
// timer; the store just toggles `visible` and carries the optional
// per-message duration. No queue — simpler, and stacking error messages
// is usually noise.

type ToastType = 'success' | 'error' | 'info';

interface ToastState {
  message: string;
  type: ToastType;
  visible: boolean;
  /** Per-message auto-dismiss override; undefined = Toast's 3s default. */
  durationMs?: number;
  show: (message: string, type?: ToastType, durationMs?: number) => void;
  hide: () => void;
}

export const useToastStore = create<ToastState>(set => ({
  message: '',
  type: 'info',
  visible: false,
  durationMs: undefined,
  // durationMs is set unconditionally (not omitted when absent) so a long
  // notice can't leak its window onto the next, ordinary toast.
  show: (message, type = 'info', durationMs) => set({ message, type, durationMs, visible: true }),
  hide: () => set({ visible: false }),
}));
