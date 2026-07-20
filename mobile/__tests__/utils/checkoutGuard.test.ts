import {
  ALREADY_SUBSCRIBED_MESSAGE,
  checkoutErrorMessage,
  checkoutErrorStatus,
  isAlreadySubscribed,
} from '../../src/utils/checkoutGuard';

// Axios-shaped error without depending on axios in the test env (jest
// mocks isAxiosError to false anyway — production code duck-types).
const axiosLikeError = (status: number, message: string): Error =>
  Object.assign(new Error(message), { response: { status } });

describe('checkoutGuard — already-subscribed detection (Recon 2 #3)', () => {
  it('flags the UI statuses that mirror CHECKOUT_BLOCKING_STATUSES (trialing/active/past_due)', () => {
    // past_due maps to 'active' in mapSubscriptionToUi, so 'trial' +
    // 'active' cover all three server-blocking statuses.
    expect(isAlreadySubscribed('trial')).toBe(true);
    expect(isAlreadySubscribed('active')).toBe(true);
  });

  it('does not flag statuses the checkout endpoint accepts', () => {
    expect(isAlreadySubscribed('none')).toBe(false);
    expect(isAlreadySubscribed('cancelled')).toBe(false);
    expect(isAlreadySubscribed('expired')).toBe(false);
    expect(isAlreadySubscribed(null)).toBe(false);
    expect(isAlreadySubscribed(undefined)).toBe(false);
  });
});

describe('checkoutGuard — 409 error copy (criterion 2 + 4)', () => {
  it('criterion 2: a 409 yields the clear already-subscribed copy, not the raw axios message', () => {
    const err = axiosLikeError(409, 'Request failed with status code 409');
    expect(checkoutErrorMessage(err)).toBe(ALREADY_SUBSCRIBED_MESSAGE);
    expect(checkoutErrorMessage(err)).not.toMatch(/status code/);
  });

  it('criterion 4: non-409 failures keep their own message (not swallowed, not 409 copy)', () => {
    expect(checkoutErrorMessage(new Error('Network Error'))).toBe('Network Error');
    expect(checkoutErrorMessage(axiosLikeError(500, 'Request failed with status code 500'))).toBe(
      'Request failed with status code 500'
    );
  });

  it('non-Error throwables fall back to generic checkout copy', () => {
    expect(checkoutErrorMessage('boom')).toBe('Could not start checkout. Please try again.');
    expect(checkoutErrorMessage(undefined)).toBe('Could not start checkout. Please try again.');
  });

  it('checkoutErrorStatus duck-types response.status and tolerates non-objects', () => {
    expect(checkoutErrorStatus(axiosLikeError(409, 'x'))).toBe(409);
    expect(checkoutErrorStatus(new Error('x'))).toBeUndefined();
    expect(checkoutErrorStatus(null)).toBeUndefined();
  });
});
