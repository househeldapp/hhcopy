/**
 * StoreKit purchase flow — the two rules that cost money if broken.
 *
 * 1. ★ The SERVER decides entitlement. A device-local read may trigger a check,
 *    never assert one. (#672, one layer down.)
 * 2. ★ Never finish a transaction the server has not accepted. `finishTransaction`
 *    is irreversible; finishing early means "paid and got nothing" with no replay.
 *
 * Plus the unfinished-transaction queue, which is the mechanism that makes a
 * backgrounded or killed app recoverable.
 */
import { Platform } from 'react-native';

jest.mock('expo-iap', () => ({
  initConnection: jest.fn(() => Promise.resolve(true)),
  fetchProducts: jest.fn(() => Promise.resolve([])),
  requestPurchase: jest.fn(() => Promise.resolve()),
  finishTransaction: jest.fn(() => Promise.resolve()),
  getAvailablePurchases: jest.fn(() => Promise.resolve([])),
  restorePurchases: jest.fn(() => Promise.resolve()),
  deepLinkToSubscriptions: jest.fn(() => Promise.resolve()),
  purchaseUpdatedListener: jest.fn(() => ({ remove: jest.fn() })),
  purchaseErrorListener: jest.fn(() => ({ remove: jest.fn() })),
}));

jest.mock('../../src/services/subscriptions', () => ({
  fetchAppleAccountToken: jest.fn(() => Promise.resolve({ appAccountToken: 'tok-uuid' })),
  syncAppleTransaction: jest.fn(() => Promise.resolve({ isEntitled: true, status: 'active' })),
}));

jest.mock('../../src/services/telemetry', () => ({ captureException: jest.fn() }));

import * as IAP from 'expo-iap';
import * as subs from '../../src/services/subscriptions';
import * as iap from '../../src/services/iap';
import { useEntitlementStore } from '../../src/stores/entitlementStore';

const purchaseWithToken = { purchaseToken: 'signed.jws.transaction', productId: 'p' };

beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'ios';
  useEntitlementStore.getState().reset();
  // Module-level connection/listener state persists between tests, exactly as
  // it does between screens in the app. Tear down so each test starts clean.
  iap.teardownIap();
});

describe('★ rule 1 — the server decides entitlement', () => {
  it('sends only the signed transaction, never a product id or a claim', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);

    await iap.syncPendingPurchases();

    expect(subs.syncAppleTransaction).toHaveBeenCalledWith('signed.jws.transaction');
    expect(subs.syncAppleTransaction).toHaveBeenCalledTimes(1);
    const [arg] = (subs.syncAppleTransaction as jest.Mock).mock.calls[0];
    expect(typeof arg).toBe('string');
  });

  it('does not set entitlement from a local read when the server has not answered', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);
    (subs.syncAppleTransaction as jest.Mock).mockRejectedValueOnce(new Error('offline'));

    await iap.syncPendingPurchases();

    expect(useEntitlementStore.getState().isEntitled).toBeNull();
  });
});

describe('★ rule 2 — never finish before the server accepts', () => {
  it('finishes only after a successful sync', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);

    await iap.syncPendingPurchases();

    expect(subs.syncAppleTransaction).toHaveBeenCalled();
    expect(IAP.finishTransaction).toHaveBeenCalledTimes(1);
  });

  it('★ does NOT finish when the sync fails — the transaction stays replayable', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);
    (subs.syncAppleTransaction as jest.Mock).mockRejectedValueOnce(new Error('500'));

    await iap.syncPendingPurchases();

    expect(IAP.finishTransaction).not.toHaveBeenCalled();
  });

  it('★ does NOT finish a purchase carrying no signed transaction', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([{ productId: 'p' }]);

    await iap.syncPendingPurchases();

    expect(subs.syncAppleTransaction).not.toHaveBeenCalled();
    expect(IAP.finishTransaction).not.toHaveBeenCalled();
  });
});

