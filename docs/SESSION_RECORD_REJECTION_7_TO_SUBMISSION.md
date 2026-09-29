# Rejection 7 → resubmission: the session record

**Period:** 2026-09-28 to 2026-09-29
**Outcome:** build 1.0.25 submitted, 2026-09-29T15:19:07.812Z
**Submission:** `0b7f8248-52b0-43b0-8938-5fad08e18943` — `WAITING_FOR_REVIEW`

Written for whoever picks this up next, including us. The expensive parts are
marked ★; skip to those if you are short of time.

---

## 1. What was actually wrong

An Apple ID whose subscription was bound to **another household** taps
Subscribe. StoreKit hands back the **pre-existing** transaction rather than
creating a new one, `transactionCreated` reads `true`, the screen advances, the
entitlement poll finds nothing, the drain syncs — and the server binds the series
to the **incumbent** household, not the caller. Returns **200**. The client reads
200 as delivery, calls `finishTransaction`, shows "Payment Received", and Refresh
loops forever.

The customer-facing outcome: **pays, receives nothing, permanently.**
`finishTransaction` tells Apple to stop re-presenting the transaction, so it is
never replayed.

### #773 — the check that could not fail

`sync_signed_transaction` did:

```python
resolved = resolve_household(txn, fallback=household)
bind_transaction(txn=txn, household=resolved or household, ...)
```

`resolve_household` returns the household the series is **already bound to**.
That value was then handed to `bind_transaction`, whose collision check is
`incumbent.household_id != household.pk` — comparing the incumbent **against
itself**. It could never fire. `AppleSubscriptionAlreadyBoundError` was
unreachable on the one path that needed it most.

Fixed by splitting out `bind_client_sync`, which passes the **caller** rather
than the resolved incumbent, making the collision check meaningful. Server half
#776, client half #778.

★ The distinction worth keeping: `resolve_household` answers *"whose series is
this?"*, the right question for a **notification** (nobody is asking; we are
attributing). It is the wrong question for a **client sync**, where someone
specific IS asking and the answer must be about **them**. Same resolution, two
different questions. Conflating them was the whole defect.

### ★ What #773 does NOT explain

Rejection 7's actual cause remains **unproven**. That chain always produces
`/apple/sync/` calls, and the reviewer's session shows **zero**. The leading
remaining hypothesis is that StoreKit served no purchasable product in the
reviewer's sandbox — `fetchProducts` had no callers in 1.0.23, so an empty
catalogue was invisible. D16's preflight now records that as
`preflight-missing-sku`.

Do not let "we fixed the 2.1(b) cause" enter the record as established.

---

## 2. ★ The pattern, six faces

Full write-up: `docs/sweeps/ABSENCE_AS_EVIDENCE.md`.

> **A field or query that returns nothing is not evidence that nothing happened.
> It is evidence that nothing was recorded — a different claim, and usually a
> claim about our instruments rather than about the world.**

1. **`READY_TO_SUBMIT` reads identically** for "never attached to a submission"
   and "attached and rejected". Read as "never submitted".
2. **`merge_commit_sha` on an open PR** is a *test-merge preview* — a commit that
   exists and looks exactly like a merge that happened. Presence read as "merged".
3. **"No rows on the success path" → "that path never runs".** The success path
   had no instrument at all. StoreKit was resolving with the customer's
   pre-existing transaction and writing nothing to say so.
4. **A test that patched the unit under test.** It proved the error *mapping* and
   nothing else — never constructed a series bound elsewhere, so never asked
   whether the refusal could be raised at all. Green for two weeks while the
   behaviour it was named for did not exist.
5. **A timestamp that does not move.** `_bind_locked` saves with an explicit
   `update_fields` list that omits `updated_at`, so the column does not move on
   an Apple bind. Read as "nothing bound this household". Filed #780.
6. **A precondition true when checked, false when used.** Run C was designed
   against a verified precondition — `f2a6f171` bound *and* entitled, both true
   when queried. A day later the sandbox subscription had **expired on its own**
   and the run could not fire. Nothing was misread; what was never asked is *how
   long the truth would hold*.

★ Face 6's lesson, generalised into `SUBMISSION_GATE_1_0_24.md`: split every
check into **durable** (a fact only we can change — verify once) and
**perishable** (a clock or a third party can change it — verify at the point of
use, and date the result).

### The positive case, same session

The `drain-empty` row with `queue=0` was written 2026-09-28 — **the first ever
recorded**. It answered in one row what `APPLE_STATE_2_RECON.md` §5 could not
determine at all: whether `getAvailablePurchases()` was returning nothing, or
whether the drain never reached the point of asking.

The fix was not better reasoning. It was **instrumenting the empty path** so that
"nothing happened" writes a row.

---

## 3. The runs

