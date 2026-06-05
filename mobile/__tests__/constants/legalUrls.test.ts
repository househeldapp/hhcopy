/**
 * QA-9 #19 — legal/policy URLs are a single source of truth in src/constants,
 * so the COPPA notice and the account page can't drift apart.
 */
import { PRIVACY_URL, TERMS_URL } from '../../src/constants';

describe('legal URLs (source of truth)', () => {
  it('privacy URL points to househeld.app/privacy', () => {
    expect(PRIVACY_URL).toBe('https://househeld.app/privacy');
  });

  it('terms URL points to househeld.app/terms', () => {
    expect(TERMS_URL).toBe('https://househeld.app/terms');
  });
});
