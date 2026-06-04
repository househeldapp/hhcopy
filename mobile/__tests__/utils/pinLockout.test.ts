import { PinLockoutError, formatLockoutMessage, parsePinLockout } from '../../src/utils/pinLockout';

describe('parsePinLockout', () => {
  it('returns a PinLockoutError with seconds from the Retry-After header on 429', () => {
    const err = { response: { status: 429, headers: { 'retry-after': '120' } } };
    const lock = parsePinLockout(err);
    expect(lock).toBeInstanceOf(PinLockoutError);
    expect(lock?.retryAfterSeconds).toBe(120);
  });

  it('defaults seconds to 0 when the 429 has no Retry-After header', () => {
    const lock = parsePinLockout({ response: { status: 429, headers: {} } });
    expect(lock).toBeInstanceOf(PinLockoutError);
    expect(lock?.retryAfterSeconds).toBe(0);
  });

  it('returns null for non-429 errors', () => {
    expect(parsePinLockout({ response: { status: 401, headers: {} } })).toBeNull();
    expect(parsePinLockout({ response: { status: 500, headers: {} } })).toBeNull();
    expect(parsePinLockout(new Error('network'))).toBeNull();
    expect(parsePinLockout(undefined)).toBeNull();
  });
});

describe('formatLockoutMessage', () => {
  it('renders seconds under a minute', () => {
    expect(formatLockoutMessage(30)).toBe('Too many attempts. Try again in 30 seconds.');
  });

  it('renders whole minutes, rounding up', () => {
    expect(formatLockoutMessage(120)).toBe('Too many attempts. Try again in 2 minutes.');
    expect(formatLockoutMessage(61)).toBe('Too many attempts. Try again in 2 minutes.');
    expect(formatLockoutMessage(60)).toBe('Too many attempts. Try again in 1 minute.');
  });

  it('falls back to a generic message when the wait is unknown', () => {
    expect(formatLockoutMessage(0)).toBe('Too many attempts. Please try again shortly.');
  });
});
