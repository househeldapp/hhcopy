/** App-wide configuration constants */

export const Config = {
  /** Sentry DSN for error tracking (loaded from .env) */
  SENTRY_DSN: process.env.SENTRY_DSN ?? '',

  /** API base URL */
  API_URL: process.env.API_URL ?? 'http://localhost:8000',

  /** Payment service URL */
  PAYMENT_URL: process.env.PAYMENT_URL ?? 'http://localhost:8001',
} as const;
