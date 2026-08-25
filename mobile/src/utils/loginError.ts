/**
 * Classify a failed sign-in so the user is told something true.
 *
 * The login screen used to map EVERY failure to 'Invalid email or password.',
 * so a dropped connection, a rate-limit and a genuinely wrong password were
 * indistinguishable — and a user whose email merely had a capital in it (see
 * BRYSON_FIVE_REPORTS_RECON §3) was told their credentials were wrong.
 *
 * ★ What must NOT be distinguished: a wrong password and an unknown email.
 * Both map to `credentials` and render the SAME string. Splitting them would
 * turn the login form into an account-enumeration oracle — you could discover
 * who has a HouseHeld account by watching which message came back. The server
 * already returns one 401 for both; this keeps that property client-side too,
 * where it is visible and testable.
 *
 * Status is duck-typed off `error.response.status` rather than read via
 * `axios.isAxiosError`, because the jest setup mocks that helper to return
 * false — a screen relying on it silently takes the wrong branch under test.
 */

export type LoginFailureKind = 'credentials' | 'network' | 'throttled' | 'server';

const MESSAGES: Record<LoginFailureKind, string> = {
  // Deliberately identical for "wrong password" and "no such account".
  credentials: 'Invalid email or password.',
  network: "Can't reach HouseHeld. Check your connection and try again.",
  throttled: 'Too many sign-in attempts. Please wait a minute and try again.',
  server: 'Something went wrong on our end. Please try again in a moment.',
};

export function classifyLoginError(err: unknown): LoginFailureKind {
  const status = (err as { response?: { status?: number } } | null | undefined)?.response?.status;

  // No response at all → the request never reached the server. This is the
  // case that most needed splitting out: telling someone on a dead connection
  // that their password is wrong sends them off resetting a working password.
  if (typeof status !== 'number') return 'network';

  if (status === 429) return 'throttled';
  if (status >= 500) return 'server';

  // Everything else in the 4xx range — 401 for bad credentials, 400 for a
  // malformed payload — reads as a credentials problem. Lumping them keeps
  // the non-enumeration property: no 4xx reveals whether the account exists.
  return 'credentials';
}

export function loginErrorMessage(err: unknown): string {
  return MESSAGES[classifyLoginError(err)];
}
