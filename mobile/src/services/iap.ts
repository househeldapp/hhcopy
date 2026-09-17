/**
 * StoreKit purchase flow (design a1, item 5).
 *
 * ★ THE TWO RULES THIS MODULE EXISTS TO ENFORCE. Everything else here is
 * plumbing; these are the parts that cost money or break entitlement.
 *
 * ── Rule 1: the server decides entitlement. Always. ──────────────────────────
 * A device-local `getActiveSubscriptions()` / `currentEntitlements` read may
 * TRIGGER a server check. It may never SET `isEntitled`. Nothing in this file
 * writes to `entitlementStore`; it calls `/subscriptions/apple/sync/` with the
 * signed transaction and lets the SERVER answer.
 *
 * That is the #672 bleed lesson one layer down. In #672 a stale client flag was
 * overridden by a correct server. If the client could assert entitlement here,
 * the server itself would be wrong and no client fix could recover it.
 *
 * ── Rule 2: never finish a transaction the server has not accepted. ──────────
 * `finishTransaction()` is irreversible — it tells Apple "delivered, stop
 * telling me about this". If we finish before the server has bound the
 * subscription, and the bind then fails (offline, 500, app killed), Apple never
 * replays it and the customer has **paid and got nothing** with no way back.
 *
 * So the order is always: purchase → verify server-side → THEN finish. An
 * unfinished transaction is a recoverable state; a prematurely finished one is
 * not.
 *
 * ── The unfinished-transaction queue ─────────────────────────────────────────
 * StoreKit persists any transaction we have not finished and re-delivers it.
 * That covers the cases that actually happen:
 *
 *   • Payment completes while the app is BACKGROUNDED — Apple queues it; the
 *     listener fires when we return, or `syncPendingPurchases()` picks it up.
 *   • The app is KILLED mid-purchase (or crashes, or the user force-quits at the
 *     Face ID prompt) — nothing is lost. On next launch `initIap()` re-attaches
 *     the listener and `syncPendingPurchases()` drains the queue.
 *   • Ask-to-Buy — the parent approves hours later on another device. The
 *     transaction simply arrives whenever it arrives, through the same path.
 *
 * ★ All three converge on ONE code path, deliberately. There is no separate
 * "resume" branch to get wrong: the listener and the launch drain both call
 * `deliverPurchase`, which is idempotent because the server's bind is.
 */
import { Platform } from 'react-native';
import * as IAP from 'expo-iap';
import { captureException } from './telemetry';
import * as subscriptionsService from './subscriptions';
import { useSubscriptionStore } from '../stores/subscriptionStore';

/** Product ids, as configured in App Store Connect. */
export const APPLE_PRODUCT_IDS = {
  monthly: 'com.benmore.househeld.sub.monthly',
  annual: 'com.benmore.househeld.sub.annual',
} as const;

export type ApplePlanKey = keyof typeof APPLE_PRODUCT_IDS;

export interface IapProduct {
  id: string;
  displayPrice: string;
  title: string;
}

/**
 * A purchase carrying the signed transaction we send to the server.
 *
 * ★ `purchaseToken` is expo-iap's name for Apple's `JWSTransaction` — the
 * signed representation. It is the ONLY thing we send: no product id, no
 * boolean, nothing the client could be wrong or lying about.
 */
interface RawPurchase {
  id?: string;
  productId?: string;
  purchaseToken?: string;
  transactionId?: string;
}

let connected = false;
let purchaseSub: { remove: () => void } | undefined;
let errorSub: { remove: () => void } | undefined;

/** iOS-only by construction: Android keeps the external-links flow. */
export const isIapSupported = (): boolean => Platform.OS === 'ios';

/**
 * Deliver one purchase: verify server-side, then — and only then — finish it.
 *
 * ★ Rule 2 lives here. `finishTransaction` is inside the success path and
 * nowhere else. If the sync throws for any reason the transaction stays
 * unfinished, StoreKit keeps it, and the next launch retries it.
 *
 * Returns true when the server accepted it.
 */
