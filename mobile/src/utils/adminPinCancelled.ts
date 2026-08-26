/**
 * Marks the rejection that follows a CANCELLED admin-PIN prompt, so the
 * generic error handlers can stay silent for it.
 *
 * ERROR_MESSAGE_SWEEP #1. The admin-token interceptor in `services/api.ts`
 * re-rejects the ORIGINAL 403 when the user dismisses the PIN modal, and
 * every admin call site ends in `catch (err) { apiErrorAlert(err, '…') }`.
 * The result was a red toast — "Could not unmark: Admin token required." —
 * for an action the parent deliberately abandoned. A cancel is not an error:
 * nothing changed, and the user already knows why.
 *
 * ★ Why a WeakSet and not a new `AdminPinCancelledError` subclass:
 * roughly thirty call sites already receive this exact object, and several
 * duck-type `err.response.status` off it (the jest setup mocks
 * `axios.isAxiosError` to return false, so screens cannot rely on it — see
 * the forced-PIN trap). Substituting a different error would silently change
 * which branch those screens take. Tagging the object by identity leaves the
 * axios error completely intact, adds no enumerable property that could leak
 * into a serialised payload or a Sentry extra, and needs no cleanup — entries
 * vanish with the error itself.
 *
 * Degrades safely: if a caller wraps the error in a new object before
 * `apiErrorAlert` sees it, the tag is lost and the toast shows, which is
 * exactly today's behaviour.
 */

const cancelled = new WeakSet<object>();

/** Tag a rejection as "the user dismissed the admin-PIN prompt". */
export function markAdminPinCancelled(err: unknown): void {
  if (typeof err === 'object' && err !== null) {
    cancelled.add(err);
  }
}

/** True when this rejection came from a dismissed admin-PIN prompt. */
export function isAdminPinCancelled(err: unknown): boolean {
  return typeof err === 'object' && err !== null && cancelled.has(err);
}
