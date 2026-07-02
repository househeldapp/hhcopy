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
