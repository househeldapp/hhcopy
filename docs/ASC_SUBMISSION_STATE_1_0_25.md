# ASC submission state — build 1.0.25

**As of 2026-09-29.** Written after "Update Review" was found on the version page
instead of "Resubmit to App Review", and the question was whether anything had
actually been submitted.

**Answer: nothing was submitted. Only metadata was saved.**

---

## The four facts, from the API

| # | Check | Result |
|---|---|---|
| 1 | Submission `0b7f8248-52b0-43b0-8938-5fad08e18943` | `UNRESOLVED_ISSUES`, submitted 2026-09-22T12:49:53Z, **4 items**, version item still `REJECTED` |
| 2 | Any NEW review submission | **None.** Still exactly four, newest is the 22 Sep one |
| 3 | Build attached to version 1.0.0 | **Yes — 1.0.25**, `VALID`, uploaded 2026-09-28T16:43:04-07:00 |
| 4 | Version 1.0.0 state | `REJECTED` → **`PREPARE_FOR_SUBMISSION`** |

Submission `0b7f8248` item breakdown:

```
READY_FOR_REVIEW   19|0f0a66df-6891-406d-9300-7fd8310ed3d0
READY_FOR_REVIEW   18|b9a60763-61d1-47f7-8dd4-6d26b0555fd0
READY_FOR_REVIEW   18|56b4742b-214e-4132-93a0-54a309122383
REJECTED            6|885635813                              ← the app version
```

The absence of a new `reviewSubmission` is the proof that nothing was submitted —
a submission would have created one.

---

## What the ASC UI shows

### Subscription group `22385200` ("HouseHeld Family")

- Status: **Ready for Review**
- **"Add for Review" is DISABLED** (grey fill; Apple renders enabled actions in
  blue — confirmed by zooming, not by reading colour off a thumbnail)
- Both subscriptions listed as **Ready for Review**

### Product `6812062862` (`com.benmore.househeld.sub.annual`)

- Status: **Ready for Review**
- **"Add for Review" is DISABLED here too**

### Version page (`/distribution/ios/version/inflight`)

Status line: `⚠ Prepare for Submission`

Banner:

```
(!) This item requires your attention:
    The item you submitted was rejected. Learn more from the submission
    details page.
    • 2.1.0 Performance: App Completeness
    View Submission
```

Controls — **only two on the entire page**:

| Button | State |
|---|---|
| **`Update Review`** | blue, **enabled** |
| `Save` | grey, disabled |

No "Add for Review", no "Submit for Review", nothing at the foot of the page.

---

## ★ Correction: this is NOT a split state

An earlier reading of fact 4 concluded that `PREPARE_FOR_SUBMISSION` meant the
version had been **released** from the rejected submission, and that the IAPs
and the version had therefore come apart — implying Path B.

**That was wrong.** The banner shows the version is still bound to submission
`0b7f8248`: it displays that submission's rejection reason and links into it.
`PREPARE_FOR_SUBMISSION` means *editable again after rejection*, not *detached*.

One explanation now covers both observations instead of two:

- The version is attached to the rejected submission → its button reads
  **"Update Review"** rather than "Add for Review".
- The IAP items are attached to the **same** submission and are already
  `READY_FOR_REVIEW` → their "Add for Review" is disabled because there is
  nothing left to add.

**Path B is not required.** Path B's steps 1–2 ("Add for Review" on the group and
each product) are unperformable *because they are already done*.

This also settles the Gate 6 conflict in the direction the gate predicted: the
IAPs live inside the existing submission, not in a separate draft.

---

## The action

Press **`Update Review`** on the version page. It is the resubmit control in this
ASC layout, and the only live lever available. It pushes the updated version back
into submission `0b7f8248`, which already carries the group and both
subscriptions.

★ This cannot be proven from outside the click. The naming is genuinely
ambiguous, and the only thing that settles it is pressing it and then reading the
API.

---

## Post-submit verification — run immediately after

**Per-product, never a summary.** `READY_TO_SUBMIT` reads identically for "never
attached" and "attached and rejected", so the submission UI looking green proves
nothing.

```
/v1/subscriptionGroups/22385200/subscriptions
```

- [ ] `6812063151` — must read `WAITING_FOR_REVIEW` (baseline: `READY_TO_SUBMIT`)
- [ ] `6812062862` — must read `WAITING_FOR_REVIEW` (baseline: `READY_TO_SUBMIT`)

```
/v1/reviewSubmissions/0b7f8248-52b0-43b0-8938-5fad08e18943
/v1/reviewSubmissions/0b7f8248-52b0-43b0-8938-5fad08e18943/items
/v1/reviewSubmissions?filter[app]=6769126579
```

- [ ] Submission state moved off `UNRESOLVED_ISSUES`
- [ ] Version item moved off `REJECTED`
- [ ] Still four items
- [ ] Or: a NEW `reviewSubmission` exists

**If nothing moves**, "Update Review" really is metadata-only. Do not keep
clicking — escalate via Resolution Center.

---

## Gate 4a — PASSED, verified 2026-09-29T14:42:41Z

Wall clock 14:42:33Z–14:42:44Z.

```
DEMO HOUSEHOLD  f2a6f171-bed4-4700-b898-6312f43a93b3  "The Carter Family"
  apple_original_transaction_id ->  ''        (bound to nobody)
  apple_account_token           ->  None      (cleared)
  is_entitled                   ->  False  ★
  apple_entitled                ->  False
  stripe_entitled               ->  False

RESOLUTION
  resolve(2000001236861649)     ->  The Setup Walk Family   (NOT Carter)
  CONTROL fallback arm          ->  The Carter Family       (resolver is live)

CREDENTIALS
  password  correct -> True   wrong -> False
  PIN 4829  correct -> True   1111  -> False
  profiles          -> Dad (admin), Emma (member)
```

### The release step refused — correctly

```
Series 2000001236861649 is bound to:
  household  1e4c919d  (The Setup Walk Family)
  entitled   is_entitled=True
CommandError: This binding is currently ENTITLED — releasing it would remove a
live subscription from that household. Re-run with --force if that is
genuinely intended.
```

Run A moved that series to `1e4c919d`. A release targeting the series would have
stripped a live subscription off the Run A household and done nothing for the
reviewer. The command failed closed.

**The demo household needed no release** — it holds no series and no token, and
is unentitled. Verified directly rather than inferred from a release succeeding.

Gate 4a stays valid **only while nobody signs into the app**. If the app is
launched on any device, or more than an hour passes, re-run before submitting.

---

## Not done, deliberately

- No second draft submission created
- Nothing removed from the existing submission
- The version page's `Update Review` button was **not** pressed — that action is
  the developer's
