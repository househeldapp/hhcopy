/**
 * "Forgot password?" must open the reset page of the backend this build talks
 * to. It was hardcoded to production, so a staging build sent a staging
 * account to the production page: the email never matched, nothing was sent,
 * and the walk couldn't be done. (The emailed link is already right: Django
 * builds it from the host the form was posted to.)
 */
const PROD_API = 'https://househeld-prod-api-3cd56fa2dbf5.herokuapp.com';
const STAGING_API = 'https://househeld-staging-api-cba06b620c57.herokuapp.com';

const resetUrlWith = (envValue?: string): string => {
  const previous = process.env.EXPO_PUBLIC_API_URL;
  if (envValue === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = envValue;

  let mod: typeof import('../../src/utils/passwordResetUrl');
  jest.isolateModules(() => {
    mod = require('../../src/utils/passwordResetUrl');
  });

  if (previous === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = previous;
  return mod!.PASSWORD_RESET_URL_FOR_BUILD;
};

it('a staging build opens the staging reset page', () => {
  expect(resetUrlWith(STAGING_API)).toBe(`${STAGING_API}/accounts/password_reset/`);
});

it('a production build keeps the branded www page', () => {
  expect(resetUrlWith(PROD_API)).toBe('https://www.househeld.app/accounts/password_reset/');
});

it('with no API configured it falls back to production, like every public URL', () => {
  expect(resetUrlWith(undefined)).toBe('https://www.househeld.app/accounts/password_reset/');
});

it('a trailing slash on the API origin does not double up', () => {
  expect(resetUrlWith(`${STAGING_API}/`)).toBe(`${STAGING_API}/accounts/password_reset/`);
});
