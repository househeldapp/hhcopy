// Frontend mirror of backend/config/sentry_scrub.py. Sentry's beforeSend
// hook walks the structured event payload before it's flushed to the
// network, redacting field names that carry PII (auth tokens, PINs,
// passwords, idempotency keys, Stripe IDs).
//
// Keep this list in sync with backend/config/sentry_scrub.py SENSITIVE_FIELDS
// and SENSITIVE_HEADERS — Sentry breadcrumbs from the mobile client share
// the same dashboard with backend events, and a leak on either side is
// equally bad.

import type { ErrorEvent, EventHint } from '@sentry/core';

const SENSITIVE_FIELDS = new Set([
  // Child PII (profile payloads). `name` is deliberately broad — losing
  // chore/reward names from error payloads is an acceptable cost for never
  // shipping a child's name or DOB to Sentry (COPPA). Matches the backend
  // sentry_scrub.py set exactly (see header).
  'name',
  'date_of_birth',
  'password',
  'master_pin',
  'pin',
  'new_pin',
  'old_pin',
  'current_pin',
  'idempotency_key',
  'token',
  'refresh',
  'access',
  'admin_token',
  'stripe_customer_id',
  'stripe_subscription_id',
]);

const SENSITIVE_HEADERS = new Set([
  'authorization',
  'cookie',
  'x-admin-token',
  'x-demo-reset-token',
]);

const FILTERED = '[Filtered]';

function scrubDict(obj: Record<string, unknown> | undefined, sensitive: Set<string>): void {
  if (!obj) return;
  for (const key of Object.keys(obj)) {
    if (sensitive.has(key.toLowerCase())) {
      obj[key] = FILTERED;
      continue;
    }
    const val = obj[key];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      scrubDict(val as Record<string, unknown>, sensitive);
    } else if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          scrubDict(item as Record<string, unknown>, sensitive);
        }
      }
    }
  }
}

export function scrubSentryEvent(event: ErrorEvent, _hint: EventHint): ErrorEvent | null {
  const request = event.request as
    | { data?: unknown; headers?: Record<string, unknown> }
    | undefined;
  if (request) {
    if (request.data && typeof request.data === 'object' && !Array.isArray(request.data)) {
      scrubDict(request.data as Record<string, unknown>, SENSITIVE_FIELDS);
    }
    if (request.headers) {
      scrubDict(request.headers, SENSITIVE_HEADERS);
    }
  }
  if (event.extra) {
    scrubDict(event.extra as Record<string, unknown>, SENSITIVE_FIELDS);
  }
  if (event.contexts) {
    scrubDict(event.contexts as Record<string, unknown>, SENSITIVE_FIELDS);
  }
  return event;
}
