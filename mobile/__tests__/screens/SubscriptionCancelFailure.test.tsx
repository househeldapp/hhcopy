/**
 * D1 — cancel-subscription fire-and-forget
 * (docs/sweeps/GROUP_D_PROD_READINESS_RECON.md §B1).
 *
 * handleCancelConfirm called cancelSubscription() without awaiting it. The
 * store method has no catch and throws on failure, so a failed cancel was an
 * unhandled rejection: the confirm dialog closed, no error surfaced, the card
 * kept showing "Renews {date}" + Cancel — and Stripe kept billing. The resume
 * path directly below it already does this right (await + apiErrorAlert +
 * in-flight guard); cancel must mirror it.
 *
 *   criterion 1: a FAILED cancel surfaces an error to the user (apiErrorAlert
 *                with the rejection) instead of vanishing
 *   criterion 2: a failed cancel leaves the card in its pre-cancel state —
 *                Cancel Subscription still offered, no pending-cancel copy
 *   criterion 3: the success path is UNCHANGED — confirm → service call →
 *                pending-cancel card (already pinned by
 *                SubscriptionTrialCancel.test.tsx criteria 1/3/4)
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
}));

jest.mock('../../src/services/subscriptions', () => ({
  __esModule: true,
  listPlans: jest.fn(),
  getMySubscription: jest.fn(),
  listTransactions: jest.fn(),
  cancelSubscription: jest.fn(),
  createCheckout: jest.fn(),
}));

jest.mock('../../src/utils/apiErrorAlert', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/utils/apiErrorAlert'),
  apiErrorAlert: jest.fn(),
}));

import SubscriptionScreen from '../../app/(admin)/subscription/index';
import * as subscriptionsService from '../../src/services/subscriptions';
import { apiErrorAlert } from '../../src/utils/apiErrorAlert';
import { useSubscriptionStore } from '../../src/stores';

const apiPlan = {
  id: 'plan-m',
  stripePriceId: 'price_123',
  name: 'Monthly',
  description: '',
  amountCents: 799,
  currency: 'usd',
  interval: 'monthly' as const,
  features: ['All features'],
  isRecommended: false,
};

const activeSub = {
  id: 'sub-1',
  plan: apiPlan,
  billingInterval: apiPlan.interval,
  pendingPlan: null,
  pendingPlanEffectiveAt: null,
  status: 'active' as const,
  isEntitled: true,
  startedAt: '2026-07-14T00:00:00Z',
  trialEndsAt: null,
  currentPeriodStart: '2026-07-14T00:00:00Z',
  currentPeriodEnd: '2026-08-14T00:00:00Z',
  cancelAtPeriodEnd: false,
  isBillingManaged: true,
  provider: 'stripe' as const,
  consentRecorded: false,
  canceledAt: null,
};

const mockedService = subscriptionsService as jest.Mocked<typeof subscriptionsService>;

beforeEach(() => {
  jest.clearAllMocks();
  useSubscriptionStore.setState({
    subscription: null,
    plans: [],
    transactions: [],
    loading: false,
    stripePriceIdByPlanId: {},
  });
  mockedService.listPlans.mockResolvedValue([apiPlan]);
  mockedService.getMySubscription.mockResolvedValue(activeSub);
  mockedService.listTransactions.mockResolvedValue([]);
});

async function confirmCancel() {
  render(<SubscriptionScreen />);
  fireEvent.press(await screen.findByText('Cancel Subscription'));
  // "Cancel" is the dialog's confirm label.
  fireEvent.press(screen.getByText('Cancel'));
}

describe('cancel-subscription failure surfacing', () => {
  it('criterion 1: a failed cancel surfaces an error via apiErrorAlert', async () => {
    const rejection = Object.assign(new Error('Request failed with status code 500'), {
      response: { status: 500 },
    });
    mockedService.cancelSubscription.mockRejectedValue(rejection);

    await confirmCancel();

    await waitFor(() => expect(apiErrorAlert).toHaveBeenCalledTimes(1));
    expect(apiErrorAlert).toHaveBeenCalledWith(rejection, expect.stringMatching(/cancel/i));
  });

  it('criterion 2: a failed cancel leaves the pre-cancel card intact', async () => {
    mockedService.cancelSubscription.mockRejectedValue(
      Object.assign(new Error('Network Error'), { response: undefined })
    );

    await confirmCancel();
    await waitFor(() => expect(mockedService.cancelSubscription).toHaveBeenCalledTimes(1));

    // The subscription is still live server-side; the card must still say so
    // and still offer Cancel — no optimistic pending-cancel flip.
    expect(await screen.findByText(/Renews Aug 14, 2026/)).toBeTruthy();
    expect(screen.getByText('Cancel Subscription')).toBeTruthy();
    expect(screen.queryByText(/Cancels Aug 14, 2026/)).toBeNull();
  });
});
