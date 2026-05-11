import { Alert, Platform } from 'react-native';
import * as Sentry from '@sentry/react-native';

// React-native-web's Alert.alert with a buttons array silently no-ops or
// renders only the title (depends on RN version). Even the two-arg form
// is unreliable across versions. Force a Platform branch so the user
// actually sees the message on web.
export function showAlert(title: string, message: string): void {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && typeof window.alert === 'function') {
      // eslint-disable-next-line no-alert
      window.alert(`${title}\n\n${message}`);
    }
    return;
  }
  Alert.alert(title, message);
}

// Pull a useful message out of an axios-style error. DRF returns errors as
// either { detail: string }, { non_field_errors: [string] }, or
// { field_name: [string] } — we walk those shapes in priority order so the
// user sees the most specific message available before falling back.
export function extractApiErrorMessage(err: unknown, fallback: string): string {
  const response = (err as { response?: { data?: unknown } } | null | undefined)?.response;
  const data = response?.data;
  if (data == null) return fallback;

  if (typeof data === 'string') {
    // Heroku 404/502 etc. return HTML error pages; dumping that into an
    // alert is worse than a generic fallback. Detect and skip.
    const trimmed = data.trim();
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('<!doctype') || trimmed.startsWith('<')) {
      return fallback;
    }
    return data;
  }

  if (typeof data !== 'object') return fallback;

  const obj = data as Record<string, unknown>;

  if (typeof obj.detail === 'string') return obj.detail;

  const nonField = obj.non_field_errors;
  if (Array.isArray(nonField) && typeof nonField[0] === 'string') {
    return nonField[0];
  }

  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (Array.isArray(val) && typeof val[0] === 'string') return val[0];
    if (typeof val === 'string') return val;
  }

  return fallback;
}

export function apiErrorAlert(
  err: unknown,
  title: string = 'Something went wrong',
  fallback: string = 'Please check your connection and try again.'
): void {
  // Report the structured error to Sentry before showing the user-facing
  // alert. captureException collects HTTP context from the axios error
  // automatically; the tags let us filter the dashboard by surface
  // (apiErrorAlert vs other capture sites) and by the human-readable
  // title the call site supplied.
  Sentry.captureException(err, {
    tags: { source: 'apiErrorAlert', title },
    level: 'error',
  });
  const message = extractApiErrorMessage(err, fallback);
  showAlert(title, message);
}
