/**
 * External-checkout return coordinator (Path A, 3.1.1 link-out —
 * docs/sweeps/PATH_A_RETURN_HANDOFF_RECON.md).
 *
 * Stripe Checkout now opens in the REAL browser (Linking.openURL), so the
 * openAuthSessionAsync promise the old flow settled on no longer exists.
 * Two triggers can announce the user's return, in either order or both:
 *
 *   1. the deep link  — bounce page → househeld://payment-return?… →
 *      app/payment-return.tsx → handleDeepLinkReturn (authoritative: it
 *      carries Stripe's success/cancel status),
 *   2. re-foreground  — AppState 'active' on the originating screen →
 *      handleForegroundReturn (fallback: one entitlement check; catches
 *      both abandonment and paid-but-bounce-failed).
 *
 * This store is the idempotency point (criterion 5): a run token makes the
 * first settle win, a foreground result never clobbers an in-flight or
 * settled deep-link result, and a deep link may upgrade a foreground
 * 'abandoned' verdict (the single quick check can race the webhook).
 *
 * Ownership: the deep-link path is consumed by payment-return.tsx (which
 * navigates with params and then reset()s); the foreground path is consumed
 * by the originating screen (visible, no navigation needed).
 */
import { create } from 'zustand';
import { useSubscriptionStore } from './subscriptionStore';

export type CheckoutFlow = 'setup' | 'resubscribe';
export type CheckoutReturnSource = 'deeplink' | 'foreground';
// 'success_pending' = Stripe said success but the entitlement poll timed out
// (webhook lag) — surfaces as the existing "Payment Received / Refresh" UX.
export type CheckoutOutcome = 'success' | 'success_pending' | 'cancel' | 'abandoned';

export interface ExternalCheckoutState {
  phase: 'idle' | 'awaiting' | 'handling' | 'done';
  flow: CheckoutFlow | null;
  source: CheckoutReturnSource | null;
  outcome: CheckoutOutcome | null;

  begin: (flow: CheckoutFlow) => void;
  handleDeepLinkReturn: (flow: CheckoutFlow, status: 'success' | 'cancel') => Promise<void>;
  handleForegroundReturn: () => Promise<void>;
  reset: () => void;
}

// Run token: bumping it invalidates any in-flight handler's completion so a
// slow foreground check can never overwrite a newer deep-link settle.
let runToken = 0;

export const useExternalCheckoutStore = create<ExternalCheckoutState>((set, get) => ({
  phase: 'idle',
  flow: null,
  source: null,
  outcome: null,

  begin: flow => {
    runToken += 1;
    set({ phase: 'awaiting', flow, source: null, outcome: null });
  },

  handleDeepLinkReturn: async (flow, status) => {
    const { phase, source, outcome } = get();
    // Dedupe: a deep-link handler already ran or is running — the second
    // arrival (double redirect, param refresh) must be a no-op.
    if (source === 'deeplink' && (phase === 'handling' || phase === 'done')) return;
    // A foreground handler may be in flight or may have settled 'abandoned'
    // (its single check can race the webhook) — the deep link carries
    // Stripe's authoritative status, so it takes over. Only an authoritative
    // settle is final.
    if (phase === 'done' && (outcome === 'success' || outcome === 'cancel')) return;

    const token = ++runToken;
    // Cold start (criterion 8d): no begin() ran — flow comes from the URL.
    set({ phase: 'handling', flow, source: 'deeplink', outcome: null });

    if (status === 'cancel') {
      set({ phase: 'done', outcome: 'cancel' });
      return;
    }
    const entitled = await useSubscriptionStore.getState().pollUntilEntitled();
    if (token !== runToken) return; // superseded — never clobber
    set({ phase: 'done', outcome: entitled ? 'success' : 'success_pending' });
  },

  handleForegroundReturn: async () => {
    // Only act while a checkout is actually awaiting a return AND no deep
    // link has claimed it — otherwise stay silent (criterion 5).
    if (get().phase !== 'awaiting') return;

    const token = ++runToken;
    set({ phase: 'handling', source: 'foreground' });

    // One quick entitlement check (recon §5): entitled means the user paid —
    // even if the bounce redirect failed (criterion 4's safety net). A short
    // timeout keeps true abandonment recovery snappy.
    const entitled = await useSubscriptionStore
      .getState()
      .pollUntilEntitled({ timeoutMs: 1, intervalMs: 1 });
    if (token !== runToken) return; // a deep link took over mid-check
    set({ phase: 'done', outcome: entitled ? 'success' : 'abandoned' });
  },

  reset: () => {
    runToken += 1;
    set({ phase: 'idle', flow: null, source: null, outcome: null });
  },
}));
