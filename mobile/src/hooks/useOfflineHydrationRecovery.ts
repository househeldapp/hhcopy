import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { useAuthStore } from '../stores/authStore';

/**
 * In-place recovery from the offline hydration hold (`authStore.hydrationOffline`).
 *
 * Without this the user is parked on the held frame until they relaunch, which
 * is only half a fix — the point is that walking out of a tunnel signs you back
 * in where you stand.
 *
 * Two signals, both JS-only:
 *   1. a bounded backoff — 3s, 6s, 12s, then stop. Enough to cover a blip
 *      without turning a genuine outage into an unbounded request loop.
 *   2. AppState 'active' — re-foregrounding is the one connectivity-adjacent
 *      event available without a native dependency. NetInfo would be the
 *      "correct" signal and is deliberately NOT used: it's a native module, so
 *      it cannot ship OTA.
 *
 * Once the backoff is spent, `exhausted` lets the screen offer a manual retry.
 *
 * LANDMINE — every attempt goes through `checkStoredAuth()` and nothing else.
 * A "force" path that bypassed the single-flight refresh would fire a second
 * rotation with the same refresh token, and rotate-then-blacklist makes that a
 * real logout. This is also why the launch LOADER has no Retry button: there, a
 * refresh is genuinely in flight and a retry could only await the same promise.
 * Here hydration has already SETTLED (refreshPromise is null), so re-entering
 * checkStoredAuth is a genuine new attempt — a different situation, not a
 * relaxation of that rule.
 */
const RETRY_DELAYS_MS = [3_000, 6_000, 12_000];

export interface OfflineHydrationRecovery {
  /** A recovery attempt is in flight — the manual affordance shows a spinner. */
  retrying: boolean;
  /** The bounded backoff is spent; only AppState or a manual retry remain. */
  exhausted: boolean;
  /** Manual retry. Same call as every automatic attempt — never a force path. */
  retryNow: () => void;
}

export function useOfflineHydrationRecovery(): OfflineHydrationRecovery {
  const hydrationOffline = useAuthStore(s => s.hydrationOffline);
  const loading = useAuthStore(s => s.loading);
  const [exhausted, setExhausted] = useState(false);
  // Guards against stacking attempts (a backoff tick landing on top of a
  // re-foreground, or an impatient double tap). Read from a ref rather than
  // `loading` so it's accurate within the same tick.
  const inFlight = useRef(false);

  const attempt = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      // Plain call, NOT { coalesce: true }: coalescing is for the two mount-time
      // hydrations that land in the same commit. A recovery attempt must be a
      // fresh look at the network, never a join onto an older one.
      await useAuthStore.getState().checkStoredAuth();
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    if (!hydrationOffline) {
      setExhausted(false);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Chained rather than one timer per delay: each attempt has to resolve
    // before the next is scheduled, so a slow attempt can't be lapped by its
    // own successor.
    const schedule = (index: number) => {
      if (cancelled) return;
      if (index >= RETRY_DELAYS_MS.length) {
        setExhausted(true);
        return;
      }
      timer = setTimeout(async () => {
        if (cancelled) return;
        await attempt();
        // Still held → the attempt failed; step the backoff. Recovered → the
        // flag is false and the effect's cleanup has already cancelled us.
        if (!cancelled && useAuthStore.getState().hydrationOffline) schedule(index + 1);
      }, RETRY_DELAYS_MS[index]);
    };
    schedule(0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [hydrationOffline, attempt]);

  useEffect(() => {
    if (!hydrationOffline) return;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void attempt();
    });
    return () => sub.remove();
  }, [hydrationOffline, attempt]);

  const retryNow = useCallback(() => {
    void attempt();
  }, [attempt]);

  return { retrying: loading, exhausted, retryNow };
}