describe('★ the account-token wiring', () => {
  it('fetches the token and passes it to StoreKit under the `apple` key', async () => {
    await iap.purchase('monthly');

    expect(subs.fetchAppleAccountToken).toHaveBeenCalledTimes(1);
    const [arg] = (IAP.requestPurchase as jest.Mock).mock.calls[0];
    expect(arg.request.apple.appAccountToken).toBe('tok-uuid');
    expect(arg.request.apple.sku).toBe('com.benmore.househeld.sub.monthly');
    // ★ 5.x renamed `ios` → `apple`; the old shape fails at runtime, not compile time.
    expect(arg.request.ios).toBeUndefined();
  });

  it('★ refuses to purchase when the token cannot be fetched', async () => {
    (subs.fetchAppleAccountToken as jest.Mock).mockResolvedValueOnce({ appAccountToken: '' });

    await expect(iap.purchase('monthly')).rejects.toThrow(/try again/i);
    expect(IAP.requestPurchase).not.toHaveBeenCalled();
  });

  it('fetches a fresh token per purchase rather than caching one', async () => {
    await iap.purchase('monthly');
    await iap.purchase('annual');

    expect(subs.fetchAppleAccountToken).toHaveBeenCalledTimes(2);
  });
});

describe('★ the unfinished-transaction queue', () => {
  it('drains every queued transaction on launch', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([
      { purchaseToken: 'a' },
      { purchaseToken: 'b' },
    ]);

    const { delivered, failed } = await iap.syncPendingPurchases();

    expect(delivered).toBe(2);
    expect(failed).toBe(0);
    expect(IAP.finishTransaction).toHaveBeenCalledTimes(2);
  });

  it('★ one failing transaction does not abort the rest of the queue', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([
      { purchaseToken: 'bad' },
      { purchaseToken: 'good' },
    ]);
    (subs.syncAppleTransaction as jest.Mock)
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ isEntitled: true, status: 'active' });

    const { delivered, failed } = await iap.syncPendingPurchases();

    expect(delivered).toBe(1);
    // ★ The rejected one is COUNTED now rather than silently dropped — that
    // count is what lets Restore say "failed" instead of "nothing to restore".
    expect(failed).toBe(1);
    expect(IAP.finishTransaction).toHaveBeenCalledTimes(1);
  });

  it('attaches the transaction listener at init, not at purchase time', async () => {
    await iap.initIap();

    expect(IAP.purchaseUpdatedListener).toHaveBeenCalled();
  });

  it('★ re-attaches the listener after teardown — connected is not enough', async () => {
    await iap.initIap();
    iap.teardownIap();
    (IAP.purchaseUpdatedListener as jest.Mock).mockClear();

    await iap.initIap();

    // Without decoupling listener state from connection state, this returns
    // early and the app sits connected with no listener, silently dropping
    // every incoming transaction. Reachable on any remount of the root layout.
    expect(IAP.purchaseUpdatedListener).toHaveBeenCalledTimes(1);
  });

  it('restore re-drains through the same path', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);

    await iap.restore();

    expect(IAP.restorePurchases).toHaveBeenCalled();
    expect(subs.syncAppleTransaction).toHaveBeenCalledWith('signed.jws.transaction');
  });
});

describe('platform gating', () => {
  it('is inert on Android — the external-links flow stays', async () => {
    Platform.OS = 'android';

    expect(iap.isIapSupported()).toBe(false);
    expect(await iap.syncPendingPurchases()).toEqual({ delivered: 0, failed: 0 });
    expect(await iap.fetchProducts()).toEqual([]);
    await expect(iap.purchase('monthly')).rejects.toThrow(/not available/i);
  });

  // ★ The LAUNCH wiring specifically. app/_layout.tsx now calls
  // initIap().then(syncPendingPurchases) in a root effect, so this runs on
  // every cold start for every user on every platform — not just for someone
  // who opened the purchase screen. Asserting `isIapSupported() === false`
  // above does not prove the launch path is inert; these assert that StoreKit
  // is never actually *reached* on Android.
  it('the launch wiring touches no StoreKit API on Android', async () => {
    Platform.OS = 'android';
    jest.clearAllMocks();

    await iap.initIap();
    await iap.syncPendingPurchases();
    iap.teardownIap();

    expect(IAP.initConnection).not.toHaveBeenCalled();
    expect(IAP.getAvailablePurchases).not.toHaveBeenCalled();
    expect(IAP.purchaseUpdatedListener).not.toHaveBeenCalled();
    expect(IAP.purchaseErrorListener).not.toHaveBeenCalled();
    expect(subs.syncAppleTransaction).not.toHaveBeenCalled();
  });

  // POSITIVE CONTROL — without this, the assertions above would pass just as
  // happily against an initIap() that was broken on every platform.
  //
  // ★ teardownIap() first, because module state persists across tests in this
  // file: initIap() returns early when a listener is already attached. NOT
  // asserting initConnection here for the same reason and it is deliberate
  // behaviour, not a test workaround — teardownIap() removes the listeners but
  // leaves the connection open, which is exactly the asymmetry the listener
  // check in initIap() exists to handle.
  it('the same launch wiring DOES reach StoreKit on iOS', async () => {
    Platform.OS = 'ios';
    iap.teardownIap();
    jest.clearAllMocks();

    await iap.initIap();
    await iap.syncPendingPurchases();

    expect(IAP.purchaseUpdatedListener).toHaveBeenCalled();
    expect(IAP.getAvailablePurchases).toHaveBeenCalled();
  });
});

