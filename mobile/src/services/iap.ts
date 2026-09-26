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
// ★ Already a dependency AND already in ios/Podfile.lock (EXConstants 18.0.13),
// so this is OTA-safe and forces no binary cut. `expo-device` would NOT be —
// it is a new native module and is deliberately not used here.
import Constants from 'expo-constants';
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
  /**
   * ★ The SERIES identity, and a different thing from `transactionId`.
   *
   * `transactionId` changes on every renewal; `originalTransactionIdentifierIOS`
   * is stable for the life of the subscription and is what the server stores as
   * `apple_original_transaction_id`. Comparing the wrong one against a server
   * row silently never matches, which is why this field is read explicitly
   * rather than approximated by `transactionId`.
   */
  originalTransactionIdentifierIOS?: string;
}

let connected = false;
let purchaseSub: { remove: () => void } | undefined;
let errorSub: { remove: () => void } | undefined;

/** iOS-only by construction: Android keeps the external-links flow. */
export const isIapSupported = (): boolean => Platform.OS === 'ios';

/**
 * A server refusal, carried out of `deliverPurchase` instead of being discarded.
 *
 * ★ D3. The server writes real rescue copy for the already-bound case
 * (`apple.py:99-104`) — "sign in to that account, you will not be charged
 * twice" — and until now it reached nobody: the purchase path swallowed it in
 * the listener and the restore path collapsed it to a generic "please try
 * again". The one message written to save this customer was the one message
 * they could never see.
 */
export interface SyncRejection {
  /** The server's machine code, e.g. `apple_subscription_already_bound`. */
  code?: string;
  /** The server's own words. Rendered verbatim — never paraphrased here. */
  message?: string;
}

function syncRejectionFrom(err: unknown): SyncRejection | undefined {
  const data = (err as { response?: { data?: unknown } } | null | undefined)?.response?.data;
  if (data && typeof data === 'object') {
    const { detail, code } = data as { detail?: unknown; code?: unknown };
    return {
      code: typeof code === 'string' ? code : undefined,
      // ★ `response.data.detail`, never `err.message` — AxiosError IS an Error
      // and its `.message` is "Request failed with status code 409". Same trap
      // ERROR_MESSAGE_SWEEP #3 fixed in checkoutGuard.
      message: typeof detail === 'string' && detail.trim() !== '' ? detail : undefined,
    };
  }
  return undefined;
}

/**
 * Purchase-error classification, on `error.code` — never on message text.
 *
 * ★ D7. The old `/cancel/i` test against `error.message` worked only because
 * openiap's current string happens to read "User cancelled the purchase flow".
 * When the native error envelope is absent, `errorMapping.ts:280` substitutes
 * the fallback `'Failed to request purchase'` and a plain cancel reads as a
 * hard failure — a tautology that holds only until upstream rewords. Codes are
 * the contract; the message check survives ONLY as a last resort for adapters
 * that lose the envelope entirely.
 */
export type PurchaseFailureKind = 'cancelled' | 'deferred' | 'unavailable' | 'error';

export function classifyPurchaseError(err: unknown): PurchaseFailureKind {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  if (typeof code === 'string') {
    if (code === 'user-cancelled') return 'cancelled';
    if (code === 'deferred-payment') return 'deferred';
    if (
      code === 'sku-not-found' ||
      code === 'not-prepared' ||
      code === 'products-unavailable' ||
      code === 'purchase-timeout'
    ) {
      return 'unavailable';
    }
    return 'error';
  }
  // Envelope lost. One last look at the text, and only for the cancel case —
  // misreporting a cancel as a failure is the harm this fallback prevents.
  return /cancel/i.test(String((err as Error)?.message ?? err)) ? 'cancelled' : 'error';
}

