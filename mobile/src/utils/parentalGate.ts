/**
 * Parental-gate session proof — Apple Guideline 1.3 (Kids Category).
 *
 * A "designated parental gate" is only meaningful if the surface behind it
 * cannot be reached another way. `profile-select` gates the VPC entry point,
 * but a future caller could push `/(auth)/vpc-verification` directly and
 * reopen the hole. `vpc-verification` therefore refuses to prepare a
 * PaymentSheet unless a gate was actually passed in this session — the gate
 * mints the proof, the payment surface checks it.
 *
 * Deliberately a module singleton rather than a Zustand store: this must NOT
 * survive an app restart and must never be persisted to storage. A store that
 * later gained persistence would silently turn a one-time PIN entry into a
 * permanent bypass. Module state dies with the JS context, which is exactly
 * the lifetime "this session" means here.
 *
 * TTL mirrors the 30-minute admin-context-token window used by
 * `(admin)/_layout.tsx`, so a parent verifying several children in one sitting
 * (the VPC chain replaces through one screen per child) isn't re-prompted
 * mid-flow.
 */

const PROOF_TTL_MS = 30 * 60 * 1000;

let passedAt: number | null = null;

/** Called by a gate ONLY after a master PIN was actually verified. */
export function markParentalGatePassed(): void {
  passedAt = Date.now();
}

/** True when a gate was passed within the TTL. Expiry is self-clearing. */
export function hasParentalGateProof(): boolean {
  if (passedAt === null) return false;
  if (Date.now() - passedAt > PROOF_TTL_MS) {
    passedAt = null;
    return false;
  }
  return true;
}

/**
 * Drop the proof. Called on sign-out and whenever a profile session begins —
 * once someone is inside a profile (a kid, potentially), the parent's proof
 * must not still be standing.
 */
export function clearParentalGateProof(): void {
  passedAt = null;
}
