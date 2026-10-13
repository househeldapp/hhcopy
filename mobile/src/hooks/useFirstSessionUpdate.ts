import { useEffect, useState } from 'react';

import {
  applyPendingUpdateBeforeOnboarding,
  canApplyUpdatesNow,
  type FirstSessionUpdateOutcome,
} from '../services/firstSessionUpdate';

// Once per JS runtime. `/` can remount (logout lands back on it), and a second
// check there would hold a returning visitor on the launch frame for nothing.
// A reload replaces the runtime, so the reloaded bundle gets its own single
// check — which reports "no update" and lets it through.
let inFlight: Promise<FirstSessionUpdateOutcome> | null = null;
let settled = false;

/**
 * Option C gate for `/` — see src/services/firstSessionUpdate.ts.
 *
 * Pass `eligible` only once hydration has finished and found NO account. Until
 * then this is inert and returns `false` (not pending), so it can never hold a
 * signed-in user's launch.
 *
 * @returns `true` while the check/download is in flight (or a reload is under
 *          way) — render the launch frame; `false` once onboarding may mount.
 */
export function useFirstSessionUpdate(eligible: boolean): boolean {
  const [pending, setPending] = useState(() => eligible && !settled && canApplyUpdatesNow());

  useEffect(() => {
    if (!eligible || settled || !canApplyUpdatesNow()) {
      setPending(false);
      return;
    }
    let active = true;
    setPending(true);
    inFlight ??= applyPendingUpdateBeforeOnboarding();
    void inFlight.then(outcome => {
      // 'reloading' keeps the launch frame up until the runtime is replaced —
      // flashing the welcome screen for a few frames first would look broken.
      if (outcome === 'reloading') return;
      settled = true;
      if (active) setPending(false);
    });
    return () => {
      active = false;
    };
  }, [eligible]);

  return pending;
}

/** Test seam: forget the per-runtime memo. */
export function resetFirstSessionUpdateForTests(): void {
  inFlight = null;
  settled = false;
}
