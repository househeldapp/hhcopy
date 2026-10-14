/**
 * The API origin for surfaces that run OUTSIDE the authenticated app.
 *
 * ★ Deliberately standalone, importing only `expo-constants`. The obvious move
 * is to reuse `API_BASE_URL` from `src/services/api` — that is exactly what
 * shipped in #754 and it is exactly what broke. On the static web export that
 * export resolved to `undefined`, so `` `${API_BASE_URL}/…` `` produced a
 * RELATIVE url and every redeem went to the Vercel origin instead of the API,
 * came back 503, and rendered "We couldn't start checkout". That module pulls
 * in SecureStore, the admin-token store, the entitlement store and axios
 * interceptors; this one pulls in nothing that can fail to initialise.
 *
 * ★ Candidates are VALIDATED, not merely tested for truthiness — see
 * `isAbsoluteHttpOrigin`. #756 used `||` on the reasoning that "an empty env var
 * is the realistic misconfiguration"; the realistic misconfiguration turned out
 * to be a non-empty one, which `||` happily accepts.
 *
 * ★ The last resort is the PRODUCTION host, not localhost. This module only
 * ever runs on our deployed web property, in a browser Play opened, mid
 * payment. Falling back to localhost there cannot work and merely converts a
 * misconfiguration into the silent failure described above; falling back to
 * production is correct in the only environment that actually reaches it.
 */
import Constants from 'expo-constants';

export const PRODUCTION_API_URL = 'https://househeld-prod-api-3cd56fa2dbf5.herokuapp.com';

/**
 * An absolute http(s) origin — the only shape that can produce a working
 * cross-origin request from the web page.
 *
 * ★★ This check is the correction #756 needed and did not make. That release
 * used `||`, which rejects only empty and undefined, and so trusted whatever
 * `EXPO_PUBLIC_API_URL` contained. The Vercel web build sets that variable to a
 * value that is NOT an absolute origin, so the chain short-circuited on it, the
 * production fallback never ran, and the redeem url was still relative — same
 * 503, same "We couldn't start checkout", one release later.
 *
 * **A truthiness check is not a validity check.** Anything that is not an
 * absolute origin — a bare path, a host with no scheme, a placeholder —
 * resolves RELATIVE to whatever page performs the fetch, silently retargeting
 * the request at our own web host. That is invisible in every environment where
 * the variable happens to be set correctly, which is why it survived twice.
 */
function isAbsoluteHttpOrigin(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/** A trailing slash would produce `//api/...`, which Django 404s. */
const trimTrailingSlash = (value: string): string => value.replace(/\/+$/, '');

export const PUBLIC_API_URL: string = trimTrailingSlash(
  [
    process.env.EXPO_PUBLIC_API_URL,
    (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl,
  ].find(isAbsoluteHttpOrigin) ?? PRODUCTION_API_URL
);

/**
 * ★ The `/api` prefix is part of the contract and is easy to lose: the axios
 * client in `src/services/api` appends it itself (`${BASE_URL}/api`), so a
 * caller reaching for the bare origin silently drops it and 404s. #754 made
 * exactly that mistake. Built once, here, so no call site has to remember.
 */
export const CHECKOUT_HANDOFF_REDEEM_URL = `${PUBLIC_API_URL}/api/subscriptions/checkout-handoff/redeem/`;
