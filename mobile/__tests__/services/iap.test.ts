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
  getStorefront: jest.fn(() => Promise.resolve('USA')),
  deepLinkToSubscriptions: jest.fn(() => Promise.resolve()),
  purchaseUpdatedListener: jest.fn(() => ({ remove: jest.fn() })),
  purchaseErrorListener: jest.fn(() => ({ remove: jest.fn() })),
}));

jest.mock('../../src/services/subscriptions', () => ({
  fetchAppleAccountToken: jest.fn(() => Promise.resolve({ appAccountToken: 'tok-uuid' })),
  syncAppleTransaction: jest.fn(() => Promise.resolve({ isEntitled: true, status: 'active' })),
  reportAppleClientError: jest.fn(() => Promise.resolve()),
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
  // ★ D16: `purchase()` now preflights the catalogue, so the happy path needs
  // StoreKit to actually return our SKUs. Default to "the store is healthy";
  // the D16 cases below override this to prove the refusal fires.
  (IAP.fetchProducts as jest.Mock).mockResolvedValue([
    { id: 'com.benmore.househeld.sub.monthly', displayPrice: '$7.99', title: 'Monthly' },
    { id: 'com.benmore.househeld.sub.annual', displayPrice: '$39.99', title: 'Annual' },
  ]);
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

/**
 * ★ D16 / #744 — the catalogue preflight.
 *
 * `fetchProducts` had ZERO callers, and rejection 7's logs are what made that
 * matter: the reviewer tapped twice 55s apart, `POST /apple/account-token/`
 * returned 200 both times, and NO transaction was ever created — `/apple/sync/`
 * was never called and no notification ever arrived.
 *
 * ★ This is not a fix for the purchase itself: openiap's `storeProduct`
 * self-heals an unfetched SKU (`OpenIapModule.swift:2056`). It is a fix for
 * DIAGNOSABILITY — "the store has no products for us" is a configuration fault
 * that needs different copy and a different remedy from every other failure,
 * and before this the two were indistinguishable from the device.
 */
describe('★ D16 — an empty catalogue is refused before any purchase is attempted', () => {
  it('throws products-unavailable and never calls requestPurchase when the catalogue is empty', async () => {
    (IAP.fetchProducts as jest.Mock).mockResolvedValueOnce([]);

    await expect(iap.purchase('monthly')).rejects.toMatchObject({
      code: 'products-unavailable',
    });
    expect(IAP.requestPurchase).not.toHaveBeenCalled();
    // ★ And no token is minted for a purchase that cannot happen.
    expect(subs.fetchAppleAccountToken).not.toHaveBeenCalled();
  });

  it('throws products-unavailable when the catalogue omits THIS plan', async () => {
    // Annual present, monthly missing — a per-product ASC fault, not a total
    // outage, and the one a catalogue-length check would sail straight past.
    (IAP.fetchProducts as jest.Mock).mockResolvedValueOnce([
      { id: 'com.benmore.househeld.sub.annual', displayPrice: '$39.99', title: 'Annual' },
    ]);

    await expect(iap.purchase('monthly')).rejects.toMatchObject({
      code: 'products-unavailable',
    });
    expect(IAP.requestPurchase).not.toHaveBeenCalled();
  });

  it('throws products-unavailable when the fetch itself fails', async () => {
    (IAP.fetchProducts as jest.Mock).mockRejectedValueOnce(new Error('StoreKit unavailable'));

    await expect(iap.purchase('monthly')).rejects.toMatchObject({
      code: 'products-unavailable',
    });
    expect(IAP.requestPurchase).not.toHaveBeenCalled();
  });

  it('proceeds normally when the catalogue contains the plan (the positive control)', async () => {
    await iap.purchase('annual');

    expect(IAP.requestPurchase).toHaveBeenCalledTimes(1);
  });
});

/**
 * ★ D7 — classification is on `error.code`, never on message text.
 *
 * The old `/cancel/i` test against `message` held only because openiap's string
 * happens to read "User cancelled the purchase flow". When the native envelope
 * is lost, expo-iap substitutes the fallback `'Failed to request purchase'`
 * (`errorMapping.ts:280`) and a plain cancel reads as a hard failure. Each case
 * below carries that unhelpful fallback message deliberately, so a regression
 * back to message-matching fails here.
 */
describe('★ D7 — purchase errors classify on code, not on message', () => {
  const withCode = (code: string) =>
    Object.assign(new Error('Failed to request purchase'), { code });

  it.each([
    ['user-cancelled', 'cancelled'],
    ['deferred-payment', 'deferred'],
    ['sku-not-found', 'unavailable'],
    ['not-prepared', 'unavailable'],
    ['network-error', 'error'],
  ])('%s → %s, despite a message that says none of it', (code, expected) => {
    expect(iap.classifyPurchaseError(withCode(code))).toBe(expected);
  });

  it('falls back to the message ONLY when no code survived the bridge', () => {
    expect(iap.classifyPurchaseError(new Error('User cancelled the purchase flow'))).toBe(
      'cancelled'
    );
    expect(iap.classifyPurchaseError(new Error('Failed to request purchase'))).toBe('error');
  });
});

/**
 * ★ D17 — the reporter's contract: it never alters control flow.
 *
 * This is not hypothetical. The first version of `reportPurchaseFailure` was
 * unguarded, and the moment it met an environment without the reporter it threw
 * SYNCHRONOUSLY and replaced the real StoreKit error with a TypeError —
 * destroying exactly the diagnosis it was added to preserve. These cases make
 * that failure happen ON PURPOSE, because a guard that has never failed on
 * purpose is not known to work.
 */
describe('★ D17 — client error reporting is best-effort and never masks the real error', () => {
  it('reports the failure with code, stage and device fields', async () => {
    (IAP.fetchProducts as jest.Mock).mockResolvedValueOnce([]);

    await expect(iap.purchase('monthly')).rejects.toMatchObject({ code: 'products-unavailable' });

    expect(subs.reportAppleClientError).toHaveBeenCalledWith(
      expect.objectContaining({ stage: 'preflight-missing-sku', code: 'products-unavailable' })
    );
  });

  it('★ a reporter that REJECTS does not change the error the caller sees', async () => {
    (subs.reportAppleClientError as jest.Mock).mockRejectedValueOnce(new Error('network down'));
    (IAP.fetchProducts as jest.Mock).mockResolvedValueOnce([]);

    await expect(iap.purchase('monthly')).rejects.toMatchObject({ code: 'products-unavailable' });
  });

  it('★ a reporter that THROWS SYNCHRONOUSLY does not change it either', async () => {
    (subs.reportAppleClientError as jest.Mock).mockImplementationOnce(() => {
      throw new TypeError('reportAppleClientError is not a function');
    });
    (IAP.fetchProducts as jest.Mock).mockResolvedValueOnce([]);

    // Pre-hardening this surfaced the TypeError instead — the real regression.
    await expect(iap.purchase('monthly')).rejects.toMatchObject({ code: 'products-unavailable' });
  });

  it('★ reports a requestPurchase rejection — the blind spot rejection 7 was lost in', async () => {
    (IAP.requestPurchase as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('Failed to request purchase'), { code: 'sku-not-found' })
    );

    await expect(iap.purchase('monthly')).rejects.toMatchObject({ code: 'sku-not-found' });
    expect(subs.reportAppleClientError).toHaveBeenCalledWith(
      expect.objectContaining({ stage: 'request-purchase', code: 'sku-not-found' })
    );
  });
});

/**
 * ★ D17 — SKU and storefront. If candidate (b) is real (`fetchProducts`
 * returning empty), "which product, in which storefront" IS the whole
 * diagnosis, and neither is recoverable after the fact.
 */
describe('★ D17 — the report carries the SKU and the storefront', () => {
  it('names the product that failed and the storefront it failed in', async () => {
    (IAP.fetchProducts as jest.Mock).mockResolvedValueOnce([]);

    await expect(iap.purchase('annual')).rejects.toMatchObject({ code: 'products-unavailable' });

    expect(subs.reportAppleClientError).toHaveBeenCalledWith(
      expect.objectContaining({
        sku: 'com.benmore.househeld.sub.annual',
        storefront: 'USA',
        stage: 'preflight-missing-sku',
      })
    );
  });

  /**
   * ★ The path candidate (b) actually lives on. expo-iap 5.6.0 throws on an
   * empty storefront rather than resolving one (`index.ts:896-901`), so this
   * case is not reachable through the current library — it is pinned anyway,
   * because depending on upstream to normalise it would make us correct only
   * by construction, and the Vega/Onside adapters in the same package do not
   * share that path.
   *
   * ★ `''` must become `null`, not `""`. A row reading `storefront: ""` looks
   * populated and tells us nothing.
   */
  it.each([
    ['', 'empty string'],
    ['   ', 'whitespace'],
  ])('★ a storefront that RESOLVES %p (%s) lands as null, not a blank string', async raw => {
    (IAP.getStorefront as jest.Mock).mockResolvedValueOnce(raw);
    (IAP.fetchProducts as jest.Mock).mockResolvedValueOnce([]);

    await expect(iap.purchase('monthly')).rejects.toMatchObject({
      code: 'products-unavailable',
    });

    const [payload] = (subs.reportAppleClientError as jest.Mock).mock.calls.at(-1);
    expect(payload.storefront).toBeNull();
    expect(payload.storefront).not.toBe('');
  });

  it('★ an unreadable storefront still produces a report — it is a symptom, not a gate', async () => {
    (IAP.getStorefront as jest.Mock).mockRejectedValueOnce(new Error('no storefront'));
    (IAP.fetchProducts as jest.Mock).mockResolvedValueOnce([]);

    await expect(iap.purchase('monthly')).rejects.toMatchObject({ code: 'products-unavailable' });

    expect(subs.reportAppleClientError).toHaveBeenCalledWith(
      expect.objectContaining({ storefront: null, sku: 'com.benmore.househeld.sub.monthly' })
    );
  });
});

/**
 * ★ D19 / RULE 1 — `purchase()` reports what StoreKit actually did.
 *
 * `requestPurchase` RESOLVES whether or not a transaction was created: the
 * native layer returns `nil` when StoreKit declines (the already-subscribed
 * alert), and the JS layer coerces that to a resolved `[]` for subs. The old
 * `purchase()` discarded the value entirely, so "nothing happened" and
 * "purchase succeeded" were the same outcome to every caller — and a refused
 * Apple alert walked straight into a Stripe-worded activation screen.
 */
describe('★ D19 — a resolved promise is not evidence of a purchase', () => {
  it('reports transactionCreated=false when StoreKit resolves with an empty array', async () => {
    (IAP.requestPurchase as jest.Mock).mockResolvedValueOnce([]);

    const attempt = await iap.purchase('monthly');

    expect(attempt.transactionCreated).toBe(false);
    expect(attempt.originalTransactionId).toBeUndefined();
  });

  it('reports transactionCreated=false when StoreKit resolves with null', async () => {
    (IAP.requestPurchase as jest.Mock).mockResolvedValueOnce(null);

    expect((await iap.purchase('monthly')).transactionCreated).toBe(false);
  });

  it('★ a refusal does NOT throw — nothing went wrong, nothing happened', async () => {
    (IAP.requestPurchase as jest.Mock).mockResolvedValueOnce([]);

    // Throwing would push it into the error branch, where it would be
    // classified and surfaced as a failure. It is not a failure.
    await expect(iap.purchase('monthly')).resolves.toEqual({ transactionCreated: false });
  });

  it('★ a refusal IS reported — on device it is indistinguishable from silence', async () => {
    (IAP.requestPurchase as jest.Mock).mockResolvedValueOnce([]);

    await iap.purchase('annual');
    // ★ Reporting is fire-and-forget through a promise chain (storefront
    // lookup → post), so it lands a microtask AFTER purchase() returns. That
    // is the intended design — reporting must never sit in front of the
    // user's next frame — so the test waits for it rather than the code
    // awaiting it.
    await new Promise(resolve => setImmediate(resolve));

    expect(subs.reportAppleClientError).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: 'request-purchase-empty',
        code: 'no-transaction-created',
        sku: 'com.benmore.househeld.sub.annual',
      })
    );
  });

  it('reports transactionCreated=true and the id when a transaction IS created', async () => {
    (IAP.requestPurchase as jest.Mock).mockResolvedValueOnce([
      { transactionId: '2000000123', purchaseToken: 'jws' },
    ]);

    const attempt = await iap.purchase('monthly');

    expect(attempt.transactionCreated).toBe(true);
    expect(attempt.originalTransactionId).toBe('2000000123');
  });

  it('handles a single unwrapped purchase as well as an array', async () => {
    (IAP.requestPurchase as jest.Mock).mockResolvedValueOnce({
      transactionId: '2000000456',
      purchaseToken: 'jws',
    });

    expect(await iap.purchase('monthly')).toEqual({
      transactionCreated: true,
      originalTransactionId: '2000000456',
    });
  });

  it('★ still never asserts entitlement — that remains the server’s answer', async () => {
    (IAP.requestPurchase as jest.Mock).mockResolvedValueOnce([
      { transactionId: '2000000789', purchaseToken: 'jws' },
    ]);

    await iap.purchase('monthly');

    // A created transaction is necessary for success downstream, never
    // sufficient. Nothing here touches the entitlement store.
    expect(useEntitlementStore.getState().isEntitled).toBeNull();
  });
});

