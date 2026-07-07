/**
 * Telemetry choke-point — the ONLY module allowed to import
 * '@sentry/react-native' (enforced by the no-restricted-imports lint rule).
 * All telemetry flows through here so the Kids-Category decision is a
 * one-var flip (EXPO_PUBLIC_TELEMETRY_ENABLED) instead of a 16-file sweep,
 * and a future SDK swap or first-party trackEvent lands in one place.
 * See docs/sweeps/ANALYTICS_SENTRY_FLIP_RECON.md.
 *
 * Gate semantics (FAIL-CLOSED — compliance-critical): initialization
 * happens ONLY when EXPO_PUBLIC_TELEMETRY_ENABLED === 'true' AND a real
 * (non-placeholder) DSN is present. A missing flag, or any value other
 * than the exact string 'true', keeps telemetry OFF even if a DSN is
 * bundled. This inverts the previous DSN-presence-decides behavior, which
 * failed open whenever a DSN reached a bundle.
 */
import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';
import type { ComponentType } from 'react';

import { scrubSentryEvent } from '../utils/sentryScrub';

let initialized = false;

// EXPO_PUBLIC_* must be read as full static property accesses — Expo
// inlines them at bundle time; destructuring or dynamic keys would break
// the inlining and silently read undefined in release bundles.
function resolveDsn(): string | undefined {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN;
  // Placeholder values (the "https://...@sentry.io/..." stub in .env)
  // would throw on init.
  if (!dsn || dsn.includes('...')) return undefined;
  return dsn;
}

export function telemetryEnabled(): boolean {
  return process.env.EXPO_PUBLIC_TELEMETRY_ENABLED === 'true' && resolveDsn() !== undefined;
}

export function initTelemetry(): void {
  if (initialized || !telemetryEnabled()) return;
  Sentry.init({
    dsn: resolveDsn(),
    // EXPO_PUBLIC_ENV is set per environment (development / preview /
    // production). Absence falls back to 'development' so local dev
    // doesn't fill the production Sentry project.
    environment: process.env.EXPO_PUBLIC_ENV ?? 'development',
    release: Constants.expoConfig?.version,
    // PR-PERF-1: 100% tracing in production burns quota + per-transaction
    // instrumentation overhead on every session. Sample prod at 10%; keep
    // full tracing in dev/preview where volume is low and traces are useful.
    tracesSampleRate: process.env.EXPO_PUBLIC_ENV === 'production' ? 0.1 : 1.0,
    sendDefaultPii: false,
    // PII redaction — keep in sync with backend/config/sentry_scrub.py.
    beforeSend: scrubSentryEvent,
    integrations: [Sentry.reactNavigationIntegration({ enableTimeToInitialDisplay: true })],
  });
  initialized = true;
}

/** Sentry.wrap around the root component when telemetry initialized; identity otherwise. */
export function wrapRoot<P extends Record<string, unknown>>(
  Root: ComponentType<P>
): ComponentType<P> {
  return initialized ? Sentry.wrap(Root) : Root;
}

// Pass-throughs. The SDK's own functions are already safe no-ops before
// init, so call sites keep exactly today's behavior; routing them through
// this module is what keeps the SDK import surface to one file.
export const captureException: typeof Sentry.captureException = Sentry.captureException;
export const captureMessage: typeof Sentry.captureMessage = Sentry.captureMessage;
export const addBreadcrumb: typeof Sentry.addBreadcrumb = Sentry.addBreadcrumb;

// trackEvent seam (deliberately unbuilt): product analytics is blocked on
// the Kids-Category determination — GA-class SDKs are likely prohibited
// under App Store Guideline 1.3 if HouseHeld lists as Kids. When that
// answer lands, add here (gated on the same EXPO_PUBLIC_TELEMETRY_ENABLED
// flag, backed by a first-party endpoint or a swappable adapter):
//   export function trackEvent(name: string, props?: Record<string, string | number | boolean>): void
