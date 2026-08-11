/**
 * QA-9 #19 — legal/policy URLs are a single source of truth in src/constants,
 * so the COPPA notice and the account page can't drift apart.
 *
 * #425: URLs must use the www + trailing-slash form — the GoDaddy apex
 * forwarder drops paths (bare househeld.app/privacy 404s), and only the
 * trailing-slash URL is a direct 200 on the backend.
 */
import { PASSWORD_RESET_URL, PRIVACY_URL, TERMS_URL } from '../../src/constants';

describe('legal URLs (source of truth)', () => {
  it('privacy URL points to www.househeld.app/privacy/ (www + trailing slash)', () => {
    expect(PRIVACY_URL).toBe('https://www.househeld.app/privacy/');
  });

  it('terms URL points to www.househeld.app/terms/ (www + trailing slash)', () => {
    expect(TERMS_URL).toBe('https://www.househeld.app/terms/');
  });

  // Not a legal page, but it lives in the same constants module and is
  // subject to the same apex/trailing-slash trap — and it is the ONLY route
  // back in for a locked-out parent, so a broken URL here is a lockout.
  it('password reset URL points to www.househeld.app/accounts/password_reset/', () => {
    expect(PASSWORD_RESET_URL).toBe('https://www.househeld.app/accounts/password_reset/');
  });

  it('every exported URL uses the www host and a trailing slash', () => {
    for (const url of [PRIVACY_URL, TERMS_URL, PASSWORD_RESET_URL]) {
      expect(url.startsWith('https://www.househeld.app/')).toBe(true);
      expect(url.endsWith('/')).toBe(true);
    }
  });
});
