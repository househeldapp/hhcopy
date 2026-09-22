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

const load = (envValue?: string) => {
  const previous = process.env.EXPO_PUBLIC_API_URL;
  if (envValue === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = envValue;

  let mod: typeof import('../../src/utils/publicApiUrl');
  jest.isolateModules(() => {
    mod = require('../../src/utils/publicApiUrl');
  });

  if (previous === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = previous;
  return mod!;
};

/**
 * ★ THE GAP THAT LET THIS SHIP TWICE.
 *
 * The #756 suite asserted the resolved url and passed — because in the test
 * environment `EXPO_PUBLIC_API_URL` is unset, so the fallback ran and the answer
 * was right. It asserted the OUTPUT IN ONE ENVIRONMENT, never the BEHAVIOUR
 * ACROSS environments. On Vercel the variable is set to a non-absolute value,
 * `||` accepted it, and the same 503 shipped again.
 *
 * So every case below drives the resolver with a specific env value. A resolver
 * is a function of its inputs; a test that never varies the inputs is testing
 * the machine it runs on.
 */
describe('★ resolution across environments', () => {
  it.each([
    ['a bare path', '/api'],
    ['a host with no scheme', 'househeld-prod-api.herokuapp.com'],
    ['a blank string', ''],
    ['whitespace', '   '],
    ['a placeholder', 'undefined'],
    ['a non-http scheme', 'exp://localhost:19000'],
  ])('falls through to production when the env var is %s', (_label, value) => {
    const { PUBLIC_API_URL, CHECKOUT_HANDOFF_REDEEM_URL } = load(value);

    expect(PUBLIC_API_URL).toBe(PROD_API);
    expect(CHECKOUT_HANDOFF_REDEEM_URL).toBe(
      `${PROD_API}/api/subscriptions/checkout-handoff/redeem/`
    );
    // The property that actually matters: never relative.
    expect(() => new URL(CHECKOUT_HANDOFF_REDEEM_URL)).not.toThrow();
  });

  it('honours a genuine absolute override (staging must still work)', () => {
    const { CHECKOUT_HANDOFF_REDEEM_URL } = load('https://househeld-staging-api.herokuapp.com');

    expect(CHECKOUT_HANDOFF_REDEEM_URL).toBe(
      'https://househeld-staging-api.herokuapp.com/api/subscriptions/checkout-handoff/redeem/'
    );
  });

  it('strips a trailing slash rather than emitting //api', () => {
    const { CHECKOUT_HANDOFF_REDEEM_URL } = load('https://example.test/');

    expect(CHECKOUT_HANDOFF_REDEEM_URL).toBe(
      'https://example.test/api/subscriptions/checkout-handoff/redeem/'
    );
    expect(CHECKOUT_HANDOFF_REDEEM_URL).not.toContain('//api');
  });
});

describe('CHECKOUT_HANDOFF_REDEEM_URL', () => {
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
