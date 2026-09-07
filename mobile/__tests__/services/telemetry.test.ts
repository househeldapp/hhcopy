/**
 * src/services/telemetry.ts — the NO-SDK contract.
 *
 * ★ This file used to pin a fail-closed gate around @sentry/react-native
 * (docs/sweeps/ANALYTICS_SENTRY_FLIP_RECON.md). That gate is gone because the
 * SDK is gone: it was removed from the binary for the Apple 3.1.1 / 1.3
 * resubmission, since a linked SDK's PrivacyInfo.xcprivacy is aggregated into
 * the app's privacy report and Sentry's declares CrashData + PerformanceData +
 * OtherDiagnosticData — contradicting both our own empty manifest and our
 * App Review answer that no analytics SDK is present.
 *
 * What these tests now pin is stronger than the old gate: telemetry is off
 * even when the environment is fully and correctly configured to turn it on,
 * because there is no provider to turn on. A future re-wiring has to delete
 * these assertions deliberately rather than pass them by accident.
 */
import type { ComponentType } from 'react';

const REAL_DSN = 'https://abc123@o123456.ingest.sentry.io/7891011';
const PLACEHOLDER_DSN = 'https://...@sentry.io/...';

const GATE_ENV_KEYS = [
  'EXPO_PUBLIC_TELEMETRY_ENABLED',
  'EXPO_PUBLIC_SENTRY_DSN',
  'SENTRY_DSN',
  'EXPO_PUBLIC_ENV',
] as const;

type TelemetryModule = typeof import('../../src/services/telemetry');

const savedEnv: Partial<Record<(typeof GATE_ENV_KEYS)[number], string | undefined>> = {};

beforeEach(() => {
  for (const key of GATE_ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of GATE_ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = savedEnv[key];
    }
  }
});

// Fresh module per case — the env is read at call time under jest (Expo
// inlines EXPO_PUBLIC_* only in real bundles).
function loadTelemetry(env: Record<string, string>): TelemetryModule {
  jest.resetModules();
  Object.assign(process.env, env);
  return jest.requireActual('../../src/services/telemetry') as TelemetryModule;
}

describe('telemetry — no SDK is linked', () => {
  it('★ reports disabled even when the gate is "true" AND a real DSN is present', () => {
    // The decisive case. Under the old fail-closed gate this configuration
    // was the ONE that switched telemetry ON. It must now stay off, because
    // the reason is the absent provider — not a missing variable someone
    // could set in an EAS environment and silently re-enable collection.
    const telemetry = loadTelemetry({
      EXPO_PUBLIC_TELEMETRY_ENABLED: 'true',
      EXPO_PUBLIC_SENTRY_DSN: REAL_DSN,
      EXPO_PUBLIC_ENV: 'production',
    });

    expect(telemetry.telemetryEnabled()).toBe(false);
  });

  it.each([
    ['gate unset, real DSN', { EXPO_PUBLIC_SENTRY_DSN: REAL_DSN }],
    ['gate "true", no DSN', { EXPO_PUBLIC_TELEMETRY_ENABLED: 'true' }],
    [
      'gate "true", placeholder DSN',
      { EXPO_PUBLIC_TELEMETRY_ENABLED: 'true', EXPO_PUBLIC_SENTRY_DSN: PLACEHOLDER_DSN },
    ],
    ['nothing configured', {}],
    ['legacy SENTRY_DSN var', { EXPO_PUBLIC_TELEMETRY_ENABLED: 'true', SENTRY_DSN: REAL_DSN }],
  ])('reports disabled — %s', (_label, env) => {
    expect(loadTelemetry(env as Record<string, string>).telemetryEnabled()).toBe(false);
  });

  it('initTelemetry() is a no-op and never throws, however configured', () => {
    const telemetry = loadTelemetry({
      EXPO_PUBLIC_TELEMETRY_ENABLED: 'true',
      EXPO_PUBLIC_SENTRY_DSN: REAL_DSN,
    });

    expect(() => telemetry.initTelemetry()).not.toThrow();
    // Idempotent, as the old contract promised.
    expect(() => telemetry.initTelemetry()).not.toThrow();
    expect(telemetry.telemetryEnabled()).toBe(false);
  });

  it('wrapRoot() returns the component identically — no wrapper is applied', () => {
    const telemetry = loadTelemetry({
      EXPO_PUBLIC_TELEMETRY_ENABLED: 'true',
      EXPO_PUBLIC_SENTRY_DSN: REAL_DSN,
    });

    const Root = (() => null) as ComponentType<Record<string, unknown>>;
    telemetry.initTelemetry();
    expect(telemetry.wrapRoot(Root)).toBe(Root);
  });

  it('capture pass-throughs stay callable no-ops (16 call sites must not crash)', () => {
    const telemetry = loadTelemetry({});

    expect(() => telemetry.captureException(new Error('boom'))).not.toThrow();
    expect(() => telemetry.captureMessage('hello')).not.toThrow();
    expect(() => telemetry.addBreadcrumb({ category: 'auth', message: 'x' })).not.toThrow();
    // They return nothing — no event id to leak, nothing to await.
    expect(telemetry.captureException(new Error('boom'))).toBeUndefined();
  });
});

/**
 * ★ The compliance wall.
 *
 * This is the assertion that actually protects the App Review answer. The
 * claim in the review notes is "no analytics SDK is linked in this build" —
 * so a re-added dependency has to fail CI, not get caught by a reviewer on a
 * fourth submission. Reading package.json is deliberate: it is the fact that
 * drives autolinking, and therefore the fact that decides whether a pod (and
 * its PrivacyInfo.xcprivacy) reaches the binary at all.
 *
 * If a future decision legitimately re-adds telemetry, delete this block in
 * the same commit and say so in the PR — do not weaken it.
 */
describe('★ privacy-manifest wall — no data-collecting SDK may be a dependency', () => {
  const pkg = jest.requireActual('../../package.json') as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };

  const declared = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };

  // Each of these ships a PrivacyInfo.xcprivacy declaring at least one
  // NSPrivacyCollectedDataType, which Apple aggregates into the app's privacy
  // report. StripeFinancialConnections (pulled in by the Stripe RN SDK)
  // declares NSPrivacyCollectedDataTypePaymentInfo — the single worst line for
  // a Kids-Category app.
  const BANNED = [
    '@sentry/react-native',
    '@stripe/stripe-react-native',
    'react-native-firebase',
    '@react-native-firebase/app',
    '@react-native-firebase/analytics',
    'react-native-google-analytics-bridge',
    'appsflyer-react-native-plugin',
    'react-native-appsflyer',
    'react-native-branch',
    'amplitude-react-native',
    '@amplitude/analytics-react-native',
    'posthog-react-native',
    'mixpanel-react-native',
  ];

  it.each(BANNED)('%s is not a dependency', name => {
    expect(declared[name]).toBeUndefined();
  });

  it('nothing in dependencies matches an analytics/attribution naming pattern', () => {
    // Backstop for the SDKs nobody thought to list. Deliberately narrow so it
    // does not fire on unrelated packages.
    const suspicious = Object.keys(declared).filter(name =>
      /(^|[/-])(analytics|attribution|appsflyer|adjust|branch-sdk|mixpanel|amplitude|posthog|segment)([/-]|$)/.test(
        name
      )
    );
    expect(suspicious).toEqual([]);
  });
});
