/**
 * goBackOrFallback — criterion 3's unit contract (BACK_NAV_HOLISTIC).
 * Pop real history when it exists; land on the explicit fallback when it
 * doesn't (deep link / cold start). Never both.
 */
import type { Href, Router } from 'expo-router';
import { goBackOrFallback, APP_HOME } from '../../src/utils/backNav';

const makeRouter = (canGoBack: boolean) =>
  ({
    canGoBack: () => canGoBack,
    back: jest.fn(),
    navigate: jest.fn(),
  }) as unknown as Router;

describe('goBackOrFallback', () => {
  it('pops history when canGoBack() is true — fallback untouched', () => {
    const router = makeRouter(true);
    goBackOrFallback(router, '/(app)/chores' as Href);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('navigates to the fallback when there is no history — never calls back()', () => {
    const router = makeRouter(false);
    goBackOrFallback(router, '/(app)/chores' as Href);
    expect(router.navigate).toHaveBeenCalledWith('/(app)/chores');
    expect(router.back).not.toHaveBeenCalled();
  });

  it('APP_HOME points at the (app) group root (Home tab)', () => {
    expect(APP_HOME).toBe('/(app)');
  });
});
