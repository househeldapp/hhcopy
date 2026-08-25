/**
 * Login failure classification (BRYSON_FIVE_REPORTS_RECON §3).
 *
 * The screen used to map every failure to 'Invalid email or password.', so a
 * casing miss, a dead connection and a rate-limit were indistinguishable.
 *
 * The enumeration-parity case is the one that must never regress: a wrong
 * password and an unknown email have to render byte-identically.
 */

import { classifyLoginError, loginErrorMessage } from '../../src/utils/loginError';

const withStatus = (status: number) => ({ response: { status } });

describe('classifyLoginError', () => {
  it('treats a missing response as a network failure', () => {
    // The important split: someone offline must not be told their password
    // is wrong and sent off resetting a password that works.
    expect(classifyLoginError(new Error('Network Error'))).toBe('network');
    expect(classifyLoginError({})).toBe('network');
    expect(classifyLoginError(null)).toBe('network');
    expect(classifyLoginError(undefined)).toBe('network');
  });

  it('treats 429 as throttled', () => {
    expect(classifyLoginError(withStatus(429))).toBe('throttled');
  });

  it.each([500, 502, 503])('treats %i as a server failure', status => {
    expect(classifyLoginError(withStatus(status))).toBe('server');
  });

  it.each([400, 401, 403, 404])('treats %i as a credentials failure', status => {
    expect(classifyLoginError(withStatus(status))).toBe('credentials');
  });

  it('does not rely on axios.isAxiosError', () => {
    // The jest setup mocks isAxiosError to return false, so a classifier
    // built on it would take the wrong branch here and report 'network'.
    expect(classifyLoginError(withStatus(429))).toBe('throttled');
  });
});

describe('loginErrorMessage', () => {
  it('★ renders wrong-password and unknown-email identically', () => {
    // Both are 401 from the server. If these ever diverge, the login form
    // becomes an account-enumeration oracle.
    const wrongPassword = loginErrorMessage(withStatus(401));
    const unknownEmail = loginErrorMessage(withStatus(401));
    expect(wrongPassword).toBe(unknownEmail);
    expect(wrongPassword).toBe('Invalid email or password.');
  });

  it('says something different for each non-credential failure', () => {
    const messages = [
      loginErrorMessage(withStatus(401)),
      loginErrorMessage(new Error('offline')),
      loginErrorMessage(withStatus(429)),
      loginErrorMessage(withStatus(500)),
    ];
    expect(new Set(messages).size).toBe(4);
  });

  it('never blames credentials for a connection problem', () => {
    expect(loginErrorMessage(new Error('offline'))).not.toMatch(/password/i);
  });

  it('tells a throttled user to wait rather than to re-check their password', () => {
    const msg = loginErrorMessage(withStatus(429));
    expect(msg).toMatch(/wait/i);
    expect(msg).not.toMatch(/password/i);
  });
});
