/**
 * S1b-mobile — surface the backend's failure-based PIN lockout (429) as a
 * typed error so PIN-entry screens can show "try again in {X}" instead of a
 * generic "couldn't verify" (which reads as a bug). The backend sends the
 * wait window in the standard `Retry-After` header on the 429.
 */

export class PinLockoutError extends Error {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super('PIN verification is temporarily locked.');
    this.name = 'PinLockoutError';
    this.retryAfterSeconds = retryAfterSeconds;
    // Restore the prototype chain for `instanceof` across the TS/RN transpile.
    Object.setPrototypeOf(this, PinLockoutError.prototype);
  }
}

/**
 * If `error` is an HTTP 429 (Axios-shaped), return a PinLockoutError carrying
 * the Retry-After seconds (0 when the header is missing/unparseable).
 * Otherwise return null so the caller can fall back to generic handling.
 */
export function parsePinLockout(error: unknown): PinLockoutError | null {
  const response = (error as { response?: { status?: number; headers?: Record<string, unknown> } })
    ?.response;
  if (!response || response.status !== 429) {
    return null;
  }
  const raw = response.headers?.['retry-after'];
  const seconds = Number.parseInt(String(raw ?? ''), 10);
  return new PinLockoutError(Number.isFinite(seconds) && seconds > 0 ? seconds : 0);
}

/** Human-friendly lockout message seeded from the Retry-After window. */
export function formatLockoutMessage(retryAfterSeconds: number): string {
  if (!retryAfterSeconds || retryAfterSeconds <= 0) {
    return 'Too many attempts. Please try again shortly.';
  }
  if (retryAfterSeconds < 60) {
    return `Too many attempts. Try again in ${retryAfterSeconds} seconds.`;
  }
  const minutes = Math.ceil(retryAfterSeconds / 60);
  return `Too many attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}
