/**
 * Telemetry choke-point — now a NO-OP SHIM.
 *
 * ★ There is no mobile telemetry SDK in the binary. `@sentry/react-native`
 * was removed for the Apple 3.1.1 / 1.3 resubmission, and it must not come
 * back without a deliberate decision (the `no-restricted-imports` rule in
 * .eslintrc.js still guards the import path).
 *
 * ★ WHY, so nobody "restores" it as a cleanup: a linked SDK's
 * PrivacyInfo.xcprivacy is aggregated by Apple into the app's privacy report.
 * Sentry's declares CrashData + PerformanceData + OtherDiagnosticData. Our own
 * ios/HouseHeld/PrivacyInfo.xcprivacy declares an EMPTY
 * NSPrivacyCollectedDataTypes array, and our App Review notes state that no
 * analytics SDK is present. For a Kids-Category app those three statements
 * have to agree, and the only version that agrees is the one where the SDK is
 * absent. "Disabled at runtime" is a claim about code; Apple's check is on the
 * binary. The two can never meet — which is why the 1.3 questions kept
 * recurring across three submissions.
 *
 * Accepted cost, recorded deliberately: we have NO mobile crash visibility.
 * Backend Sentry (backend/config/sentry_scrub.py and its DSN) is unaffected —
 * server-side error tracking continues, and that is what
 * src/constants/coppaNotice.ts already discloses ("Sentry — server-side error
 * tracking (operational)"), so the COPPA notice stays accurate without edit.
 *
 * The API surface below is preserved exactly so the ~16 call sites need no
 * change and a future first-party (or re-approved) provider drops in here.
 * `EXPO_PUBLIC_TELEMETRY_ENABLED` is retained and still read: it is the seam a
 * replacement would gate on, and telemetryEnabled() reporting false is what
 * the tests assert.
 */
import type { ComponentType } from 'react';

/**
 * Always false while no SDK is linked.
 *
 * ★ Kept as a real function rather than `() => false` so the fail-closed
 * contract survives a future re-wiring: any replacement must require the flag
 * to be exactly 'true' AND carry a real (non-placeholder) DSN. Reading the env
 * var here also keeps the "no dead env var" audit honest.
 */
export function telemetryEnabled(): boolean {
  const flagged = process.env.EXPO_PUBLIC_TELEMETRY_ENABLED === 'true';
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN;
  const hasRealDsn = Boolean(dsn) && !(dsn ?? '').includes('...');
  // No SDK is linked, so even a fully-configured environment stays off. The
  // `&& false` is deliberate and load-bearing: it makes the absence of a
  // provider the reason, not a missing variable someone might "helpfully" set.
  return flagged && hasRealDsn && false;
}

/** No-op. Retained as the init seam; there is no SDK to initialise. */
export function initTelemetry(): void {
  // Intentionally empty.
}

/** Identity. There is no SDK wrapper to apply. */
export function wrapRoot<P extends Record<string, unknown>>(
  Root: ComponentType<P>
): ComponentType<P> {
  return Root;
}

// Pass-through no-ops. Signatures are intentionally permissive so the existing
// call sites (which pass Error objects, strings, and breadcrumb objects) keep
// type-checking unchanged.
export function captureException(_exception: unknown, _hint?: unknown): void {
  // Intentionally empty — no telemetry provider.
}

export function captureMessage(_message: string, _level?: unknown): void {
  // Intentionally empty — no telemetry provider.
}

export function addBreadcrumb(_breadcrumb: unknown): void {
  // Intentionally empty — no telemetry provider.
}

// trackEvent seam (deliberately unbuilt): product analytics remains blocked by
// App Store Guideline 1.3 for a Kids-Category listing. Any future provider
// must be first-party or explicitly review-approved, and must be added HERE so
// the SDK surface stays at one module.