async function deliverPurchase(purchase: RawPurchase): Promise<boolean> {
  const signedTransaction = purchase.purchaseToken;
  if (!signedTransaction) {
    // No signed representation means nothing verifiable. Do NOT finish it —
    // leaving it queued is strictly safer than discarding it.
    captureException(new Error('StoreKit purchase carried no signed transaction'), {
      level: 'warning',
      tags: { area: 'iap', step: 'deliver' },
    });
    return false;
  }

  const serverSubscription = await subscriptionsService.syncAppleTransaction(signedTransaction);
  // ★ Entitlement is applied from the SERVER's response, never from a local
  // StoreKit read. See the store action's comment.
  useSubscriptionStore.getState().applyServerSubscription(serverSubscription);

  // Server accepted and bound it. Safe to tell Apple we are done.
  await IAP.finishTransaction({ purchase: purchase as never, isConsumable: false });
  return true;
}

/**
 * Start the connection and attach the transaction listener.
 *
 * ★ Call this at app start, not at purchase time. The listener is what receives
 * a transaction that completed while we were backgrounded or dead; attaching it
 * only when the purchase screen mounts would miss exactly those cases.
 */
export async function initIap(): Promise<void> {
  if (!isIapSupported()) return;

  if (!connected) {
    try {
      await IAP.initConnection();
      connected = true;
    } catch (err) {
      captureException(err, { level: 'warning', tags: { area: 'iap', step: 'init' } });
      return;
    }
  }

  // ★ Listener attachment is checked SEPARATELY from the connection, and that
  // separation is load-bearing. `teardownIap()` removes the listeners but the
  // connection stays open, so an early return on `connected` alone would leave
  // us connected with NO listener — silently dropping every incoming
  // transaction. That is reachable in normal operation: the root layout returns
  // `teardownIap` as its effect cleanup, and React runs mount → cleanup → mount
  // on a remount (and twice in StrictMode during development).
  if (purchaseSub) return;

  purchaseSub = IAP.purchaseUpdatedListener(purchase => {
    void deliverPurchase(purchase as RawPurchase).catch(err => {
      // Swallowed on purpose: the transaction stays unfinished and will be
      // retried by syncPendingPurchases() on the next launch. Surfacing a
      // failure here would be noise the customer cannot act on.
      captureException(err, { level: 'warning', tags: { area: 'iap', step: 'listener' } });
    });
  });

  errorSub = IAP.purchaseErrorListener(err => {
    // A user cancelling is not an error worth reporting.
    const message = String(err?.message ?? err);
    if (/cancel/i.test(message)) return;
    captureException(new Error(`StoreKit purchase error: ${message}`), {
      level: 'warning',
      tags: { area: 'iap', step: 'purchase' },
    });
  });
}

export function teardownIap(): void {
  purchaseSub?.remove();
  errorSub?.remove();
  purchaseSub = undefined;
  errorSub = undefined;
}

/** What a drain actually did. `failed > 0` means a transaction was REJECTED. */
export interface DrainResult {
  delivered: number;
  failed: number;
}

/**
 * The result of a customer-initiated restore, as three distinguishable states.
 *
 * ★ Deliberately not a number. `restore()` used to return `0` both when there
 * was nothing to restore AND when the server rejected a perfectly valid
 * purchase, so the UI could only ever say "No previous purchases found" — the
 * reassuring message — at the exact moment a paying customer was being refused.
 *
 * That is not hypothetical. It is what happened during the App Review device
 * gate: the server was returning 400 on every sync, and the only signal a user
 * would have received was "nothing to restore". The failure that cost a day of
 * diagnosis would have been reported to the customer as normal.
 */
export type RestoreOutcome =
  | { status: 'restored'; count: number }
  | { status: 'nothing-to-restore' }
  | { status: 'failed' };

/**
 * Drain anything StoreKit is still holding. Safe to call repeatedly.
 *
 * ★ Call on launch AND on returning to foreground. This is the backstop for
 * every "the app was not running when it completed" case, and the reason a
 * killed app does not lose a purchase.
 */
