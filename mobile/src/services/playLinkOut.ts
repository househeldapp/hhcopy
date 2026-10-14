/**
 * Android link-outs under Play's **external content links** programme.
 *
 * Scope: `docs/sweeps/PLAY_EXTERNALTRANSACTIONS_REPORTING_SCOPE.md`.
 *
 * Every Android link-out to our web checkout must go through Play's billing
 * programme APIs, not `Linking.openURL`. A bare `openURL` to an external
 * payment method is the form Play's policy prohibits — enrolling in the
 * programme does not make it permissible, it replaces it.
 *
 * The sequence, and the order is load-bearing:
 *
 *   1. `isBillingProgramAvailableAndroid` — may we link out at all?
 *   2. `createBillingProgramReportingDetailsAndroid` — mint a one-shot token
 *   3. `POST /subscriptions/android-link-token/` — **await 2xx**
 *   4. `launchExternalLinkAndroid` — leave the app
 *
 * ★ Step 3 completes BEFORE step 4, never in the background. The token is what
 * makes a resulting purchase reportable, and it cannot be minted after the
 * fact: Google's rule is "never cache it, generate a new one each link-out".
 * Launch first and the money can move while the token is still in flight, and
 * if that request then fails there is no way back — our reporting gate keys on
 * the token's existence and nothing would ever attribute the transaction.
 *
 * ★ Every failure is CLOSED, to a text instruction rather than a dead end. The
 * asymmetry that decides it: a blocked purchase is visible, measurable and
 * recoverable (the parent subscribes on the web), while an unreported
 * transaction is silent and permanent. We would not even know it happened.
 *
 * ★ Deliberately NOT part of `iap.ts`. That module is Apple StoreKit and its
 * `isIapSupported()` gate is `Platform.OS === 'ios'` — widening it to cover
 * Android would route Android users into `IAP.requestPurchase`, an Apple path.
 * Separate module, separate predicate.
 */
import { AppState, Platform } from 'react-native';
import * as IAP from 'expo-iap';
import { api } from './api';
import { captureException } from './telemetry';

/**
 * The programme we are enrolled in, as Play names it. Not `external-offer`
 * (EEA), not `billing-choice` (UK/EEA), not `external-payments` (Japan).
 */
const PROGRAM = 'external-content-link' as const;

/**
 * ★ `launch-in-external-browser-or-app`, never `caller-will-launch-link`.
 *
 * Play renders its own Family Link consent screen for supervised accounts on
 * this path, and HouseHeld is child-directed. `caller-will-launch-link` hands
 * the navigation back to us, which would bypass that screen — Google's
 * parental-controls obligation is precisely "do not bypass it".
 */
const LAUNCH_MODE = 'launch-in-external-browser-or-app' as const;

/**
 * Matches the backend's `LINK_TYPE_DIGITAL_CONTENT_OFFER`. The other member,
 * `link-to-app-download`, carries per-install fees and an external-app
 * registration obligation, and cannot be used by apps targeting children.
 */
const LINK_TYPE = 'link-to-digital-content-offer' as const;

/** One retry on the two transient steps. Not a loop — a parent is waiting. */
const RETRY_DELAY_MS = 400;

/**
 * ★ S-40: ONE time limit over all four steps (connect → availability → token →
 * launch), not one per step. Nothing in this module answered to a clock before
 * it, so a Play call that never resolved left the parent on "Opening secure
 * checkout…" with no way to know what had happened. The normal path takes a
 * couple of seconds. This is generous for a slow network and short of the
 * point where a parent gives up.
 *
 * ★ The limit guards steps 1–3 ONLY. Once step 4 (the launch) has been
 * handed to Play, the limit can never fail the attempt; only Play's own answer
 * can (G-PLAY-PAUSE, 2026-10-14). Step 4 resolves only after the parent answers
 * Play's "Leaving HouseHeld" sheet, which is TRANSLUCENT: as it closes, the app
 * is briefly active before the browser takes over. The old rule (wait for the
 * foreground, then expire) fired in that moment, a beat before Play reported
 * the launch, so the parent read "Checkout Not Completed" while the checkout
 * opened. The app returning as Play's sheet closes is the success path.
 *
 * Why this is safe by construction: the last "has it expired?" check and
 * setting `handoffStarted` happen in one synchronous run, right before the
 * launch call. JavaScript is single-threaded, so the limit either fired before
 * that point (the launch is then never started, so no browser opens under the
 * error) or it can only no-op. A limit that runs out while backgrounded during
 * steps 1–3 still takes effect when the app comes back to the foreground.
 */
