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
 * ★ `||`, not `??`. An empty-string env var is the realistic misconfiguration
 * (a CI variable set but blank), and `??` passes it straight through — which is
 * the same relative-url bug wearing a different hat.
 *
 * ★ The last resort is the PRODUCTION host, not localhost. This module only
 * ever runs on our deployed web property, in a browser Play opened, mid
 * payment. Falling back to localhost there cannot work and merely converts a
 * misconfiguration into the silent failure described above; falling back to
 * production is correct in the only environment that actually reaches it.
 */
import Constants from 'expo-constants';

const PRODUCTION_API_URL = 'https://househeld-prod-api-3cd56fa2dbf5.herokuapp.com';

export const PUBLIC_API_URL: string =
  process.env.EXPO_PUBLIC_API_URL ||
  (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ||
  PRODUCTION_API_URL;

/**
 * ★ The `/api` prefix is part of the contract and is easy to lose: the axios
 * client in `src/services/api` appends it itself (`${BASE_URL}/api`), so a
 * caller reaching for the bare origin silently drops it and 404s. #754 made
 * exactly that mistake. Built once, here, so no call site has to remember.
 */
export const CHECKOUT_HANDOFF_REDEEM_URL = `${PUBLIC_API_URL}/api/subscriptions/checkout-handoff/redeem/`;