/**
 * ★ #773, client half — a 200 is not a delivery.
 *
 * `finishTransaction` is irreversible: Apple stops re-presenting the
 * transaction and never replays it. This code took HTTP 200 as "the server
 * accepted", and the server was returning 200 while binding the series to a
 * DIFFERENT household — so we told Apple we had delivered something the
 * caller never received. The server side is fixed (#776); this is the half
 * that does not depend on the server being right.
 */
describe('★ #773 — never finish a transaction the server did not entitle us by', () => {
  const flushReport = () => new Promise(resolve => setImmediate(resolve));

  it('★ does NOT finish when the server returns 200 without entitling', async () => {
    (subs.syncAppleTransaction as jest.Mock).mockResolvedValueOnce({
      isEntitled: false,
      status: 'canceled',
    });
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);

    await iap.syncPendingPurchases();

    // The irreversible call must NOT have happened. Apple keeps the
    // transaction, the next launch retries it, and the customer keeps a way back.
    expect(IAP.finishTransaction).not.toHaveBeenCalled();
  });

  it('counts it as failed, not delivered', async () => {
    (subs.syncAppleTransaction as jest.Mock).mockResolvedValueOnce({
      isEntitled: false,
      status: 'canceled',
    });
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);

    await expect(iap.syncPendingPurchases()).resolves.toMatchObject({
      delivered: 0,
      failed: 1,
    });
  });

  it('★ reports it — a 200 that binds nothing means a new path exists', async () => {
    (subs.syncAppleTransaction as jest.Mock).mockResolvedValueOnce({
      isEntitled: false,
      status: 'canceled',
    });
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);

    await iap.syncPendingPurchases();
    await flushReport();

    const stages = (subs.reportAppleClientError as jest.Mock).mock.calls.map(([p]) => p.stage);
    expect(stages).toContain('deliver-not-entitled');
  });

  it('★ STILL finishes when the server does entitle — the positive control', async () => {
    // Without this the test above passes for a trivially broken implementation
    // that never finishes anything.
    (subs.syncAppleTransaction as jest.Mock).mockResolvedValueOnce({
      isEntitled: true,
      status: 'active',
    });
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);

    await expect(iap.syncPendingPurchases()).resolves.toMatchObject({ delivered: 1, failed: 0 });
    expect(IAP.finishTransaction).toHaveBeenCalled();
  });
});