| Run | Outcome |
|---|---|
| **A** — green path | **PASSED** (see below) |
| **B** — already-subscribed | Superseded by A |
| **C** — binding collision | **Dropped.** The series expired 16h before execution, so Restore could not present it and a fresh purchase might mint a new `originalTransactionId`. Even odds of passing while testing nothing — face 6 aimed at the test itself. The six backend tests construct the real condition and fail without the fix; that is the coverage kept. |
| **D** — web/Stripe return | **PASSED** (see below) |

### ★ Run A — the first end-to-end Apple purchase this project has completed

```
Household        1e4c919d-412f-46d3-8730-19d66cae5a32
Apple ID         aaladenusi@gmail.com  (NGA storefront)
Product          com.benmore.househeld.sub.monthly
Series (otid)    2000001236861649        ← REUSED, not new
Transaction      2000001244016363
Environment      Sandbox
Result           is_entitled TRUE, server-verified
ASSN             SUBSCRIBED / RESUBSCRIBE @ 2026-09-29T11:48:13Z
Conflicts        0 rows
```

★ **Apple reused the series.** That is the coin-flip that killed Run C, and it
landed on the bad side. Had `f2a6f171`'s binding still been in place, this exact
purchase would have hit the **409**, shown account-recovery copy, and Run A would
have "failed" on our own leftover state rather than on anything real. Releasing
the binding beforehand was the difference between a pass and a false negative.

**Lesson, filed separately: test residue presenting as a defect.** State left
behind by earlier testing does not announce itself as test state — it fails like
a bug, in the surface you are trying to validate.

Instrument rows from the attempt, all three telling the story:

```
11:44:45  drain-empty                queue=0            ← the Restore check
11:47:15  request-purchase           user-cancelled     ← an aborted first try
11:48:25  request-purchase-resolved  otid=…649 txn=…363 ← FIRST EVER such row
```

That last row is the instrument added after face 3. It recorded its first
success. The gap that hid rejection 7's behaviour is closed and demonstrated
closed.

### ★★ #773's guard fired on real traffic — the first conflict row ever written

```
2026-09-29 14:12:01.832257+00
  series     2000001236861649
  incumbent  1e4c919d-412f-46d3-8730-19d66cae5a32   (Run A's household)
  claimant   926370e8-6ac2-4d9c-9b0a-91a4cfb512f7   (the Run D household)
  source     client_sync
```

**This is the only live evidence outside a test that the fix works.**

It happened by accident, which is what makes it worth something. Signing into
`setupwalk@` for Run D's web-path walk fired that household's launch drain, which
presented the `...649` transaction it found in the Apple account's queue. Run A's
household legitimately holds that series, so the claim was **refused and
recorded** rather than silently rebinding — a real client, real StoreKit
transaction, real refusal.

Before #776/#778 this exact sequence produced a **200** and a `finishTransaction`
call: the caller entitled to nothing, told it had paid, and the transaction
burned so Apple would never replay it. The comparison that made the refusal
unreachable was `incumbent.household_id != household.pk` with the incumbent
passed in as `household`.

Note what the row also demonstrates: the conflict is written **outside** the
rolled-back atomic block. `_record_conflict` runs before the raise, so the audit
survives the refusal it exists to record. A conflict table that is empty exactly
when it matters would have been worse than no table.

Baseline for anyone reading later: `apple_binding_conflicts` held **zero rows
ever** until this one.

### Run D — without spending a penny

The web assertion (#770: the return screen must read "Still Confirming", never
"Payment Received") was exercised by **forging the return deep link**:

```
househeld://payment-return?flow=resubscribe&status=success
```

with the household unentitled. This is the precise condition — a success claim
with no server entitlement — and it is deterministic. A real payment would likely
have entitled within the 15s poll and never reached the branch under test.

★ **Stripe was in LIVE mode.** `STRIPE_SECRET_KEY` is `sk_live_`; a card would
have been a real $1 charge plus a real $7.99/month subscription.

★ **The mode-inference trap:** production's *publishable* key is `pk_test_` while
its *secret* key is `sk_live_`. Reading the publishable key to infer mode gives
the **wrong answer**. The secret key is the only authority. (A bundle check
showing `pk_test_` absent proves nothing either — there is no client-side Stripe
at all, so `pk_live_` is equally absent.)

---

## 4. ★ The ASC two-step — this cost an hour

**"Update Review" stages. "Resubmit to App Review" sends. They are different
actions and the first one looks like a no-op.**

Observed sequence, with API evidence at each point:

| Action | Version item | Version state | Submission state | `submittedDate` |
|---|---|---|---|---|
| *(before)* | `REJECTED` | `PREPARE_FOR_SUBMISSION` | `UNRESOLVED_ISSUES` | 2026-09-22 |
| Attach build + save notes | `REJECTED` | `PREPARE_FOR_SUBMISSION` | `UNRESOLVED_ISSUES` | 2026-09-22 |
| **Update Review** | **`READY_FOR_REVIEW`** | **`READY_FOR_REVIEW`** | `UNRESOLVED_ISSUES` | 2026-09-22 |
| **Resubmit to App Review** | `READY_FOR_REVIEW` | **`WAITING_FOR_REVIEW`** | **`WAITING_FOR_REVIEW`** | **2026-09-29T15:19:07Z** |

