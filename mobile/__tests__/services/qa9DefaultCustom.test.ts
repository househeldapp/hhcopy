/**
 * QA-9 #15 (HELD — pending Bryson confirm) — the allowance period selector
 * defaults to Custom for a new/unconfigured household. Reverses the shipped
 * opt-in default-disabled; ships only on Leke's one-line confirm.
 */
import { useAllowanceStore } from '../../src/stores/allowanceStore';

describe('QA-9 #15 — default period = Custom', () => {
  it('defaults to custom for a new household', () => {
    expect(useAllowanceStore.getState().config.period).toBe('custom');
  });
});
