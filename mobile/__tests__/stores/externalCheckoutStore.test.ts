/**
 * External-checkout return coordinator — Path A criteria 5 (idempotency),
 * plus the outcome semantics criteria 3/4 build on
 * (docs/sweeps/PATH_A_RETURN_HANDOFF_RECON.md).
 *
 *   - deep link and AppState foreground can fire in either order, or both:
 *     exactly one handler settles, never a double poll / double outcome,
 *   - a foreground result never clobbers a deep-link result,
 *   - a deep link upgrades a foreground 'abandoned' verdict (its single
 *     check can race the webhook) — but never the reverse,
 *   - foreground with no active checkout is a no-op (cold app foregrounds
 *     must not trigger anything).
 */
import { useExternalCheckoutStore } from '../../src/stores/externalCheckoutStore';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';

const mockPoll = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  useExternalCheckoutStore.getState().reset();
  useSubscriptionStore.setState({
    pollUntilEntitled: mockPoll as never,
  });
});

const store = () => useExternalCheckoutStore.getState();

describe('externalCheckoutStore idempotency (criterion 5)', () => {
  it('deep-link success polls once and settles success', async () => {
    mockPoll.mockResolvedValue(true);
    store().begin('setup');
    await store().handleDeepLinkReturn('setup', 'success');

    expect(mockPoll).toHaveBeenCalledTimes(1);
    expect(store().phase).toBe('done');
    expect(store().outcome).toBe('success');
    expect(store().source).toBe('deeplink');
  });

  it('duplicate deep links produce exactly one poll and one settle', async () => {
    mockPoll.mockResolvedValue(true);
    store().begin('setup');
    await Promise.all([
      store().handleDeepLinkReturn('setup', 'success'),
      store().handleDeepLinkReturn('setup', 'success'),
    ]);
    await store().handleDeepLinkReturn('setup', 'success'); // late third arrival

    expect(mockPoll).toHaveBeenCalledTimes(1);
    expect(store().outcome).toBe('success');
  });

  it('foreground after a deep link has claimed the return is a no-op', async () => {
    mockPoll.mockResolvedValue(true);
    store().begin('setup');
    await store().handleDeepLinkReturn('setup', 'success');
    await store().handleForegroundReturn();

    expect(mockPoll).toHaveBeenCalledTimes(1);
    expect(store().source).toBe('deeplink');
  });

  it('a deep link arriving while the foreground check is in flight wins; the stale result is discarded', async () => {
    // Foreground's single check hangs; deep link arrives mid-flight.
    let resolveForegroundPoll: (v: boolean) => void = () => {};
    mockPoll
      .mockImplementationOnce(() => new Promise<boolean>(res => (resolveForegroundPoll = res)))
      .mockResolvedValueOnce(true);

    store().begin('resubscribe');
    const foreground = store().handleForegroundReturn();
    const deeplink = store().handleDeepLinkReturn('resubscribe', 'success');
    resolveForegroundPoll(false); // stale "not entitled" lands late
    await Promise.all([foreground, deeplink]);

    expect(store().source).toBe('deeplink');
    expect(store().outcome).toBe('success'); // never clobbered to 'abandoned'
  });

  it("a deep link upgrades a foreground 'abandoned' verdict (webhook race)", async () => {
    mockPoll.mockResolvedValueOnce(false); // foreground check: webhook not landed yet
    store().begin('setup');
    await store().handleForegroundReturn();
    expect(store().outcome).toBe('abandoned');

    mockPoll.mockResolvedValueOnce(true); // deep link's real poll
    await store().handleDeepLinkReturn('setup', 'success');
    expect(store().outcome).toBe('success');
    expect(store().source).toBe('deeplink');
  });

  it('an authoritative settle is final — foreground never re-opens it, cancel deep link is not overridden', async () => {
    store().begin('setup');
    await store().handleDeepLinkReturn('setup', 'cancel');
    expect(store().outcome).toBe('cancel');
    expect(mockPoll).not.toHaveBeenCalled(); // cancel needs no poll

    await store().handleForegroundReturn();
    expect(store().outcome).toBe('cancel');
    expect(mockPoll).not.toHaveBeenCalled();
  });

  it('foreground with no active checkout is a no-op (ordinary app foregrounds)', async () => {
    await store().handleForegroundReturn();
    expect(store().phase).toBe('idle');
    expect(mockPoll).not.toHaveBeenCalled();
  });

  it('cold-start deep link works with no begin() — flow comes from the URL (criterion 8d)', async () => {
    mockPoll.mockResolvedValue(false); // webhook lag → success_pending
    await store().handleDeepLinkReturn('resubscribe', 'success');

    expect(store().flow).toBe('resubscribe');
    expect(store().outcome).toBe('success_pending');
  });
});