export const PLAY_LINK_OUT_TIME_LIMIT_MS = 15_000;

export type LinkOutFailure =
  /** Play says the programme is not available for this user or device. */
  | 'unavailable'
  /** The token could not be minted. */
  | 'mint-failed'
  /** The token could not be persisted to our backend. */
  | 'token-not-stored'
  /** Play refused or could not perform the launch. */
  | 'launch-failed'
  /** The steps didn't finish within PLAY_LINK_OUT_TIME_LIMIT_MS. */
  | 'timed-out';

export type LinkOutResult = { ok: true } | { ok: false; reason: LinkOutFailure };

let connectionReady = false;

/**
 * Whether the Android link-out path is usable at all on this build.
 *
 * ★ Separate from `isIapSupported()` by design — see the module docstring. This
 * answers "can we link out under the Play programme", that one answers "can we
 * transact through Apple StoreKit". They are never both true.
 */
export const isPlayLinkOutSupported = (): boolean => Platform.OS === 'android';

/**
 * Open a BillingClient configured for the programme.
 *
 * ★ `enableBillingProgramAndroid` must be passed to `initConnection` itself —
 * the native layer notes it "should be called before initConnection for proper
 * BillingClient configuration" and that setting it later "may have no effect if
 * BillingClient is already initialized". This call is what satisfies that.
 *
 * ★ Called LAZILY from `launchPlayLinkOut`, deliberately NOT at app start —
 * unlike `initIap` on iOS. Two reasons, and the contrast is the point:
 * `initIap` must run at launch because its transaction listener has to catch
 * purchases that completed while the app was backgrounded or dead. Nothing
 * here is asynchronous in that way; a link-out is always user-initiated, so
 * there is nothing to miss. And opening a BillingClient for every Android user
 * who never goes near the subscription screen is cost without benefit.
 *
 * ★ Safe because on Android nothing else opens a BillingClient first —
 * `initIap()` early-returns on `!isIapSupported()`. If that ever changes, this
 * becomes an ordering bug: whoever connects first fixes the programme config,
 * and the warning above is what it costs.
 */
export async function initPlayLinkOut(): Promise<void> {
  if (!isPlayLinkOutSupported() || connectionReady) return;

  try {
    await IAP.initConnection({ enableBillingProgramAndroid: PROGRAM });
    connectionReady = true;
  } catch (err) {
    // Not fatal and not surfaced: with no connection every link-out falls back
    // to the text instruction, which is the correct closed state anyway.
    captureException(err, { level: 'warning', tags: { area: 'play-link-out', step: 'init' } });
  }
}

/** Test seam + teardown symmetry with `iap.ts`. */
export function resetPlayLinkOutConnection(): void {
  connectionReady = false;
}

async function isProgramAvailable(): Promise<boolean> {
  const result = await IAP.isBillingProgramAvailableAndroid(PROGRAM);
  // Only `isAvailable` is meaningful for this programme; `choiceScreenType` and
  // `isExternalLinkAvailable` are populated for BILLING_CHOICE alone.
  return Boolean(result?.isAvailable);
}

async function mintAndStoreToken(): Promise<boolean> {
  const details = await IAP.createBillingProgramReportingDetailsAndroid(PROGRAM);
  const token = details?.externalTransactionToken;
  if (!token) return false;

  // ★ Awaited. The backend must hold the token before the parent can reach a
  // payment form — see the module docstring.
  await api.post('/subscriptions/android-link-token/', { token });
  return true;
}