/**
 * What one purchase attempt actually produced.
 *
 * ★ RULE 1, at the seam. `requestPurchase` RESOLVES whether or not a
 * transaction was created: the native layer returns `nil`
 * (`ExpoIapModule.swift:98,103,108`) and the JS layer coerces that to a
 * resolved `[]` for subs (`expo-iap/src/index.ts:1050`). So "nothing happened"
 * and "purchase succeeded" are the SAME promise outcome.
 *
 * ★ BUT NOT FOR THE ALREADY-SUBSCRIBED CASE, which is what this comment
 * originally claimed and what production disproved. StoreKit reports its
 * "You're currently subscribed to this" alert as `.userCancelled`, so
 * `requestPurchase` THROWS and never reaches the nil return at all. The only
 * two rows `apple_client_errors` has ever held are both
 * `request-purchase` / `user-cancelled`; `request-purchase-empty` has never
 * been written. So `transactionCreated: false` is unreachable on that path and
 * the branch below is dead code for it — see
 * `docs/sweeps/APPLE_STATE_2_RECON.md` §2.
 *
 * The type is still correct and still earns its place (a genuine no-transaction
 * resolve is possible for other refusals). It simply is not the guard the
 * already-subscribed customer needs, and treating it as one is how state 2 came
 * to exit through `case 'cancelled': break`.
 *
 * `purchase()` used to discard that value entirely, which made the two
 * indistinguishable to every caller and is the whole of D19. This type is the
 * fix: the caller is handed what occurred and cannot infer it.
 *
 * ★ `originalTransactionId` is the identity of a transaction created by THIS
 * attempt. It is deliberately NOT sufficient for success on its own — the
 * server still decides entitlement — but it IS necessary: without it, nothing
 * downstream may render a payment-success surface. That is what stops D20's
 * "something was in the drain, therefore they paid" inference from returning.
 */
export interface PurchaseAttempt {
  /** True only when StoreKit created a transaction in this attempt. */
  transactionCreated: boolean;
  /** Identity of that transaction, when there is one. */
  originalTransactionId?: string;
}

/** Thrown by `purchase()` when StoreKit has no products for our SKUs (D16). */
export class AppleProductsUnavailableError extends Error {
  code = 'products-unavailable';
  constructor() {
    super('The App Store did not return our subscription products.');
  }
}

/** Thrown when the pre-sheet phase hangs (D18). */
export class ApplePurchaseTimeoutError extends Error {
  code = 'purchase-timeout';
  constructor() {
    super('Preparing the purchase took too long.');
  }
}

/**
 * ★ D18 / Gate 2. A bound on the PRE-SHEET phase only, and the limit is
 * deliberate rather than a round number picked for comfort.
 *
 * What is bounded: the catalogue preflight and the account-token round-trip —
 * two network calls that happen between the tap and StoreKit, and that have no
 * legitimate reason to take 20 seconds. `api.ts`'s axios timeout is 60s, so
 * before this a stalled token fetch could hold the button for a full minute
 * with nothing on screen. That is the state in the reviewer's screenshot.
 *
 * ★ What is NOT bounded, on purpose: `requestPurchase` itself. A customer may
 * legitimately spend minutes in Apple's sheet — reading it, authenticating,
 * waiting on Ask-to-Buy — and a timeout firing there would reset the UI while a
 * real purchase was still in flight, then contradict it when the transaction
 * arrived. The sheet also cannot hang unboundedly: openiap settles every branch
 * (`.userCancelled` and `.pending` both throw). Bounding the phase that CAN
 * hang, and not the one that is merely slow, is the whole point.
 */
const PRE_SHEET_TIMEOUT_MS = 20_000;

function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ApplePurchaseTimeoutError()), PRE_SHEET_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timer)) as Promise<T>;
}

/**
 * Ship one client-side purchase failure to the server (D17).
 *
 * ★ Called at the StoreKit seam rather than in the screens, because that is
 * where the information actually is and because two screens sharing one
 * reporter cannot drift. Never awaited by callers: reporting must not sit in
 * front of the user's next frame.
 */
