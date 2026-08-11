/**
 * Public legal/policy URLs — single source of truth for every in-app link
 * out to the marketing site. The COPPA direct-notice screen and the account
 * page both reference these so the links can never drift apart (QA-9 #19).
 *
 * Page CONTENT is owned/maintained separately (not by the app); the app only
 * links to them.
 */
// www form, trailing slash: the GoDaddy apex forwarder drops paths (bare
// househeld.app/privacy 404s), and only the trailing-slash URL is a direct
// 200 (slash-less 301s through Django APPEND_SLASH).
export const PRIVACY_URL = 'https://www.househeld.app/privacy/';
export const TERMS_URL = 'https://www.househeld.app/terms/';

/**
 * Account password reset — Django's web reset flow, served by our own backend
 * (`config/urls.py`), not a third party. The login screen is the only caller:
 * a parent who can't sign in has no in-app surface left, so the link out to
 * the browser is the whole recovery path.
 *
 * NOT the master-PIN recovery flow — that one is native and lives in
 * `profile-select` ("Forgot Master PIN?"). Different secret, different flow.
 *
 * Same www + trailing-slash rule as above.
 */
export const PASSWORD_RESET_URL = 'https://www.househeld.app/accounts/password_reset/';
