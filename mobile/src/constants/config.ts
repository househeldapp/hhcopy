/** App-wide configuration constants */

export const Config = {
  /** Sentry DSN for error tracking */
  SENTRY_DSN:
    'https://05d9e310ddfbbd2f9aea95c07c4279fe@o4510534307282944.ingest.us.sentry.io/4510936304648192',

  /** API base URL */
  API_URL: process.env.API_URL ?? 'http://localhost:8000',

  /** Payment service URL */
  PAYMENT_URL: process.env.PAYMENT_URL ?? 'http://localhost:8001',
} as const;