function reportPurchaseFailure(err: unknown, stage: string, sku?: string): void {
  // ★ The whole body is guarded, not just the network call. The contract is
  // "never alters control flow", and an unguarded version broke it the first
  // time it met an environment without the reporter: it threw SYNCHRONOUSLY and
  // replaced the real StoreKit error with a TypeError — destroying the very
  // diagnosis it exists to preserve. Reading `Constants.platform` can fail the
  // same way. A reporter that can break the thing it reports on is worse than
  // no reporter, so the guard wraps everything it touches.
  try {
    const e = (err ?? {}) as { code?: unknown; message?: unknown };
    const ios = Constants.platform?.ios;
    // ★ `.catch()`, NOT `void`. `void promise` discards the value without
    // handling rejection, so a reporter that rejects becomes an unhandled
    // rejection — which crashed a test worker outright and would be a redbox in
    // dev. The try/catch above cannot see it either: it is asynchronous.
    // Relying on `reportAppleClientError`'s own internal catch would make this
    // correct only by construction, and the construction is one edit away from
    // changing. Handle it here, where the contract is stated.
    // ★ Storefront is resolved best-effort and NEVER gates the report: an
    // unreachable storefront is itself a symptom, so a failure to read it must
    // still produce a row. `getStorefront` throws on unsupported platforms and
    // on builds without the native method, so it is caught to `null` rather
    // than trusted.
    // ★ Two failure shapes, and BOTH must land as `null`:
    //   • a rejection (what expo-iap 5.6.0 does — it throws on an empty or
    //     non-string value at `index.ts:896-901`), and
    //   • a resolve to '' or whitespace.
    //
    // ★ The second is not reachable in 5.6.0, and is normalised here anyway on
    // purpose. Depending on upstream to do it would make this correct only by
    // construction — the same shape as classifying on message text, one
    // version bump from silently changing. The Vega/Onside adapters in this
    // package do not share that normalisation path.
    //
    // ★ And `|| null`, never `?? null`: `'' ?? null` is `''`. A row reading
    // `storefront: ""` LOOKS populated and answers nothing, which is the
    // selector-that-cannot-distinguish failure this project keeps paying for.
    const storefront: Promise<string | null> = isIapSupported()
      ? (IAP.getStorefront() as Promise<string>).then(
          s => (typeof s === 'string' && s.trim() !== '' ? s.trim() : null),
          () => null
        )
      : Promise.resolve(null);

    storefront
      .then(countryCode =>
        subscriptionsService.reportAppleClientError({
          code: typeof e.code === 'string' ? e.code : undefined,
          message: typeof e.message === 'string' ? e.message.slice(0, 500) : undefined,
          stage,
          // ★ SKU + storefront together are what turn a log line into a
          // diagnosis. If candidate (b) is real — `fetchProducts` returning
          // empty — "which product, in which storefront" IS the whole story,
          // and neither can be recovered after the fact.
          sku: sku ?? null,
          storefront: countryCode,
          deviceModel: ios?.model ?? null,
          osVersion: ios?.systemVersion ?? null,
          // ★ The one field that would have told us in round seven whether compat
          // mode was involved, which is candidate (a) in the submission gate.
          interfaceIdiom:
            Platform.OS === 'ios' ? String(Platform.constants?.interfaceIdiom ?? '') : null,
        })
      )
      .catch(() => {
        // Best-effort, always.
      });
  } catch {
    // Synchronous failures (a missing reporter, an unreadable Constants) land
    // here; asynchronous ones land in the .catch above. Both are non-events.
  }
}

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

  // ★ #773, client half. A 200 IS NOT A DELIVERY.
  //
  // `finishTransaction` is the irreversible step — it tells Apple "delivered,
  // stop re-presenting this", and Apple never replays it. Rule 2 has always
  // said not to finish before the server accepts. What it did not say, because
  // nobody had thought to ask, is what "accepts" means: this code took HTTP 200
  // as the answer.
  //
  // It wasn't. `sync_signed_transaction` resolved a series bound to another
  // household to that household, bound it there, and returned **200** with the
  // caller's own untouched row. The caller was entitled to nothing and we told
  // Apple we had delivered. A customer whose Apple ID was already attached to
  // another HouseHeld account could pay and be left with nothing, permanently.
  //
  // The server side of that is fixed (#776 — it now 409s, which throws here and
  // never reaches this line). This check is the half that does not depend on
  // the server being right: any future 200 that binds nothing to this household
  // stops here instead of burning the transaction.
  //
  // ★ Gated on the SERVER's `isEntitled`, from the response we just received —
  // not on a local StoreKit read, which would be Rule 1 inverted.
  //
  // ★ Failing CLOSED is the safe direction and is why this is a bare boolean
  // rather than something cleverer. If this check is ever wrong, the cost is a
  // transaction left in the queue and re-synced on the next launch — the drain
  // is idempotent because the server's bind is. The cost of being wrong the
  // other way is a customer who paid and has no way back.
  if (!serverSubscription.isEntitled) {
    reportPurchaseFailure(
      {
        code: 'sync-200-not-entitled',
        message: 'server returned 200 but the household is not entitled — not finishing',
      },
      'deliver-not-entitled'
    );
    return false;
  }

  // Server accepted, bound it, and says this household is entitled by it. Safe
  // to tell Apple we are done.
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
    // A user cancelling is not an error worth reporting. Classified on `code`
    // (D7) so this stays correct when the native envelope flattens the message
    // to 'Failed to request purchase'.
    if (classifyPurchaseError(err) === 'cancelled') return;
    captureException(new Error(`StoreKit purchase error: ${String(err?.message ?? err)}`), {
      level: 'warning',
      tags: { area: 'iap', step: 'purchase' },
    });
    // ★ D17. The listener sees failures the promise never surfaces (a
    // transaction that fails while backgrounded, an Ask-to-Buy denial), so it
    // reports too. The server dedupes; missing an error costs more than a
    // duplicate row.
    reportPurchaseFailure(err, 'error-listener');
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
  /**
   * ★ D3. The LAST server refusal seen while draining, so a caller can render
   * the server's own copy instead of a generic retry line.
   *
   * ★ Why the drain can see a 409 at all, given the listener usually gets there
   * first: `deliverPurchase` finishes a transaction ONLY on success. A refused
   * one therefore stays unfinished, stays in `getAvailablePurchases()`, and is
   * re-presented here — where we can attribute it to a caller and a screen.
   */
  lastError?: SyncRejection;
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
  // ★ D3: `failed` now carries WHY, when the server said why. Without this the
  // already-bound customer gets "please try again" forever — advice that cannot
  // work, for a situation that has a real remedy.
  | { status: 'failed'; code?: string; message?: string }
  | { status: 'nothing-to-restore' };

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
    // ★ RECON §5. This line is why the drain was unmeasurable: `captureException`
    // is a NO-OP shim (see ./telemetry), so until now a drain that threw wrote
    // nowhere at all. That made "the queue is empty" and "we could not read the
    // queue" the same observation from the outside — and the whole of §5 is the
    // cost of not being able to tell them apart. The error is passed through
    // unwrapped so its real `code`/`message` survive into the row.
    reportPurchaseFailure(err, 'drain-threw');
    // ★ `failed: 1`, not `0`. A drain that threw is NOT "nothing to restore" —
    // see the RestoreOutcome comment below for why conflating them cost a day.
    return { delivered: 0, failed: 1 };
  }

  let delivered = 0;
  let failed = 0;
  let lastError: SyncRejection | undefined;
  for (const p of pending) {
    try {
      if (await deliverPurchase(p as RawPurchase)) delivered += 1;
      else failed += 1;
    } catch (err) {
      // One bad transaction must not abort the rest of the queue.
      failed += 1;
      // ★ Capture, do not re-throw. The loop's behaviour is unchanged; only its
      // REPORTING improves. That distinction is the `restore()` lesson: honest
      // reporting and not-stopping are independent properties, and conflating
      // them once turned a recoverable hiccup into a hard failure.
      lastError = syncRejectionFrom(err) ?? lastError;
      captureException(err, { level: 'warning', tags: { area: 'iap', step: 'drain-item' } });
    }
  }

  // ★ RECON §5, the measurement this PR exists for. The drain runs on EVERY
  // launch (`app/_layout.tsx:113`), so this is the only instrument that can
  // answer the question state 2 is blocked on: does `getAvailablePurchases()`
  // return anything at all for an Apple ID that StoreKit says is "currently
  // subscribed"? Today the demo household has an empty
  // `apple_original_transaction_id`, a ten-day-stale `updated_at` and zero
  // binding conflicts, which is consistent with BOTH an empty queue and a
  // silent read failure. One row per drain settles it.
  //
  // ★ Reported unconditionally — no once-per-process suppression, on purpose.
  // A suppressor would make a MISSING row ambiguous, and an ambiguous absence
  // is the exact disease this instrument is being built to cure. The cost is
  // volume (~1–3 rows per session); iOS is pre-release so that is negligible
  // today, and it is called out in the PR for revisit before public launch.
  //
  // ★ `drain-delivered` means "the queue had items", NOT "delivery succeeded" —
  // the counts in `message` are what distinguish those. Do NOT filter on the
  // stage name alone and read success into it; that is the
  // selector-that-cannot-distinguish trap this table keeps paying for.
  reportPurchaseFailure(
    {
      code: pending.length === 0 ? 'queue-empty' : 'queue-drained',
      message: `queue=${pending.length} delivered=${delivered} failed=${failed}`,
    },
    pending.length === 0 ? 'drain-empty' : 'drain-delivered'
  );

  return { delivered, failed, lastError };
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
export async function purchase(plan: ApplePlanKey): Promise<PurchaseAttempt> {
  if (!isIapSupported()) throw new Error('In-app purchase is not available on this platform.');
  await initIap();

  // ★ D16 / #744. `fetchProducts` had ZERO callers, and the App Review logs for
  // rejection 7 are what made that matter: the reviewer tapped twice, 55s apart,
  // `POST /apple/account-token/` returned 200 both times, and no transaction was
  // ever created — `/apple/sync/` was never called and no notification ever
  // arrived. Whatever StoreKit did, it produced nothing.
  //
  // `storeProduct` does self-heal an unfetched SKU (`OpenIapModule.swift:2056`),
  // so this is NOT about making the purchase work. It is about being able to
  // tell "the store has no products for us" apart from every other silent
  // failure — one is a configuration fault we must report differently, and
  // before this the two were indistinguishable from the device.
  let products: IapProduct[] = [];
  try {
    products = await withTimeout(fetchProducts());
  } catch (err) {
    captureException(err, { level: 'warning', tags: { area: 'iap', step: 'preflight' } });
    reportPurchaseFailure(err, 'preflight', APPLE_PRODUCT_IDS[plan]);
    // A timeout is a distinct diagnosis from an empty catalogue — keep it.
    if (err instanceof ApplePurchaseTimeoutError) throw err;
    throw new AppleProductsUnavailableError();
  }
  if (!products.some(p => p.id === APPLE_PRODUCT_IDS[plan])) {
    const unavailable = new AppleProductsUnavailableError();
    reportPurchaseFailure(unavailable, 'preflight-missing-sku', APPLE_PRODUCT_IDS[plan]);
    throw unavailable;
  }

  let appAccountToken: string;
  try {
    ({ appAccountToken } = await withTimeout(subscriptionsService.fetchAppleAccountToken()));
  } catch (err) {
    reportPurchaseFailure(err, 'account-token', APPLE_PRODUCT_IDS[plan]);
    throw err;
  }
  if (!appAccountToken) {
    throw new Error('Could not start the purchase. Please try again.');
  }

  let raw: unknown;
  try {
    raw = await IAP.requestPurchase({
      request: { apple: { sku: APPLE_PRODUCT_IDS[plan], appAccountToken } },
      type: 'subs',
    } as never);
  } catch (err) {
    // ★ The blind spot rejection 7 was lost in. Report, then rethrow unchanged —
    // reporting must not alter what the caller sees.
    reportPurchaseFailure(err, 'request-purchase', APPLE_PRODUCT_IDS[plan]);
    throw err;
  }

  // ★ D19. The return value is now READ rather than discarded. `subs` resolve
  // as an array (possibly empty); a single purchase may arrive unwrapped.
  const created = (Array.isArray(raw) ? raw : raw ? [raw] : []) as RawPurchase[];
  const first = created[0];
  if (!first) {
    // StoreKit declined to create a transaction and told the customer why in
    // its own alert (already-subscribed, ineligible, dismissed at the system
    // level). This is NOT an error — nothing went wrong and nothing happened —
    // so it must not throw. It is reported, because on device it is
    // indistinguishable from a silent failure without a server-side record.
    reportPurchaseFailure(
      { code: 'no-transaction-created', message: 'requestPurchase resolved without a transaction' },
      'request-purchase-empty',
      APPLE_PRODUCT_IDS[plan]
    );
    return { transactionCreated: false };
  }

  // ★ THE LAST BLIND SPOT IN THIS FUNCTION, and the reason it existed.
  //
  // Every other outcome of `requestPurchase` writes a row: a throw reports
  // `request-purchase`, an empty resolve reports `request-purchase-empty`. A
  // resolve WITH a transaction reported nothing at all — so the single most
  // consequential outcome was the one with no evidence behind it.
  //
  // That absence was then read as "this path never runs", and it is how
  // APPLE_STATE_2_RECON §2 concluded the already-subscribed case always throws
  // and terminates at `case 'cancelled': break`. On device the screen advanced
  // anyway, because StoreKit had resolved with a transaction and no row was
  // written to say so. See docs/sweeps/ABSENCE_AS_EVIDENCE.md.
  //
  // ★ What this row is FOR: deciding whether the returned transaction was
  // created by THIS attempt or is the customer's pre-existing subscription
  // handed back. `transactionCreated: true` cannot tell those apart — it means
  // "a transaction came back", which D20a mistook for "a transaction was made
  // here". Only the identity can settle it, so the identity is what we record.
  const originalTransactionId =
    first.originalTransactionIdentifierIOS ?? first.transactionId ?? first.id;
  reportPurchaseFailure(
    {
      code: 'transaction-returned',
      // ★ Both ids, because they answer different questions and are routinely
      // confused: `otid` is the SERIES (stable across renewals, comparable to
      // the server's `apple_original_transaction_id`) and `txn` is THIS
      // transaction. A pre-existing subscription handed back shows an `otid`
      // that already exists server-side.
      message: `otid=${originalTransactionId ?? 'none'} txn=${first.transactionId ?? first.id ?? 'none'}`,
    },
    'request-purchase-resolved',
    APPLE_PRODUCT_IDS[plan]
  );

  // ★ Still no entitlement claim here, and that is RULE 1: a transaction
  // existing is not the same as this household being entitled to anything. The
  // transaction goes to the server (listener or drain) and the SERVER answers.
  //
  // ★ `originalTransactionIdentifierIOS` FIRST, and the order is the fix rather
  // than a preference: this field is named `originalTransactionId` and was
  // being filled from `transactionId`, which is a different value on every
  // renewal. Anything comparing it against the server's stored series id would
  // have silently never matched.
  return {
    transactionCreated: true,
    originalTransactionId,
  };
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

  const { delivered, failed, lastError } = await syncPendingPurchases();
  // ★ The drain is the authority. A sync that threw is irrelevant if the
  // entitlements came back anyway — which is the common sandbox case, and the
  // one that cost a device-gate slot.
  if (delivered > 0) return { status: 'restored', count: delivered };
  if (failed > 0 && lastError?.message) {
    return { status: 'failed', code: lastError.code, message: lastError.message };
  }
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
