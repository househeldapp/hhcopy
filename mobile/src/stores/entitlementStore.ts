/**
 * Entitlement store — singleton flag driven by the 402 axios interceptor.
 *
 * When the backend returns 402 + `code: subscription_lapsed`, the api.ts
 * interceptor calls `setLapsed()` which sets `isEntitled` to false and
 * surfaces the lapsed banner globally. Subscription confirmation (the
 * "Activating…" → "Payment Confirmed!" handoff in subscribe.tsx) calls
 * `clearLapsed()` once the local mirror catches up.
 *
 * This is intentionally a separate store from `subscriptionStore` —
 * `subscriptionStore` mirrors Stripe state and gets reloaded on screen
 * focus; `entitlementStore` is the pure UX signal that we should be
 * rendering the banner right now. They converge but don't overlap.
 */

import { create } from 'zustand';

interface EntitlementState {
  // null = unknown (initial / before first API call). When the backend
  // responds successfully on any request the store gets nudged via
  // setEntitledFromSubscription() — see entitlementStore.markEntitled.
  isEntitled: boolean | null;
  // Last reason the entitlement check fired; surfaced in the banner copy.
  lapsedDetail: string | null;
  setLapsed: (detail?: string) => void;
  markEntitled: () => void;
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
}));
