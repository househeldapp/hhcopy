import { create } from 'zustand';

// Coordinates the PIN-re-prompt flow between the axios interceptor (which
// detects 403 admin_token_required), the overlay component (which collects
// the PIN from the user), and concurrent admin requests that all need a
// fresh token.
//
// Mutex semantics: if 5 admin requests fire concurrently and all 403, they
// all `await prompt()` and share the single in-flight Promise. Once the
// overlay resolves (PIN entered or cancelled), every waiter receives the
// same token (or null on cancel) and retries with it.

interface AdminPinPromptState {
  // The overlay subscribes to this and renders when true.
  visible: boolean;

  // In-flight prompt promise. Non-null while the overlay is visible.
  // Interceptor awaits this; overlay's onPinVerified/onCancel resolves it.
  pending: Promise<string | null> | null;

  // Internal resolver used by overlay handlers. Not called from outside.
  _resolver: ((tokenOrNull: string | null) => void) | null;

  // Open the prompt and await the user's response. Returns the fresh admin
  // token on success, or null if the user cancels. Concurrent callers share
  // the same Promise.
  prompt: () => Promise<string | null>;

  // Called by AdminPinPrompt after a successful verify-master-pin round-trip.
  resolveWithToken: (token: string) => void;

  // Called by AdminPinPrompt when the user dismisses without verifying.
  resolveCancelled: () => void;
}

export const useAdminPinPromptStore = create<AdminPinPromptState>((set, get) => ({
  visible: false,
  pending: null,
  _resolver: null,

  prompt: () => {
    const existing = get().pending;
    if (existing) return existing;
    let resolver: (tokenOrNull: string | null) => void = () => {};
    const promise = new Promise<string | null>(resolve => {
      resolver = resolve;
    });
    set({ visible: true, pending: promise, _resolver: resolver });
    return promise;
  },

  resolveWithToken: (token: string) => {
    const r = get()._resolver;
    set({ visible: false, pending: null, _resolver: null });
    r?.(token);
  },

  resolveCancelled: () => {
    const r = get()._resolver;
    set({ visible: false, pending: null, _resolver: null });
    r?.(null);
  },
}));
