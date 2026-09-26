# RECON — state 2 is never entered: the already-subscribed exit is a `break`

**Status:** READ-ONLY. No code changed, nothing submitted, no OTA. Risk tier of any
follow-on build: **2** (payments/entitlement).
**Date:** 2026-09-26
**Subject:** PR3 (#766, `8caa01c`) shipped the four-state matrix. Run B was re-run on
build `ee76a027` and state 2 still did not behave. This traces why.
**Method:** production `apple_client_errors` / `household_subscriptions` on
`househeld-prod-api` (read-only shell), EAS build + update metadata, and the
shipped source at `8caa01cc`.

**Controls, fired before any finding below was read:**

| Control | Result |
|---|---|
| `apple_client_errors` reachable and written by a shipped binary | **2 rows present** ✅ — the reporter, endpoint and query all work, so "no row of shape X" is a real absence |
| `checkout_handoffs` query returns rows when they exist | **all-time 2, Sep-25 window 0** ✅ — the filter is not empty-by-construction |
| `household_subscriptions` row for demo household populated | **row exists**, `provider=apple`, token set ✅ |
| `apple_notifications` / `apple_binding_conflicts` | **0 all-time, NO positive control** ⚠️ — see §5. Treat as "never observed", not "proven never happened" |

---

> ## ⚠️ CORRECTION — 2026-09-26, after the device gate
>
> **§2 and §3 below are WRONG in a specific way, and §5's inference is wrong
> outright. §1 and §4's method stand. Read this box before the body.**
>
> **§2 said** the already-subscribed case *always* throws `user-cancelled`, so
> `transactionCreated: false` is unreachable and the exit is `case 'cancelled':
> break`. **§3 predicted** that nothing happens on device.
>
> **On device the screen advances to "Activating your subscription…".** StoreKit
> also **resolves with the customer's PRE-EXISTING transaction**, so
> `transactionCreated` is `true` and `setStep('activating')` runs. Both
> behaviours are real; the throw is one of two outcomes, not the only one.
>
> **Why the recon got it wrong:** `purchase()` had no success-path reporting. A
> throw wrote a row, an empty resolve wrote a row, a resolve *with* a transaction
> wrote nothing. Two `user-cancelled` rows and no others were read as "no other
> path runs" — an absence produced by a missing instrument, not by StoreKit. See
> `ABSENCE_AS_EVIDENCE.md`.
>
> **§5 is also answered and was wrong.** The drain instrument returned
> `drain-delivered queue=1 delivered=1 failed=0` on every launch: the queue was
> never empty and the read never failed.
>
> **What actually causes the "Payment Received" loop:** `assn.py:575-580` hands
> `bind_transaction` the household the series is *already* bound to, so its
> collision check compares a value against itself and the 409 can never fire.
> The client reads 200 as delivery and calls `finishTransaction`. Filed as
> **#773** — a money bug, not a UI bug.
>
> **D20a's premise is false.** `transactionCreated: true` means "a transaction
> came back", not "a transaction was created by this attempt".

## Verdict

| Q (the live question) | Answer | § |
|---|---|---|
| Is the D20a rule gating this path at all? | **Yes — and the branch it gates never executes.** | §1–2 |
| What sets `transactionCreated`? | Only `purchase()`'s return. On this path `purchase()` **throws first**, so nothing sets it. | §2 |
| Does the already-subscribed exit route to state 2 as designed? | **No. It routes to `case 'cancelled': break` — the app does nothing at all.** | §3 |
| Does "Payment Received" still reproduce on the PR3 build? | **Not supported by any server record, and unreachable via the Apple path.** Needs device confirmation. | §4 |

The fix is sound code sitting on a false premise. D19 was derived by reading
`expo-iap`, not from device evidence — and now that D17 reporting is live, the device
contradicts it.

---

## 1. What production actually recorded

`apple_client_errors` holds **exactly two rows, all-time**:

```
22:49:32Z Sep 25   request-purchase | user-cancelled | sku=…sub.monthly | sf=NGA | idiom=phone | hh=f2a6f171
19:42:33Z Sep 25   request-purchase | user-cancelled | sku=…sub.monthly | sf=NGA | idiom=phone | hh=f2a6f171
```

Build `ee76a027` (PR3, commit `8caa01cc`) finished **20:43:28Z**. The 22:49 row is
therefore the PR3 run — this is the re-run of Run B.

Two things it is **not**:

- not `stage = request-purchase-empty`
- not `code = no-transaction-created`

Those are the strings `iap.ts:602-606` emits on the `!first` branch. Neither has ever
been written.

---

## 2. `requestPurchase` throws. It does not resolve with `[]`.

D19's premise, stated at `iap.ts:153-172`:

> `requestPurchase` RESOLVES whether or not a transaction was created: when StoreKit
> declines to create one — the already-subscribed alert is the case we hit on device —
> the native layer returns `nil` and the JS layer coerces that to a resolved `[]`.

**The reading of the library is correct. The device just never takes that path.**

Verified in the vendored source:

- `expo-iap/ios/ExpoIapModule.swift:98,103,108` — three `return nil` sites inside
  `AsyncFunction("requestPurchase")` (the comment in `iap.ts` cites `96`; actual is
  `98` — immaterial, but the citation has drifted).
- `expo-iap/src/index.ts:1042-1050` — `return canonical === 'subs' ? [] : null`
  is reached **only when `purchase` is falsy**. A non-nil native result is returned
  as-is.

Both are accurate. But StoreKit reports the "You're currently subscribed to this"
alert as `.userCancelled`, so control never reaches the nil return — it leaves
through `invokeNativeWithPurchaseError`, which **throws**. `purchase()` catches at
`iap.ts:585`, reports (that is our 22:49 row), and rethrows at `iap.ts:589`.

Consequence:

> `PurchaseAttempt.transactionCreated: false` — the entire reason the type exists —
> is **unreachable for state 2**. `iap.ts:596-607` is dead code on this path, and the
> "No Purchase Was Made" screen (`subscribe.tsx:603-635`) has never rendered and
> cannot render here.

This is the house pattern, one turn deeper than D19 caught it: **a check that cannot
fail for the reason it exists.** D19 correctly identified that "nothing happened" and
"purchase succeeded" were indistinguishable on the promise's *resolve*. It did not
establish that this case resolves at all.

---

## 3. Where the already-subscribed customer actually lands

`subscribe.tsx:281-285`:

```ts
} catch (err) {
  switch (classifyPurchaseError(err)) {
    case 'cancelled':
      // Not an error. Leave the customer exactly where they were.
      break;
```

`classifyPurchaseError` maps `code === 'user-cancelled'` → `'cancelled'`
(`iap.ts:136`). So: `break`, then `finally { setIapBusy(false) }`.

**No state change whatsoever.** Tap "Subscribe with Apple" → Apple's alert → OK →
the button re-enables and the screen is exactly as it was.

State 2 (*detect → restore → bind → entitle*) is not merely broken — **it is never
entered.** There is no detect, no restore, no bind, no entitle, and no copy.

`app/(setup)/payment.tsx:405-406` carries the identical branch, so the paywall behaves
the same way (#765's duplication, confirmed on this path).

### Why this matters for rejection 7

The review log signature was: two `POST /apple/account-token/` 200s **55 seconds
apart**, no transaction, no `/apple/sync/`, no notification. That is what a button
that does nothing looks like from the outside. A reviewer whose Apple ID already owned
the subscription — plausible after seven submissions against the same sandbox estate —
would get precisely this, twice, and would reasonably report it as an error.

This is a better fit for the observed evidence than any hypothesis ruled out so far.

---

## 4. "Payment Received still reproduces" — not supported

`"Payment Received"` exists at exactly one site, `subscribe.tsx:647`, gated on
`resultType === 'success' && activationTimedOut`. Only four things set that:

| Site | Trigger | Status |
|---|---|---|
| `subscribe.tsx:279` | Apple fallthrough | **Ruled out** — requires `transactionCreated`, never set (§2) |
| `subscribe.tsx:115` | `externalReturn === 'pending'` | **Ruled out** — 0 `checkout_handoffs`, 0 `subscription_events` on Sep 25 |
| `subscribe.tsx:147` | `ecOutcome === 'success_pending'` | **Ruled out** — same web path, same absence |
| `subscribe.tsx:659` | Refresh button | Self-loop; requires already being on that screen |

Pre-PR3 (`ecb308e`) takes the **same** `case 'cancelled': break` — verified via
`git show`. So neither of Sep 25's builds can render that screen from a
`user-cancelled` throw.

**Most likely reading:** the "Activating… → Payment Received → Refresh loops forever"
sequence belongs to the 1.0.23 build Apple reviewed and was carried forward into the
re-run notes.

⚠️ **This cannot be proven from here.** The client-error row records a StoreKit
failure, not which screens were shown. **Leke's device gate** — re-run the tap on
`ee76a027` and report what is on screen after tapping OK on Apple's alert. The
prediction this recon makes is: *nothing happens at all.* If instead "Payment
Received" appears, §2 is incomplete and this doc is wrong.

---

## 5. The drain is unmeasured, and appears to be finding nothing

`syncPendingPurchases()` runs at **every launch** (`app/_layout.tsx:113`). The device
has launched many times with the already-subscribed sandbox Apple ID signed in. Yet
for household `f2a6f171`:

```
provider = apple | status = canceled | is_entitled = False
apple_original_transaction_id = ""          ← never bound
apple_expires_at = None
updated_at = 2026-09-15T22:48:54Z           ← ten days stale; untouched by any Sep-25 run
apple_notifications        = 0 (all-time)
apple_binding_conflicts    = 0 (all-time)
```

A drain that found a transaction would POST `/apple/sync/` and produce **either** a
bind (`apple_original_transaction_id` set) **or** a 409, which writes an
`AppleBindingConflict` (`apple.py:181`). Neither exists.

So `getAvailablePurchases()` either returns empty for that Apple ID, or it threw —
**and we cannot tell which**, because `syncPendingPurchases`'s failure path
(`iap.ts:468-473`) reports only through `captureException`, which is the no-op
telemetry shim. D17 reporting covers the **purchase** path only.

⚠️ Caveat, stated rather than buried: the `0 all-time` counts for
`apple_notifications` and `apple_binding_conflicts` have **no positive control**. I
have not seen either table written, so I cannot distinguish "nothing ever arrived"
from "nothing ever writes here." The `household_subscriptions` evidence above *is*
controlled — that row exists and carries real values in other fields.

**This is load-bearing.** The obvious repair for state 2 — on `cancelled`, ask
StoreKit whether this Apple ID already owns the SKU, and route to restore/bind
(Rule 1 intact: the local read only *triggers* the server check, it never sets
`isEntitled`) — **depends on `getAvailablePurchases()` returning something.** There is
currently no evidence that it does. Build on it unmeasured and it is another check
that cannot fire for the reason it exists.

---

## 6. Separate finding: the web path still violates Rule 1

Out of scope for state 2, recorded so it is not lost.

`subscribe.tsx:112-121` and `142-155` set `resultType('success')` directly from a URL
parameter / store outcome, with **no server check**:

```ts
if (externalReturn === 'success' || externalReturn === 'pending') {
  setResultType('success');
  setActivationTimedOut(externalReturn === 'pending');
  setStep('result');
}
```

PR3 established that entitlement comes from the server and never from client-side
inference, fixed it on the Apple path, and left the identical defect standing on the
web path — which renders the *same* "Payment Received" screen. A customer who opens
the browser, does not pay, and returns via the bounce gets told their payment went
through.

Not a 2.1(b) blocker (Apple reviews the IAP path), but it is the same class of defect
the matrix exists to eliminate, and the bounce URL is client-built
(`project_branded_bounce_domain`).

---

## Recommendation — audit stops here, Leke locks scope

1. **Instrument the drain first.** Report `drain-empty` / `drain-threw` /
   `drain-delivered` (+ queue length) to the existing client-error endpoint.
   Tier 1, OTA-safe, no new dependency. This is the prerequisite for step 2 being
   evidence-based rather than the next assumption — §5.
2. **Then build state 2.** On `cancelled`, disambiguate "customer tapped Cancel" from
   "StoreKit refused because already subscribed" by asking the **server**, once §5
   confirms the queue is readable. Tier 2, device gate required.
3. **Free and unblocked now:** reply in Resolution Center asking Apple what error
   they saw. Nobody has done this across seven rounds.

**Do not** ship a state-2 fix and a new binary on the current premise. `user-cancelled`
is ambiguous by construction — it covers a real cancel and a refusal — and no amount of
client-side reasoning separates them. Only the queue, or the server, can.

### Scope note

Steps 1 and 2 are both JS-only (no new dependency; `expo-iap` already in
`ios/Podfile.lock`), so both are OTA-eligible in principle. But the current TestFlight
1.0.24 is **pre-PR3** (`ecb308e`) and `ee76a027` is internal-distribution only, so the
submission binary must be cut fresh as **1.0.25** regardless — 1.0.24 is consumed.
