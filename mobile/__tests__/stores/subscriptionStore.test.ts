/**
 * Group A — subscription unblock (docs/sweeps/FINAL_POLISH_RECON.md §1).
 *
 * Defect (a): mapSubscriptionToUi collapsed a subscription with a LIVE
 * status (trialing/active/past_due) but a NULL plan FK to null → the UI
 * showed "No Active Subscription" and offered a checkout the backend is
 * guaranteed to 409 → the 409 handler re-load()ed → the mapper nulled the
 * row again → infinite loop. A live row gets plan=NULL legitimately
 * (webhook plan-lookup miss on price-id churn — the annual price was
 * re-created 2026-07-21).
 *
 * Defect (b): POST /subscriptions/resume/ existed on the backend and in the
 * mobile service layer but had zero UI callers — a pending-cancel user
 * could not un-cancel.
 *
 *   criterion 1: live status + NULL plan maps to the subscribed state
 *                (trial/active), never to null/"no subscription"
 *   criterion 2: repeat load()s (the 409 handler's reload leg) keep the
 *                sub non-null and the already-subscribed guard engaged —
 *                the none → checkout → 409 → reload → none cycle is dead
 *   criterion 3: a genuinely status='none' account still maps to null
 *   criterion 4: resumeSubscription routes through the EXISTING
 *                POST /subscriptions/resume/ service and flips the local
 *                mirror out of pending-cancel
 *   criterion 5: resume never touches the checkout path (no second
 *                Stripe sub can be stacked)
 */
jest.mock('../../src/services/subscriptions', () => ({
  __esModule: true,
  listPlans: jest.fn(),
  getMySubscription: jest.fn(),
  listTransactions: jest.fn(),
  cancelSubscription: jest.fn(),
  resumeSubscription: jest.fn(),
  createCheckout: jest.fn(),
}));

import { useSubscriptionStore } from '../../src/stores';
import { isAlreadySubscribed } from '../../src/utils/checkoutGuard';
import * as subscriptionsService from '../../src/services/subscriptions';

const mockedService = subscriptionsService as jest.Mocked<typeof subscriptionsService>;

type ApiStatus = 'none' | 'trialing' | 'active' | 'past_due' | 'canceled';

const apiSub = (
  status: ApiStatus,
  opts: { plan?: subscriptionsService.ApiPlanDetail | null; cancelAtPeriodEnd?: boolean } = {}
): subscriptionsService.ApiSubscriptionDetail => ({
  id: 'sub-1',
  isBillingManaged: true,
  provider: 'stripe' as const,
  consentRecorded: false,
  plan: opts.plan ?? null,
  billingInterval: opts.plan?.interval ?? '',
  pendingPlan: null,
  pendingPlanEffectiveAt: null,
  status,
  isEntitled: status === 'trialing' || status === 'active',
  startedAt: '2026-07-14T00:00:00Z',
  trialEndsAt: status === 'trialing' ? '2026-07-27T00:00:00Z' : null,
  currentPeriodStart: '2026-07-14T00:00:00Z',
  currentPeriodEnd: '2026-08-14T00:00:00Z',
  cancelAtPeriodEnd: opts.cancelAtPeriodEnd ?? false,
  canceledAt: null,
});

function primeLoad(sub: subscriptionsService.ApiSubscriptionDetail) {
  mockedService.listPlans.mockResolvedValue([]);
  mockedService.getMySubscription.mockResolvedValue(sub);
  mockedService.listTransactions.mockResolvedValue([]);
}

beforeEach(() => {
  jest.clearAllMocks();
  useSubscriptionStore.setState({
    subscription: null,
    plans: [],
    transactions: [],
    loading: false,
    stripePriceIdByPlanId: {},
  });
});

