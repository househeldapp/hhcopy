/**
 * T-1 Phase B (Mobile P1) — entitlementStore.
 *
 * The singleton flag the 402 axios interceptor drives. 0% covered.
 */
import { useEntitlementStore } from '../../src/stores/entitlementStore';

beforeEach(() => {
  useEntitlementStore.setState({ isEntitled: null, lapsedDetail: null });
});

describe('entitlementStore', () => {
  it('starts unknown (null) before any API signal', () => {
    expect(useEntitlementStore.getState().isEntitled).toBeNull();
    expect(useEntitlementStore.getState().lapsedDetail).toBeNull();
  });

  it('setLapsed flips to not-entitled and records the detail', () => {
    useEntitlementStore.getState().setLapsed('Trial ended');
    expect(useEntitlementStore.getState().isEntitled).toBe(false);
    expect(useEntitlementStore.getState().lapsedDetail).toBe('Trial ended');
  });

  it('setLapsed with no detail nulls the detail', () => {
    useEntitlementStore.getState().setLapsed();
    expect(useEntitlementStore.getState().isEntitled).toBe(false);
    expect(useEntitlementStore.getState().lapsedDetail).toBeNull();
  });

  it('markEntitled clears the lapsed state', () => {
    useEntitlementStore.getState().setLapsed('x');
    useEntitlementStore.getState().markEntitled();
    expect(useEntitlementStore.getState().isEntitled).toBe(true);
    expect(useEntitlementStore.getState().lapsedDetail).toBeNull();
  });
});
