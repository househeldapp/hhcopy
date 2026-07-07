/**
 * Fail-closed gate tests for src/services/telemetry.ts
 * (recon: docs/sweeps/ANALYTICS_SENTRY_FLIP_RECON.md).
 *
 * The compliance-critical inversion: a bundled DSN alone must NOT
 * initialize Sentry — only the explicit EXPO_PUBLIC_TELEMETRY_ENABLED
 * === 'true' opt-in does. Previously DSN presence alone decided (failed
 * open); these tests pin the fail-closed behavior.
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

type SentryMock = {
  init: jest.Mock;
  wrap: jest.Mock;
  captureException: jest.Mock;
  captureMessage: jest.Mock;
  addBreadcrumb: jest.Mock;
};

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

// Fresh module per case — `initialized` is module state, and the env is
// read at call time under jest (Expo inlines EXPO_PUBLIC_* only in real
// bundles). jest.require* (not dynamic import — jest's VM has no ESM
// support) from the same fresh registry keeps the Sentry mock instances
// identical to the ones telemetry.ts binds.
function loadTelemetry(env: Record<string, string>): {
  telemetry: TelemetryModule;
  sentry: SentryMock;
} {
  jest.resetModules();
  Object.assign(process.env, env);
  const sentry = jest.requireMock('@sentry/react-native') as SentryMock;
  const telemetry = jest.requireActual('../../src/services/telemetry') as TelemetryModule;
  return { telemetry, sentry };
}

describe('telemetry gate — fail-closed', () => {
  it('does NOT init when the gate is unset, even with a real DSN bundled', async () => {
    const { telemetry, sentry } = loadTelemetry({ EXPO_PUBLIC_SENTRY_DSN: REAL_DSN });

    expect(telemetry.telemetryEnabled()).toBe(false);
    telemetry.initTelemetry();
    expect(sentry.init).not.toHaveBeenCalled();
  });

  it.each(['false', 'TRUE', 'True', '1', 'yes', ''])(
    'does NOT init when the gate is %j (only the exact string "true" opts in)',
    async gateValue => {
      const { telemetry, sentry } = loadTelemetry({
        EXPO_PUBLIC_TELEMETRY_ENABLED: gateValue,
        EXPO_PUBLIC_SENTRY_DSN: REAL_DSN,
      });

      telemetry.initTelemetry();
      expect(sentry.init).not.toHaveBeenCalled();
    }
  );

  it('does NOT init when the gate is "true" but no DSN is present', async () => {
    const { telemetry, sentry } = loadTelemetry({ EXPO_PUBLIC_TELEMETRY_ENABLED: 'true' });

    expect(telemetry.telemetryEnabled()).toBe(false);
    telemetry.initTelemetry();
    expect(sentry.init).not.toHaveBeenCalled();
  });

  it('does NOT init on the placeholder DSN stub from .env', async () => {
    const { telemetry, sentry } = loadTelemetry({
      EXPO_PUBLIC_TELEMETRY_ENABLED: 'true',
      EXPO_PUBLIC_SENTRY_DSN: PLACEHOLDER_DSN,
    });

    telemetry.initTelemetry();
    expect(sentry.init).not.toHaveBeenCalled();
  });

  it('leaves the root component untouched when the gate is off', async () => {
    const { telemetry, sentry } = loadTelemetry({ EXPO_PUBLIC_SENTRY_DSN: REAL_DSN });

    const Root = (() => null) as ComponentType<Record<string, unknown>>;
    telemetry.initTelemetry();
    expect(telemetry.wrapRoot(Root)).toBe(Root);
    expect(sentry.wrap).not.toHaveBeenCalled();
  });
});

describe('telemetry gate — enabled ("true" + real DSN)', () => {
  it('inits with the production config intact (env tag, 10% tracing, PII off, scrubber)', async () => {
    const { telemetry, sentry } = loadTelemetry({
      EXPO_PUBLIC_TELEMETRY_ENABLED: 'true',
      EXPO_PUBLIC_SENTRY_DSN: REAL_DSN,
      EXPO_PUBLIC_ENV: 'production',
    });

    expect(telemetry.telemetryEnabled()).toBe(true);
    telemetry.initTelemetry();

    expect(sentry.init).toHaveBeenCalledTimes(1);
    const options = sentry.init.mock.calls[0][0];
    expect(options).toEqual(
      expect.objectContaining({
        dsn: REAL_DSN,
        environment: 'production',
        tracesSampleRate: 0.1,
        sendDefaultPii: false,
      })
    );
    // The COPPA scrubber must ride along on every init.
    const { scrubSentryEvent } = jest.requireActual('../../src/utils/sentryScrub') as {
      scrubSentryEvent: unknown;
    };
    expect(options.beforeSend).toBe(scrubSentryEvent);
  });

  it('defaults to the development env tag + full tracing when EXPO_PUBLIC_ENV is unset', async () => {
    const { telemetry, sentry } = loadTelemetry({
      EXPO_PUBLIC_TELEMETRY_ENABLED: 'true',
      EXPO_PUBLIC_SENTRY_DSN: REAL_DSN,
    });

    telemetry.initTelemetry();

    expect(sentry.init.mock.calls[0][0]).toEqual(
      expect.objectContaining({ environment: 'development', tracesSampleRate: 1.0 })
    );
  });

  it('is idempotent — a second initTelemetry() call does not re-init', async () => {
    const { telemetry, sentry } = loadTelemetry({
      EXPO_PUBLIC_TELEMETRY_ENABLED: 'true',
      EXPO_PUBLIC_SENTRY_DSN: REAL_DSN,
    });

    telemetry.initTelemetry();
    telemetry.initTelemetry();
    expect(sentry.init).toHaveBeenCalledTimes(1);
  });

  it('wraps the root component once initialized', async () => {
    const { telemetry, sentry } = loadTelemetry({
      EXPO_PUBLIC_TELEMETRY_ENABLED: 'true',
      EXPO_PUBLIC_SENTRY_DSN: REAL_DSN,
    });

    const Root = (() => null) as ComponentType<Record<string, unknown>>;
    telemetry.initTelemetry();
    telemetry.wrapRoot(Root);
    expect(sentry.wrap).toHaveBeenCalledWith(Root);
  });
});

describe('telemetry pass-throughs', () => {
  it('re-exports the SDK capture functions unchanged (call sites keep exact behavior)', async () => {
    const { telemetry, sentry } = loadTelemetry({});

    expect(telemetry.captureException).toBe(sentry.captureException);
    expect(telemetry.captureMessage).toBe(sentry.captureMessage);
    expect(telemetry.addBreadcrumb).toBe(sentry.addBreadcrumb);
  });
});