export async function syncPendingPurchases(): Promise<DrainResult> {
  if (!isIapSupported()) return { delivered: 0, failed: 0 };
  await initIap();

  let pending: unknown[] = [];
  try {
    // ★ Called with NO options on purpose, and the default is load-bearing —
    // it is not merely "what the library happens to do".
    //
    // expo-iap defaults `onlyIncludeActiveItemsIOS` to TRUE, so this returns
    // only entitlements the customer CURRENTLY holds. That is what makes
    // `restore()`'s `delivered > 0 → 'restored'` truthful: an expired
    // subscription never enters this queue, so we can never report success for
    // one.
    //
    // ★ Passing `onlyIncludeActiveItemsIOS: false` would look like a
    // completeness improvement and would quietly break that. Expired
    // transactions would enter the drain, the server would verify and bind them
    // happily (the signature is valid; only the expiry has passed),
    // `deliverPurchase` would return true, and Restore would tell a customer
    // "Subscription restored." while their entitlement did not change — the
    // exact dishonesty the three-state RestoreOutcome was added to remove,
    // pointed the other way. A lapsed customer must re-subscribe, not restore.
    pending = (await IAP.getAvailablePurchases()) as unknown[];
  } catch (err) {
    captureException(err, { level: 'warning', tags: { area: 'iap', step: 'drain' } });
    // ★ `failed: 1`, not `0`. A drain that threw is NOT "nothing to restore" —
    // see the RestoreOutcome comment below for why conflating them cost a day.
    return { delivered: 0, failed: 1 };
  }

  let delivered = 0;
  let failed = 0;
  for (const p of pending) {
    try {
      if (await deliverPurchase(p as RawPurchase)) delivered += 1;
      else failed += 1;
    } catch (err) {
      // One bad transaction must not abort the rest of the queue.
      failed += 1;
      captureException(err, { level: 'warning', tags: { area: 'iap', step: 'drain-item' } });
    }
  }
  return { delivered, failed };
}

export async function fetchProducts(): Promise<IapProduct[]> {
  if (!isIapSupported()) return [];
  await initIap();
  const raw = (await IAP.fetchProducts({
    skus: Object.values(APPLE_PRODUCT_IDS),
    type: 'subs',
  })) as unknown[];

  return (raw ?? []).map(p => {
    const r = p as { id?: string; productId?: string; displayPrice?: string; title?: string };
    return {
      id: r.id ?? r.productId ?? '',
      displayPrice: r.displayPrice ?? '',
      title: r.title ?? '',
    };
  });
}

/**
 * Buy a subscription.
 *
 * ★ THE ACCOUNT-TOKEN WIRING — the dependency item 3 surfaced and could not
 * close on its own.
 *
 * We fetch the household's `appAccountToken` from the server and hand it to
 * StoreKit. Apple then echoes it on every notification for this subscription
 * series, which is the ONLY way the very first `SUBSCRIBED` notification can be
 * resolved to a household: at that moment `originalTransactionId` is unknown
 * (nothing is bound yet) and a webhook has no authenticated caller.
 *
 * ★ Fetched per purchase, never cached on device. The endpoint is idempotent —
 * it mints once and returns the same value thereafter — so asking is free, and
 * a cached token could go stale against a household that was re-created.
 *
 * ★ If the token fetch fails we do NOT purchase. Taking money we might not be
 * able to attribute is worse than making the customer try again: the
 * notification would land UNMATCHED and entitle nobody until a manual sync.
 *
 * ★ Note the platform key is `apple`, not `ios` — renamed in expo-iap 5.x, and
 * the 3.x shape fails validation at runtime rather than at compile time.
 */
export async function purchase(plan: ApplePlanKey): Promise<void> {
  if (!isIapSupported()) throw new Error('In-app purchase is not available on this platform.');
  await initIap();

  const { appAccountToken } = await subscriptionsService.fetchAppleAccountToken();
  if (!appAccountToken) {
    throw new Error('Could not start the purchase. Please try again.');
  }

  await IAP.requestPurchase({
    request: { apple: { sku: APPLE_PRODUCT_IDS[plan], appAccountToken } },
    type: 'subs',
  } as never);
  // Nothing is returned on purpose: the transaction arrives via the listener,
  // and the SERVER's answer — not this call — is what grants entitlement.
}

/**
 * Restore purchases.
 *
 * ★ Apple sends no notification on a reinstall, because nothing changed on
 * their side. So the client is the only thing that can prompt us — which is
 * precisely why the server still re-verifies every transaction rather than
 * trusting the restore.
 */
