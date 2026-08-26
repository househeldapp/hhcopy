import { Alert, Platform } from 'react-native';
import { captureException } from '../services/telemetry';

import { useToastStore } from '../stores/toastStore';
import { isAdminPinCancelled } from './adminPinCancelled';

// Cross-platform user-facing alert. Used to be Platform-branched
// (Alert.alert on native, window.alert on web — both ugly) but now
// routes through the global toast store. GlobalToast is mounted once
// at the app root and surfaces the message via the existing animated
// Toast component on every platform.
//
// Title + message are concatenated into one string; the Toast wraps it to
// its natural height. For cases where a destructive blocking dialog is
// correct (e.g. "Delete profile?"), use ConfirmDialog instead.
//
// `durationMs` is an opt-in per-message auto-dismiss override for notices
// too long to read in the 3s default (pass `TOAST_DURATION_LONG`).
export function showAlert(title: string, message: string, durationMs?: number): void {
  useToastStore.getState().show(`${title}: ${message}`, 'error', durationMs);
}

interface ConfirmOptions {
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

// Two-button platform-aware confirm. Mirrors the showAlert rationale:
// Alert.alert([buttons]) is unreliable on react-native-web, so the web
// branch routes through window.confirm() which behaves consistently.
// onCancel is optional — the most common discard-flow only cares about
// the confirm branch.
export function showConfirm(
  title: string,
  message: string,
  onConfirm: () => void,
  options?: ConfirmOptions & { onCancel?: () => void }
): void {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      // eslint-disable-next-line no-alert
      const ok = window.confirm(`${title}\n\n${message}`);
      if (ok) onConfirm();
      else options?.onCancel?.();
    }
    return;
  }
  Alert.alert(title, message, [
    {
      text: options?.cancelLabel ?? 'Cancel',
      style: 'cancel',
      onPress: options?.onCancel,
    },
    {
      text: options?.confirmLabel ?? 'Confirm',
      style: options?.destructive ? 'destructive' : 'default',
      onPress: onConfirm,
    },
  ]);
}

// Pull a useful message out of an axios-style error. DRF returns errors as
// either { detail: string }, { non_field_errors: [string] }, or
// { field_name: [string] } — we walk those shapes in priority order so the
// user sees the most specific message available before falling back.
//
// Phase 3 hotfix 7 (Item 1): when no extractable field is present (HTML
// error pages, empty responses, opaque 5xx), append the HTTP status to
// the fallback so the next repro tells us what class of failure happened
// instead of always saying "check your connection". Mirrors PR #178 B1's
// philosophy — surface what went wrong, don't mask it.
export function extractApiErrorMessage(err: unknown, fallback: string): string {
  const response = (err as { response?: { status?: number; data?: unknown } } | null | undefined)
    ?.response;
  const data = response?.data;
  const status = response?.status;

  // Helper for the no-usable-body branches — annotates the fallback with
  // the HTTP status when we have one.
  const withStatus = (msg: string): string =>
    typeof status === 'number' ? `${msg} (HTTP ${status})` : msg;

  if (data == null) {
    // status undefined → true network error (request never reached server)
    return typeof status === 'number' ? withStatus(fallback) : fallback;
  }

  if (typeof data === 'string') {
    // Heroku 404/502 etc. return HTML error pages; dumping that into an
    // alert is worse than a status-annotated fallback. Detect and skip.
    const trimmed = data.trim();
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('<!doctype') || trimmed.startsWith('<')) {
      return withStatus(fallback);
    }
    return data;
  }

  if (typeof data !== 'object') return withStatus(fallback);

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
    // DRF nested ListField errors arrive as {field: {"0": ["msg"]}} (per-item
    // child validation, e.g. the chore-completion `photos` field). Descend one
    // level so the real message surfaces instead of the generic fallback.
    if (val && typeof val === 'object') {
      for (const nested of Object.values(val as Record<string, unknown>)) {
        if (Array.isArray(nested) && typeof nested[0] === 'string') return nested[0];
        if (typeof nested === 'string') return nested;
      }
    }
  }

  return withStatus(fallback);
}

export function apiErrorAlert(
  err: unknown,
  title: string = 'Something went wrong',
  // Cause-neutral default: a non-2xx with an unparseable body is not
  // necessarily a connectivity problem (PR-FIX-2 — the photo 400 was misread as
  // "check your connection"). Call sites that ARE network-specific pass their
  // own connection-worded fallback.
  fallback: string = 'Something went wrong. Please try again.'
): void {
  // ERROR_MESSAGE_SWEEP #1 — the single choke point that silences a
  // cancelled admin-PIN prompt across every call site. The interceptor tags
  // the rejection (utils/adminPinCancelled.ts) when the user dismissed the
  // modal; there is nothing to report and nothing to say, so return before
  // BOTH the Sentry capture and the toast. A cancel is not an error, and
  // capturing it was filling the dashboard with non-issues.
  if (isAdminPinCancelled(err)) return;

  // Report the structured error to Sentry before showing the user-facing
  // alert. captureException collects HTTP context from the axios error
  // automatically; the tags let us filter the dashboard by surface
  // (apiErrorAlert vs other capture sites) and by the human-readable
  // title the call site supplied.
  captureException(err, {
    tags: { source: 'apiErrorAlert', title },
    level: 'error',
  });
  const message = extractApiErrorMessage(err, fallback);
  showAlert(title, message);
}