async function retryOnce<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch {
    await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
    return fn();
  }
}

type Attempt = { expired: boolean; handoffStarted: boolean };

const TIMED_OUT: LinkOutResult = { ok: false, reason: 'timed-out' };

/**
 * Link out to `linkUri` under the programme, minting and persisting a reporting
 * token first.
 *
 * Never throws. Before Play's hand-off it never takes longer than
 * PLAY_LINK_OUT_TIME_LIMIT_MS of foreground time: a caller on a money screen
 * must always get a decision it can render, and the fallback copy is that
 * decision. After the hand-off, Play's own answer is the decision.
 */
export async function launchPlayLinkOut(linkUri: string): Promise<LinkOutResult> {
  const attempt: Attempt = { expired: false, handoffStarted: false };
  const steps = runLinkOut(linkUri, attempt);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let foreground: { remove: () => void } | undefined;
  const limit = new Promise<LinkOutResult>(resolve => {
    const expire = () => {
      // ★ Never once Play has the launch: the result is Play's to give.
      if (attempt.handoffStarted) return;
      attempt.expired = true;
      resolve(TIMED_OUT);
    };
    timer = setTimeout(() => {
      if (AppState.currentState === 'active') {
        expire();
        return;
      }
      foreground = AppState.addEventListener('change', state => {
        if (state === 'active') expire();
      });
    }, PLAY_LINK_OUT_TIME_LIMIT_MS);
  });

  try {
    return await Promise.race([steps, limit]);
  } finally {
    clearTimeout(timer);
    foreground?.remove();
  }
}

/**
 * The four steps. Before each one it checks whether the limit has expired, and
 * stops if so. ★ Above all, it never starts the launch after the parent has
 * been told it failed.
 */
async function runLinkOut(linkUri: string, attempt: Attempt): Promise<LinkOutResult> {
  await initPlayLinkOut();
  if (attempt.expired) return TIMED_OUT;

  try {
    if (!(await isProgramAvailable())) {
      return { ok: false, reason: 'unavailable' };
    }
  } catch (err) {
    // An availability check that errors is not an available programme.
    captureException(err, {
      level: 'warning',
      tags: { area: 'play-link-out', step: 'availability' },
    });
    return { ok: false, reason: 'unavailable' };
  }

  if (attempt.expired) return TIMED_OUT;

  try {
    if (!(await retryOnce(mintAndStoreToken))) {
      return { ok: false, reason: 'mint-failed' };
    }
  } catch (err) {
    // Mint and store share a catch on purpose: from here the only thing that
    // matters is whether the backend holds a token, and it does not.
    captureException(err, { level: 'warning', tags: { area: 'play-link-out', step: 'token' } });
    return { ok: false, reason: 'token-not-stored' };
  }

  if (attempt.expired) return TIMED_OUT;
  // ★ Same synchronous run as the check above: from here the limit can't fail
  // this attempt (see PLAY_LINK_OUT_TIME_LIMIT_MS).
  attempt.handoffStarted = true;

  try {
    // ★ `externalTransactionToken` is deliberately omitted. It is documented as
    // "for a developer-rendered Billing Choice external-link flow"; under
    // external content links the token's destination is OUR backend, which
    // reports it to Play's `externaltransactions` API server-side. Passing a
    // Billing-Choice parameter on a different programme's launch is not a
    // shape Google documents.
    await IAP.launchExternalLinkAndroid({
      billingProgram: PROGRAM,
      launchMode: LAUNCH_MODE,
      linkType: LINK_TYPE,
      linkUri,
    });
    return { ok: true };
  } catch (err) {
    // The stored token is simply never consumed. Harmless: the reporting gate
    // only fires when an invoice arrives, and no purchase happened. It is
    // pruned server-side after 7 days.
    captureException(err, { level: 'warning', tags: { area: 'play-link-out', step: 'launch' } });
    return { ok: false, reason: 'launch-failed' };
  }
}
