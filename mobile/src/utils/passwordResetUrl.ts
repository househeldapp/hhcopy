/**
 * Where "Forgot password?" sends this build.
 *
 * The reset page is Django's web flow on our own backend (`config/urls.py`), so
 * it has to be the backend this build talks to. Hardcoding the production page
 * sent staging builds to production: a staging account's email matched nothing
 * there, no email went out, and the reset couldn't be walked on staging.
 *
 * - Production keeps the branded www page (`PASSWORD_RESET_URL`).
 * - Any other backend (staging, local) gets the same path on its own origin.
 *
 * The emailed link needs no fix: Django builds it from the host the form was
 * posted to.
 */
import { PASSWORD_RESET_URL } from '../constants/urls';
import { PRODUCTION_API_URL, PUBLIC_API_URL } from './publicApiUrl';

export const PASSWORD_RESET_URL_FOR_BUILD: string =
  PUBLIC_API_URL === PRODUCTION_API_URL
    ? PASSWORD_RESET_URL
    : `${PUBLIC_API_URL}/accounts/password_reset/`;