describe('★ restore() must distinguish "nothing" from "refused"', () => {
  /**
   * ★ The defect this locks out, in the exact shape it shipped in.
   *
   * `restore()` returned a plain number and swallowed every failure, so a
   * server REJECTING a valid purchase and a customer having NOTHING to restore
   * both came back as `0` — and the UI could only render the reassuring
   * message. During the App Review device gate the backend was returning 400 on
   * every sync; a customer tapping Restore would have been told "No previous
   * purchases found" while their paid subscription was being refused.
   *
   * These tests pin the three states apart.
   */

  it('reports restored when the server accepts a queued transaction', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);

    const outcome = await iap.restore();

    expect(outcome).toEqual({ status: 'restored', count: 1 });
  });

  it('reports nothing-to-restore only when the queue is genuinely empty', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([]);

    const outcome = await iap.restore();

    expect(outcome).toEqual({ status: 'nothing-to-restore' });
  });

  it('★ reports FAILED — not nothing-to-restore — when the server rejects', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);
    (subs.syncAppleTransaction as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 400'), {
        response: { status: 400, data: { detail: 'Transaction verification failed' } },
      })
    );

    const outcome = await iap.restore();

    expect(outcome.status).toBe('failed');
    expect(outcome.status).not.toBe('nothing-to-restore');
  });

  it('★ reports FAILED when the drain itself throws', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockRejectedValueOnce(
      new Error('StoreKit unavailable')
    );

    const outcome = await iap.restore();

    expect(outcome.status).toBe('failed');
  });

  /**
   * ★ The three shapes around `AppStore.sync()` failing.
   *
   * `restorePurchases()` is `AppStore.sync()` — the call that prompts for an
   * App Store password. In sandbox it fails routinely and that says NOTHING
   * about whether entitlements are readable: `getAvailablePurchases()` reads
   * `Transaction.currentEntitlements`, which needs no sync.
   *
   * The first version of this function returned `failed` the moment the sync
   * threw, never looking at the queue. That killed a device-gate slot: the
   * prompt failed, Restore reported an error, and the entitlement that was
   * sitting right there was never fetched. The drain is the authority.
   */
  it('★★ sync throws but the drain DELIVERS → restored (the case that did not exist before)', async () => {
    (IAP.restorePurchases as jest.Mock).mockRejectedValueOnce(new Error('sandbox auth failed'));
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);

    const outcome = await iap.restore();

    expect(outcome).toEqual({ status: 'restored', count: 1 });
    // The drain must actually have been attempted — the whole defect was
    // returning before this ran.
    expect(IAP.getAvailablePurchases).toHaveBeenCalled();
  });

  it('★ sync throws and the queue is EMPTY → failed (not nothing-to-restore)', async () => {
    // Honest: we could not CONFIRM there was nothing, so we do not claim it.
    // But we only say so after looking.
    (IAP.restorePurchases as jest.Mock).mockRejectedValueOnce(new Error('sandbox auth failed'));
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([]);

    const outcome = await iap.restore();

    expect(outcome.status).toBe('failed');
    expect(IAP.getAvailablePurchases).toHaveBeenCalled();
  });

  it('★ sync SUCCEEDS and the queue is empty → nothing-to-restore', async () => {
    // The discriminator for the two above: same empty queue, different answer,
    // decided solely by whether the sync threw.
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([]);

    const outcome = await iap.restore();

    expect(outcome).toEqual({ status: 'nothing-to-restore' });
  });

  it('never finishes a transaction the server rejected', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);
    (subs.syncAppleTransaction as jest.Mock).mockRejectedValueOnce(new Error('400'));

    await iap.restore();

    expect(IAP.finishTransaction).not.toHaveBeenCalled();
  });

  it('no-ops on Android rather than reporting a failure', async () => {
    Platform.OS = 'android';

    const outcome = await iap.restore();

    expect(outcome).toEqual({ status: 'nothing-to-restore' });
    expect(IAP.restorePurchases).not.toHaveBeenCalled();
  });
});