/**
 * ★ RECON §5 — the drain becomes measurable.
 *
 * The drain runs on every launch and reported NOWHERE: its only output was
 * `captureException`, which is a no-op shim. So "the queue is empty" and "we
 * could not read the queue" produced identical evidence — an absence — and
 * state 2 cannot be built on a queue whose readability is unknown.
 *
 * These cases pin the three outcomes apart. The one that matters most is the
 * fourth: a queue that HAD items but delivered none must not look like an empty
 * one, because that is the exact conflation §5 is about.
 */
describe('★ RECON §5 — the drain reports which of the three things happened', () => {
  // Reporting is fire-and-forget through a promise chain (storefront lookup →
  // post), so it lands a microtask after the drain returns — by design.
  const flushReport = () => new Promise(resolve => setImmediate(resolve));

  it('an EMPTY queue is reported as drain-empty, with the count', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([]);

    await iap.syncPendingPurchases();
    await flushReport();

    expect(subs.reportAppleClientError).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: 'drain-empty',
        code: 'queue-empty',
        message: 'queue=0 delivered=0 failed=0',
      })
    );
  });

  it('★ a queue we could NOT READ is reported as drain-threw, keeping the real code', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('StoreKit unavailable'), { code: 'not-prepared' })
    );

    await iap.syncPendingPurchases();
    await flushReport();

    // ★ The real error's own code survives into the row. Collapsing it to a
    // generic 'drain failed' would rebuild the blind spot one level up.
    expect(subs.reportAppleClientError).toHaveBeenCalledWith(
      expect.objectContaining({ stage: 'drain-threw', code: 'not-prepared' })
    );
  });

  it('a queue WITH items is reported as drain-delivered, with the counts', async () => {
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);

    await iap.syncPendingPurchases();
    await flushReport();

    expect(subs.reportAppleClientError).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: 'drain-delivered',
        message: 'queue=1 delivered=1 failed=0',
      })
    );
  });

  /**
   * ★ THE CASE THE PR EXISTS FOR. `drain-delivered` names the queue having had
   * items, NOT delivery succeeding — so a queue of 1 that delivered 0 must
   * still be distinguishable from a queue of 0. If these two ever produce the
   * same row, §5 is unanswerable again and the instrument is decorative.
   */
  it('★ items-but-none-delivered is NOT the same row as an empty queue', async () => {
    (subs.syncAppleTransaction as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 409'), {
        response: { data: { code: 'apple_subscription_already_bound', detail: 'Bound.' } },
      })
    );
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);

    await iap.syncPendingPurchases();
    await flushReport();

    const [payload] = (subs.reportAppleClientError as jest.Mock).mock.calls.at(-1);
    expect(payload.message).toBe('queue=1 delivered=0 failed=1');
    // The distinguishing assertion, stated as the thing that must NOT happen.
    expect(payload.message).not.toBe('queue=0 delivered=0 failed=0');
    expect(payload.stage).not.toBe('drain-empty');
  });

  /**
   * ★ D17's contract, re-proven on the new call sites. A guard that has never
   * failed on purpose is not known to work — so make the reporter fail here,
   * where it now runs on the LAUNCH path and a control-flow change would break
   * every cold start rather than one purchase.
   */
  it('★ a reporter that throws synchronously does not change the drain result', async () => {
    (subs.reportAppleClientError as jest.Mock).mockImplementationOnce(() => {
      throw new TypeError('reportAppleClientError is not a function');
    });
    (IAP.getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchaseWithToken]);

    await expect(iap.syncPendingPurchases()).resolves.toMatchObject({ delivered: 1, failed: 0 });
  });

  it('★ a reporter that rejects does not change it either', async () => {
    (subs.reportAppleClientError as jest.Mock).mockRejectedValueOnce(new Error('network down'));
    (IAP.getAvailablePurchases as jest.Mock).mockRejectedValueOnce(new Error('boom'));

    // Still the drain-threw contract: failed:1, never silently 0.
    await expect(iap.syncPendingPurchases()).resolves.toMatchObject({ delivered: 0, failed: 1 });
  });

  it('reports nothing at all on a platform without StoreKit', async () => {
    Platform.OS = 'android';

    await iap.syncPendingPurchases();
    await flushReport();

    expect(subs.reportAppleClientError).not.toHaveBeenCalled();
  });
});