export async function restore(): Promise<RestoreOutcome> {
  if (!isIapSupported()) return { status: 'nothing-to-restore' };
  await initIap();
  // ★ Noted, NOT returned on. This is `AppStore.sync()`, and it is the call
  // that makes iOS prompt for an App Store password — which in sandbox fails
  // routinely (a cancelled prompt, a flaky sandbox auth) and means NOTHING
  // about whether entitlements are readable. `getAvailablePurchases()` below
  // reads `Transaction.currentEntitlements`, which needs no sync at all; the
  // sync is a belt-and-braces refresh, not a precondition.
  //
  // ★ This USED to `return {status:'failed'}` here, and that was a regression
  // of my own making. The original code swallowed this error silently and
  // carried on to the drain. The swallow was wrong about what it TOLD the user
  // and right about what it DID next; making it honest, I also made it stop —
  // and turned a routinely-recoverable sandbox hiccup into a hard failure that
  // never even looked at the queue. Honest reporting is not the same as
  // stopping. See docs/sweeps/APPLE_IAP_SANDBOX_ENV_PIN_BUILD.md.
  //
  // ★ And `captureException` here goes NOWHERE. `services/telemetry` is a
  // no-op shim — `@sentry/react-native` was removed for the Apple 3.1.1 / 1.3
  // resubmission and there is no mobile crash visibility at all. So the
  // `RestoreOutcome` returned below is not the *primary* diagnostic, it is the
  // ONLY one. That is precisely why conflating "failed" with
  // "nothing-to-restore" was expensive, and why returning early here destroyed
  // the single signal we have by reporting the wrong terminal state.
  let syncErrored = false;
  try {
    await IAP.restorePurchases();
  } catch (err) {
    syncErrored = true;
    // Kept for the seam, not for the reporting — see the note above.
    captureException(err, { level: 'warning', tags: { area: 'iap', step: 'restore' } });
  }

  const { delivered, failed } = await syncPendingPurchases();
  // ★ The drain is the authority. A sync that threw is irrelevant if the
  // entitlements came back anyway — which is the common sandbox case, and the
  // one that cost a device-gate slot.
  if (delivered > 0) return { status: 'restored', count: delivered };
  // ★ Order matters: a rejection outranks an empty queue. Only a drain that
  // found nothing AND refused nothing — AND was not preceded by a sync we know
  // failed — is genuinely "nothing to restore". `syncErrored` with an empty
  // queue stays `failed` because we could not CONFIRM there was nothing; that
  // is the honest answer, and it is now reached only after actually trying.
  if (failed > 0 || syncErrored) return { status: 'failed' };
  return { status: 'nothing-to-restore' };
}

/**
 * Present Apple's subscription-management sheet.
 *
 * ★ An Apple-billed subscription is cancelled by Apple, not by our cancel
 * endpoint — calling `/subscriptions/cancel/` on an Apple-provider row hits
 * Stripe and raises. This is the affordance that replaces it, and for an
 * Apple-billed household it is the ONLY management route we offer.
 *
 * ★ Uses StoreKit 2's IN-APP sheet (`AppStore.showManageSubscriptions`), not
 * the `deepLinkToSubscriptions` App Store URL, and the difference is a review
 * risk rather than a preference. Apple's subscriptions PAGE only resolves
 * production accounts: a purchase made in the sandbox — which is every
 * TestFlight purchase, and therefore every purchase an App Review reviewer
 * makes — is simply absent from it. A reviewer who bought through the app and
 * tapped this button saw a sheet with no HouseHeld subscription in it, which on
 * an app already rejected four times under 3.1.1 reads as "subscription
 * management is broken". Apple's own guidance is to present the sheet in-app
 * for anything off the App Store.
 *
 * ★ The deep link is kept as a FALLBACK, deliberately. If the sheet throws, a
 * production subscriber would otherwise be left with no management route at
 * all, and for them the App Store page is a fully correct destination. It can
 * only fire where the sheet has already failed, so it cannot make the sandbox
 * case worse than it was before this change.
 *
 * ★ Known cost of that choice, recorded rather than discovered later: the
 * fallback is silent, and with telemetry a no-op shim (see ./telemetry) a
 * systemic failure of the primary sheet would degrade everyone to the old
 * behaviour with nothing to signal it. Accepted because the alternative —
 * surfacing an error on a path that still worked — is worse for the customer.
 */
export async function openManageSubscriptions(): Promise<void> {
  if (!isIapSupported()) return;
  try {
    await IAP.showManageSubscriptionsIOS();
  } catch (err) {
    captureException(err, { level: 'warning', tags: { area: 'iap', step: 'manage-sheet' } });
    // Correct for production accounts; the sandbox gap is pre-existing, not new.
    await IAP.deepLinkToSubscriptions();
  }
}