Two traps inside that table:

★ **`PREPARE_FOR_SUBMISSION` does not mean "detached from the rejected
submission".** It means *editable again after rejection*. This was misread during
the session as the version having been released, which implied Path B. The
version page's banner is what settles it — it still displays the rejection reason
and a "View Submission" link into the old submission.

★ **"Add for Review" being disabled on the subscription group and on each product
is CORRECT, not broken.** They were already attached to the submission as
`READY_FOR_REVIEW` items. There is nothing to add. Do not go hunting for a way to
re-add them; do not create a second draft.

**So Path A was right all along** — the IAPs ride with the version. The Gate 6
conflict (`HOUSEHELD_SUBMISSION_CONTEXT.md` said resubmit sends the version
alone) is now settled **empirically**: submission count stayed at 4, the same
submission was reused, and all four items went with it.

### The only check that settles "did it submit?"

Never the UI looking green. Per-product, read independently:

```
/v1/subscriptionGroups/22385200/subscriptions
  6812063151  READY_TO_SUBMIT → WAITING_FOR_REVIEW
  6812062862  READY_TO_SUBMIT → WAITING_FOR_REVIEW
```

plus `submittedDate` advancing on the submission — a field that **cannot** move
without an actual submission.

---

## 5. Gate 4a — the last action before submit

Verified **2026-09-29T14:42:41Z**, 37 minutes before submission, with the app
signed out on every device in between.

```
f2a6f171 (demo)   otid ''   token None   is_entitled False
resolve(…649)  →  The Setup Walk Family   (NOT Carter)
CONTROL        →  The Carter Family       (resolver live)
password ✓ / wrong ✗      PIN 4829 ✓ / 1111 ✗
```

★ **The release command refused, and was right to.** By then Run A had moved the
series to `1e4c919d`, and releasing by series would have stripped a live
subscription off that household while doing nothing for the reviewer. It failed
closed. The demo household needed no release — verified **directly**, not
inferred from a release succeeding.

---

## 6. Other findings worth not rediscovering

- **XP period settlement had no lower bound.** Every new profile was paid a full
  period award for the week before it existed — `PERIOD_XP_AWARD ==
  XP_PER_LEVEL`, so **level 2 with no activity on the first screen after
  onboarding**. Fixed in #781, live as v439. Does **not** change the
  empty-period rule (Bryson's answer 4); only the lower bound.
- **Points/allowance has no equivalent exposure** — there is no period settlement
  for points at all. Every `points_balance` write is event-driven.
- **`auto_payout` has no consumer** — parents can enable automatic payouts and
  nothing happens. Filed #783.
- **ASSN is not broken.** Production had zero `AppleNotification` rows because
  the ASC **Sandbox** notification URL points at *staging*, which holds 22 rows
  including Run A's. Production-environment notifications go to
  `www.househeld.app`, which resolves to `househeld-prod-api` and answers.
- **`AppleNotification.original_transaction_id` is never populated**, so no
  notification can be correlated to a series. Filed #782.
- **Local builds need the Apple WWDR **G3** intermediate.** Only the expired G1
  was installed; EAS reports this as "certificate hasn't been imported
  successfully", which is misleading — the import works, the chain will not
  validate.
- **A failed build burns the remote version.** Version resolution runs *before*
  credentials and compilation, so any failure costs a number.
- **Heartbeats are dead.** Zero `HEALTHCHECK_URL_*` vars are set, so
  `ping_heartbeat` is a no-op across every scheduled job.

---

## 7. Standing rules until the verdict

★ **No `eas update` to the production branch, for any reason.** Build 1.0.25
carries `expo-channel-name: production`, so an OTA reaches the reviewer's device
mid-review and they would be running code we did not submit.

Parked for after the verdict:

- `fix/onboarding-copy-trial-string` — the completion-screen copy fix
- `chore/eas-build-profiles` — `gate` + `testflight` eas.json profiles
- PR #785 — back-merge `main` → `develop` after v439
- `docs/UI_POLISH_BACKLOG.md` — three screens, all OTA-able, toolkit constrained
  to Views / `@expo/vector-icons` / reanimated / `expo-linear-gradient`

### One correction carried forward

The completion-screen fix was committed with the reason *"an Apple IAP has no
trial"*. **That is wrong.** Both products carry `FREE_TRIAL / ONE_WEEK`
introductory offers. Run A showed `trial_ends_at: null` because the notification
was `SUBSCRIBED/RESUBSCRIBE` — a **returning subscriber, ineligible for the
introductory offer**. The fix still stands (the screen cannot know whether a
given buyer got a trial), but the stated reason needs amending in that commit
message and in the UI backlog.
