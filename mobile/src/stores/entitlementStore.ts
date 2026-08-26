/**
 * Entitlement store — singleton flag driven by the 402 axios interceptor.
 *
 * When the backend returns 402 + `code: subscription_lapsed`, the api.ts
 * interceptor calls `setLapsed()` which sets `isEntitled` to false and
 * surfaces the lapsed banner globally. `markEntitled()` is the way back —
 * called by subscriptionStore.load() and by the launch-time seed in
 * authStore (see `seedEntitlement` there).
 *
 * This is intentionally a separate store from `subscriptionStore` —
 * `subscriptionStore` mirrors Stripe state and gets reloaded on screen
 * focus; `entitlementStore` is the pure UX signal that we should be
 * rendering the banner right now. They converge but don't overlap. The
 * store holds state only: every fetch that feeds it lives elsewhere.
 */

import { create } from 'zustand';

interface EntitlementState {
  // null = unknown (initial, and after logout) — renders nothing. Set true
  // by markEntitled(), false by setLapsed().
  isEntitled: boolean | null;
  // Last reason the entitlement check fired; surfaced in the banner copy.
  lapsedDetail: string | null;
  setLapsed: (detail?: string) => void;
  markEntitled: () => void;
  /**
   * Back to "unknown". Called from authStore.logout.
   *
   * ★ This store is a module singleton and nothing else clears it, so before
   * this existed a 402 from one household outlived the account switch: the
   * next household inherited `isEntitled: false` and saw the lapsed banner
   * while every admin action kept working (the SERVER, correctly, still said
   * entitled). That is the demo-household report — the banner was wrong, not
   * the enforcement. Resetting to null rather than true is deliberate: after a
   * logout we genuinely do not know, and null renders nothing.
   */
  reset: () => void;
}

export const useEntitlementStore = create<EntitlementState>(set => ({
  isEntitled: null,
  lapsedDetail: null,
  setLapsed: (detail?: string) =>
    set({
      isEntitled: false,
      lapsedDetail: detail ?? null,
    }),
  markEntitled: () =>
    set({
      isEntitled: true,
      lapsedDetail: null,
    }),
  reset: () =>
    set({
      isEntitled: null,
      lapsedDetail: null,
    }),
}));