/**
 * ★ The success path becomes visible.
 *
 * Every other outcome of `requestPurchase` wrote a row; a resolve WITH a
 * transaction wrote nothing. That absence was read as "this path never runs",
 * which is how the recon concluded the already-subscribed case always throws —
 * while on device the screen was advancing because StoreKit had handed back the
 * customer's pre-existing transaction. See docs/sweeps/ABSENCE_AS_EVIDENCE.md.
 *
 * The identity is the whole point: `transactionCreated: true` cannot tell a
 * transaction made HERE from one that already existed. Only the id can.
 */
describe('★ the success path reports the transaction identity', () => {
  const flushReport = () => new Promise(resolve => setImmediate(resolve));

  it('reports request-purchase-resolved with both ids', async () => {
    (IAP.requestPurchase as jest.Mock).mockResolvedValueOnce([
      {
        originalTransactionIdentifierIOS: '2000001236861649',
        transactionId: '2000009999',
        purchaseToken: 'jws',
      },
    ]);

    await iap.purchase('monthly');
    await flushReport();

    expect(subs.reportAppleClientError).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: 'request-purchase-resolved',
        code: 'transaction-returned',
        message: 'otid=2000001236861649 txn=2000009999',
        sku: 'com.benmore.househeld.sub.monthly',
      })
    );
  });

  /**
   * ★ THE CORRECTNESS CASE. `originalTransactionIdentifierIOS` is the SERIES id
   * and is what the server stores; `transactionId` changes on every renewal.
   * The field was previously filled from `transactionId`, so comparing it
   * against the server's `apple_original_transaction_id` would silently never
   * match — a check that cannot succeed for the reason it exists.
   */
  it('★ prefers the SERIES id over the per-renewal transaction id', async () => {
    (IAP.requestPurchase as jest.Mock).mockResolvedValueOnce([
      {
        originalTransactionIdentifierIOS: '2000001236861649',
        transactionId: '2000009999',
        purchaseToken: 'jws',
      },
    ]);

    const attempt = await iap.purchase('monthly');

    expect(attempt.originalTransactionId).toBe('2000001236861649');
    expect(attempt.originalTransactionId).not.toBe('2000009999');
  });

  it('falls back to transactionId when StoreKit sends no series id', async () => {
    (IAP.requestPurchase as jest.Mock).mockResolvedValueOnce([
      { transactionId: '2000000123', purchaseToken: 'jws' },
    ]);

    const attempt = await iap.purchase('monthly');

    expect(attempt.originalTransactionId).toBe('2000000123');
  });

  /**
   * ★ The three outcomes must stay distinguishable. If a throw or an empty
   * resolve also emitted `request-purchase-resolved`, the new row would answer
   * nothing — the same conflation the row exists to remove.
   */
  it('★ a THROW does not emit a resolved row', async () => {
    (IAP.requestPurchase as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('User cancelled the purchase flow'), { code: 'user-cancelled' })
    );

    await expect(iap.purchase('monthly')).rejects.toMatchObject({ code: 'user-cancelled' });
    await flushReport();

    const stages = (subs.reportAppleClientError as jest.Mock).mock.calls.map(([p]) => p.stage);
    expect(stages).toContain('request-purchase');
    expect(stages).not.toContain('request-purchase-resolved');
  });

  it('★ an EMPTY resolve does not emit a resolved row', async () => {
    (IAP.requestPurchase as jest.Mock).mockResolvedValueOnce([]);

    await iap.purchase('monthly');
    await flushReport();

    const stages = (subs.reportAppleClientError as jest.Mock).mock.calls.map(([p]) => p.stage);
    expect(stages).toContain('request-purchase-empty');
    expect(stages).not.toContain('request-purchase-resolved');
  });

  it('★ a reporter that throws synchronously does not change the attempt', async () => {
    (subs.reportAppleClientError as jest.Mock).mockImplementationOnce(() => {
      throw new TypeError('reportAppleClientError is not a function');
    });
    (IAP.requestPurchase as jest.Mock).mockResolvedValueOnce([
      { originalTransactionIdentifierIOS: '2000001236861649', purchaseToken: 'jws' },
    ]);

    await expect(iap.purchase('monthly')).resolves.toEqual({
      transactionCreated: true,
      originalTransactionId: '2000001236861649',
    });
  });

  it('★ still never asserts entitlement — the server remains the only answer', async () => {
    (IAP.requestPurchase as jest.Mock).mockResolvedValueOnce([
      { originalTransactionIdentifierIOS: '2000001236861649', purchaseToken: 'jws' },
    ]);

    await iap.purchase('monthly');

    expect(useEntitlementStore.getState().isEntitled).toBeNull();
  });
});
