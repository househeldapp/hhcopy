/**
 * The exact URL the /checkout page posts to.
 *
 * ★ This file exists because #754's page test asserted
 * `url).toContain('/subscriptions/checkout-handoff/redeem/')` and shipped a
 * broken release anyway. A relative url satisfies `toContain`. The deployed
 * page posted to `https://househeld-web.vercel.app/undefined/subscriptions/...`
 * — same substring, wrong origin, no `/api`, 503 — and the suite was green.
 *
 * ★ So every assertion here is on the WHOLE string. A fragment assertion on a
 * url is not a test of the url; it is a test that some characters appear
 * somewhere in it, which is a property almost every wrong url also has.
 */
const PROD_API = 'https://househeld-prod-api-3cd56fa2dbf5.herokuapp.com';

describe('CHECKOUT_HANDOFF_REDEEM_URL', () => {
  const load = () => {
    let mod: typeof import('../../src/utils/publicApiUrl');
    jest.isolateModules(() => {
      mod = require('../../src/utils/publicApiUrl');
    });
    return mod!;
  };

  it('★ is exactly the absolute production endpoint, /api prefix included', () => {
    const { CHECKOUT_HANDOFF_REDEEM_URL } = load();

    expect(CHECKOUT_HANDOFF_REDEEM_URL).toBe(
      `${PROD_API}/api/subscriptions/checkout-handoff/redeem/`
    );
  });

  it('is absolute — a relative url is the exact bug #754 shipped', () => {
    const { CHECKOUT_HANDOFF_REDEEM_URL } = load();

    expect(CHECKOUT_HANDOFF_REDEEM_URL.startsWith('https://')).toBe(true);
    // `new URL` with no base throws on a relative url. This is the check that
    // would have caught the release.
    expect(() => new URL(CHECKOUT_HANDOFF_REDEEM_URL)).not.toThrow();
    expect(new URL(CHECKOUT_HANDOFF_REDEEM_URL).origin).toBe(PROD_API);
  });

  it('carries the /api prefix the axios client adds for everyone else', () => {
    const { CHECKOUT_HANDOFF_REDEEM_URL } = load();

    expect(new URL(CHECKOUT_HANDOFF_REDEEM_URL).pathname).toBe(
      '/api/subscriptions/checkout-handoff/redeem/'
    );
  });

  it('never resolves to the web origin, which is what 503rd', () => {
    const { CHECKOUT_HANDOFF_REDEEM_URL } = load();

    expect(CHECKOUT_HANDOFF_REDEEM_URL).not.toContain('vercel.app');
    expect(CHECKOUT_HANDOFF_REDEEM_URL).not.toContain('undefined');
  });

  it('is never empty or localhost — the page only runs on the deployed web property', () => {
    const { PUBLIC_API_URL } = load();

    expect(PUBLIC_API_URL).toBeTruthy();
    expect(PUBLIC_API_URL).not.toContain('localhost');
  });
});

describe('★ ABLATION — the exact-url assertion can fail', () => {
  /**
   * Reconstructs #754's url from the same inputs and asserts the checks above
   * reject it. Unlike a comment, this demonstrates the difference between the
   * fragment assertion that passed and the whole-string assertion that does not.
   */
  const BROKEN = `${undefined}/subscriptions/checkout-handoff/redeem/`;

  it('the OLD fragment assertion passes on the broken url (why CI was green)', () => {
    expect(BROKEN).toContain('/subscriptions/checkout-handoff/redeem/');
  });

  it('the NEW whole-string assertions all reject it', () => {
    expect(BROKEN).not.toBe(`${PROD_API}/api/subscriptions/checkout-handoff/redeem/`);
    expect(BROKEN.startsWith('https://')).toBe(false);
    expect(() => new URL(BROKEN)).toThrow();
    expect(BROKEN).toContain('undefined');
  });
});
