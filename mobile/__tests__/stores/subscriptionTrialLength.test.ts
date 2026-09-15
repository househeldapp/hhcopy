/**
 * UI polish — trial length display (docs/sweeps/ANNUAL_TEST_BLOCK_RECON.md).
 *
 * The backend owns the trial policy (7 days, apps/subscriptions/views.py);
 * the client used to hardcode a stale "/14" denominator on the trial
 * progress ring. getTrialLengthDays() derives the denominator from the
 * subscription's own dates so the display can't drift from the server
 * again.
 *
 *   criterion 1: length is DERIVED from startedAt → trialEndsAt (a real
 *                7-day trial renders "/7", never "/14")
 *   criterion 2: missing dates fall back to 7 (the server's policy),
 *                never 0/NaN
 *   criterion 3: a nonsense span (trial end before start) falls back to 7
 */
import { useSubscriptionStore } from '../../src/stores';
import type { Subscription } from '../../src/types';

const uiSub = (overrides: Partial<Subscription> = {}): Subscription => ({
  id: 'sub-1',
  isBillingManaged: true,
  provider: 'stripe' as const,
  planId: 'plan-m',
  status: 'trial',
  billingCycle: 'monthly',
  startedAt: '2026-07-21T00:00:00Z',
  renewsAt: '2026-08-21T00:00:00Z',
  trialEndsAt: '2026-07-28T00:00:00Z',
  cancelledAt: null,
  cancelAtPeriodEnd: false,
  pendingPlanName: null,
  pendingPlanEffectiveAt: null,
  ...overrides,
});

afterEach(() => {
  useSubscriptionStore.setState({ subscription: null });
});

describe('getTrialLengthDays — derived trial length (criterion 1)', () => {
  it('derives 7 from a real 7-day trial (startedAt → trialEndsAt)', () => {
    useSubscriptionStore.setState({ subscription: uiSub() });
    expect(useSubscriptionStore.getState().getTrialLengthDays()).toBe(7);
  });

  it('tracks the actual span, not a hardcode (a 14-day trial would derive 14)', () => {
    useSubscriptionStore.setState({
      subscription: uiSub({ trialEndsAt: '2026-08-04T00:00:00Z' }),
    });
    expect(useSubscriptionStore.getState().getTrialLengthDays()).toBe(14);
  });

  it('rounds a not-quite-exact Stripe span to whole days', () => {
    // start_date and trial_end can be seconds apart from an exact multiple.
    useSubscriptionStore.setState({
      subscription: uiSub({
        startedAt: '2026-07-21T00:00:05Z',
        trialEndsAt: '2026-07-28T00:00:00Z',
      }),
    });
    expect(useSubscriptionStore.getState().getTrialLengthDays()).toBe(7);
  });
});

describe('getTrialLengthDays — fallbacks (criteria 2 + 3)', () => {
  it('falls back to 7 with no subscription at all', () => {
    expect(useSubscriptionStore.getState().getTrialLengthDays()).toBe(7);
  });

  it('falls back to 7 when trialEndsAt is missing', () => {
    useSubscriptionStore.setState({ subscription: uiSub({ trialEndsAt: null }) });
    expect(useSubscriptionStore.getState().getTrialLengthDays()).toBe(7);
  });

  it('falls back to 7 on a nonsense span (trial end before start)', () => {
    useSubscriptionStore.setState({
      subscription: uiSub({ trialEndsAt: '2026-07-14T00:00:00Z' }),
    });
    expect(useSubscriptionStore.getState().getTrialLengthDays()).toBe(7);
  });
});
