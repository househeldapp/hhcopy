/**
 * QA-9 #19 — legal/policy URLs are a single source of truth in src/constants,
 * so the COPPA notice and the account page can't drift apart.
 *
 * #425: URLs must use the www + trailing-slash form — the GoDaddy apex
 * forwarder drops paths (bare househeld.app/privacy 404s), and only the
 * trailing-slash URL is a direct 200 on the backend.
 */
import { PRIVACY_URL, TERMS_URL } from '../../src/constants';

describe('legal URLs (source of truth)', () => {
  it('privacy URL points to www.househeld.app/privacy/ (www + trailing slash)', () => {
    expect(PRIVACY_URL).toBe('https://www.househeld.app/privacy/');
  });

  it('terms URL points to www.househeld.app/terms/ (www + trailing slash)', () => {
    expect(TERMS_URL).toBe('https://www.househeld.app/terms/');
  });
});