describe('defect (a) — live status + NULL plan renders as subscribed (criterion 1)', () => {
  it.each([
    ['trialing', 'trial'],
    ['active', 'active'],
    ['past_due', 'active'],
  ] as const)('a %s sub with plan=null maps to "%s", not to null', async (apiStatus, uiStatus) => {
    primeLoad(apiSub(apiStatus, { plan: null }));

    await useSubscriptionStore.getState().load();

    const sub = useSubscriptionStore.getState().subscription;
    expect(sub).not.toBeNull();
    expect(sub!.status).toBe(uiStatus);
    // The checkout guard engages — no Subscribe/Change-Plan entry, so the
    // guaranteed-409 checkout is unreachable.
    expect(isAlreadySubscribed(sub!.status)).toBe(true);
  });

  it('a null plan degrades safely: no active plan resolved, no crash', async () => {
    primeLoad(apiSub('trialing', { plan: null }));

    await useSubscriptionStore.getState().load();

    expect(useSubscriptionStore.getState().getActivePlan()).toBeNull();
    expect(useSubscriptionStore.getState().subscription!.billingCycle).toBe('monthly');
  });
});

describe('the 409 loop is dead (criterion 2)', () => {
  it('reloading (the 409 handler leg) never re-nulls a live null-plan sub', async () => {
    primeLoad(apiSub('trialing', { plan: null }));

    // First load (mount) + the reload the old 409 handler performed.
    await useSubscriptionStore.getState().load();
    await useSubscriptionStore.getState().load();

    const sub = useSubscriptionStore.getState().subscription;
    expect(sub).not.toBeNull();
    expect(isAlreadySubscribed(sub!.status)).toBe(true);
    // The loop's entry condition (UI thinks "none" → offers checkout)
    // cannot re-establish itself.
  });
});

describe('genuinely unsubscribed accounts are unchanged (criterion 3)', () => {
  it('status="none" still maps to null (renders "No Active Subscription")', async () => {
    primeLoad(apiSub('none', { plan: null }));

    await useSubscriptionStore.getState().load();

    expect(useSubscriptionStore.getState().subscription).toBeNull();
    expect(isAlreadySubscribed(undefined)).toBe(false);
  });
});

describe('defect (b) — resume (criteria 4 + 5)', () => {
  it('criterion 4: resume calls POST /subscriptions/resume/ and clears pending-cancel', async () => {
    useSubscriptionStore.setState({
      subscription: {
        id: 'sub-1',
        planId: 'plan-m',
        status: 'trial',
        billingCycle: 'monthly',
        startedAt: '2026-07-14T00:00:00Z',
        renewsAt: '2026-07-27T00:00:00Z',
        trialEndsAt: '2026-07-27T00:00:00Z',
        cancelledAt: null,
        cancelAtPeriodEnd: true,
        isBillingManaged: true,
        provider: 'stripe' as const,
        pendingPlanName: null,
        pendingPlanEffectiveAt: null,
      },
    });
    mockedService.resumeSubscription.mockResolvedValue(
      apiSub('trialing', { cancelAtPeriodEnd: false })
    );

    await useSubscriptionStore.getState().resumeSubscription();

    expect(mockedService.resumeSubscription).toHaveBeenCalledTimes(1);
    const sub = useSubscriptionStore.getState().subscription;
    expect(sub).not.toBeNull();
    expect(sub!.cancelAtPeriodEnd).toBe(false);
    expect(sub!.status).toBe('trial');
  });

  it('criterion 5: resume never opens a checkout (no second Stripe sub)', async () => {
    mockedService.resumeSubscription.mockResolvedValue(
      apiSub('active', { cancelAtPeriodEnd: false })
    );

    await useSubscriptionStore.getState().resumeSubscription();

    expect(mockedService.createCheckout).not.toHaveBeenCalled();
    expect(mockedService.resumeSubscription).toHaveBeenCalledTimes(1);
  });
});

/**
 * ★ The store-boundary fix — `is_entitled` was fetched, mapped, then DROPPED.
 *
 * `status` is the STRIPE lifecycle column. `bind_transaction` never writes it,
 * so for an Apple-billed row it sits at whatever Stripe last left: 'none' on a
 * household that never used Stripe, 'canceled' on one that did. Both render as
 * "not subscribed", so a paying Apple customer saw a plan picker on the paywall
 * and a "Cancelled" card on the manage screen.
 *
 * The server had already collapsed both providers into one `is_entitled`. The
 * client re-derived "is this subscribed" per screen from a provider-specific
 * column instead — so the defect was per-screen, and walking the app found it
 * one screen at a time. Deriving at the mapper means the NEXT screen inherits
 * the right answer rather than the next bug.
 */
const appleSub = (
  status: ApiStatus,
  isEntitled: boolean,
  opts: {
    periodEnd?: string | null;
    billingInterval?: subscriptionsService.ApiSubscriptionDetail['billingInterval'];
  } = {}
): subscriptionsService.ApiSubscriptionDetail => ({
  ...apiSub(status),
  provider: 'apple' as const,
  isBillingManaged: false,
  isEntitled,
  plan: null,
  billingInterval: opts.billingInterval ?? 'monthly',
  currentPeriodEnd: opts.periodEnd === undefined ? '2026-09-17T00:07:19Z' : opts.periodEnd,
});

describe('★ an entitled Apple row is subscribed, whatever the Stripe column says', () => {
  it("maps status='canceled' + entitled to active (the seeded-demo shape)", async () => {
    primeLoad(appleSub('canceled', true));

    await useSubscriptionStore.getState().load();
    const sub = useSubscriptionStore.getState().subscription;

    expect(sub).not.toBeNull();
    expect(sub!.status).toBe('active');
    expect(isAlreadySubscribed(sub!.status)).toBe(true);
  });

  it("★ maps status='none' + entitled to active, instead of collapsing to null", async () => {
    // The common real-customer path: a brand-new household that subscribed
    // through Apple never touches Stripe, so `status` stays 'none' and the
    // early return used to discard the row entirely — no subscription at all,
    // strictly worse than the wrong card.
    primeLoad(appleSub('none', true));

    await useSubscriptionStore.getState().load();
    const sub = useSubscriptionStore.getState().subscription;

    expect(sub).not.toBeNull();
    expect(sub!.status).toBe('active');
  });

  it('carries the Apple expiry through as renewsAt so dates are not blank', async () => {
    primeLoad(appleSub('canceled', true, { periodEnd: '2026-09-17T00:07:19Z' }));

    await useSubscriptionStore.getState().load();

    expect(useSubscriptionStore.getState().subscription!.renewsAt).toBe('2026-09-17T00:07:19Z');
  });

  it('honours an annual Apple interval rather than flooring to monthly', async () => {
    primeLoad(appleSub('canceled', true, { billingInterval: 'yearly' }));

    await useSubscriptionStore.getState().load();

    expect(useSubscriptionStore.getState().subscription!.billingCycle).toBe('yearly');
  });

  it('★ an Apple row that is NOT entitled still reads as lapsed', async () => {
    // Negative control on the Apple side: the fix must not make every Apple
    // row look subscribed.
    primeLoad(appleSub('canceled', false));

    await useSubscriptionStore.getState().load();
    const sub = useSubscriptionStore.getState().subscription;

    expect(sub!.status).toBe('cancelled');
    expect(isAlreadySubscribed(sub!.status)).toBe(false);
  });

  it("★ an unentitled Apple row with status='none' still maps to null", async () => {
    primeLoad(appleSub('none', false));

    await useSubscriptionStore.getState().load();

    expect(useSubscriptionStore.getState().subscription).toBeNull();
  });
});

describe('★★ STRIPE NEGATIVE CONTROL — identical in every state', () => {
  // The paying population is Stripe. A provider-aware branch that quietly
  // altered the Stripe path would be a far worse defect than the one it fixes,
  // so every state is pinned, not just the interesting ones.
  const cases: Array<[ApiStatus, string | null]> = [
    ['none', null],
    ['trialing', 'trial'],
    ['active', 'active'],
    ['past_due', 'active'],
    ['canceled', 'cancelled'],
  ];

  it.each(cases)('status=%s maps to %s exactly as before', async (status, expected) => {
    primeLoad(apiSub(status));

    await useSubscriptionStore.getState().load();
    const sub = useSubscriptionStore.getState().subscription;

    if (expected === null) {
      expect(sub).toBeNull();
      return;
    }
    expect(sub!.status).toBe(expected);
    expect(sub!.renewsAt).toBe('2026-08-14T00:00:00Z');
  });

  it('a Stripe row is unaffected by isEntitled disagreeing with status', async () => {
    // ★ Proves the new branch is gated on PROVIDER, not on isEntitled alone.
    // If it keyed on entitlement only, this row would flip to 'active'.
    primeLoad({ ...apiSub('canceled'), isEntitled: true });

    await useSubscriptionStore.getState().load();

    expect(useSubscriptionStore.getState().subscription!.status).toBe('cancelled');
  });
});
