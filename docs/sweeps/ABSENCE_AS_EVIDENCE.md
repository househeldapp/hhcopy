# The absence-as-evidence failure — six times in one week

**Status:** Standing note. Not a recon, not tied to one PR. Read before concluding
anything from a query that came back empty.
**Date:** 2026-09-26 · **Updated:** 2026-09-28 (case 6; the positive case)

---

## The pattern

> **A field or query that returns nothing is not evidence that nothing happened.
> It is evidence that nothing was recorded — which is a different claim, and
> usually a claim about our instruments rather than about the world.**

Six instances inside seven days, each costing real time, each in a different
subsystem. The recurrence is the point: **the defect is in the reasoning, not in
any of the six cases.**

---

## The six

### 1. `READY_TO_SUBMIT` reads identically in two states

App Store Connect reports an IAP as `READY_TO_SUBMIT` both when it has **never
been attached to a submission** and when it was **attached and rejected**. The
state was read as "never submitted". One of the two readings was right, but the
field could not distinguish them and was treated as though it could.

*Recorded in:* `APPLE_FIFTH_REJECTION_RECON.md`

### 2. `merge_commit_sha` on an open PR

GitHub populates `merge_commit_sha` on an **open** PR with a *test-merge preview*
— a commit that exists and looks exactly like a merge that happened. Presence was
read as "this was merged". The field answers "what would a merge produce", not
"was it merged".

### 3. No rows on the success path → "that path never runs"

`purchase()` reported a throw (`request-purchase`) and an empty resolve
(`request-purchase-empty`). A resolve **with** a transaction reported nothing.
Production held two `user-cancelled` rows and no others, and
`APPLE_STATE_2_RECON.md` §2 concluded the already-subscribed case *always*
throws and terminates at `case 'cancelled': break`.

On device the screen advanced anyway. StoreKit had resolved with the customer's
pre-existing transaction, `transactionCreated` was `true`, and **no row was
written to say so**. The instrument had no success path; the absence was mine,
not StoreKit's.

*Corrected in:* `APPLE_STATE_2_RECON.md` §2 correction note · instrumented by the
`request-purchase-resolved` row.

---

### 4. A test that patched the unit under test

`test_a_series_bound_elsewhere_is_refused_with_409` patched
`sync_signed_transaction` to raise the error, then asserted the view returned
409. It proved the **error mapping** and nothing else — it never constructed a
series bound elsewhere, so it never asked whether the refusal could be raised
at all. It could not be (#773).

**Green for two weeks while the behaviour it was named for did not exist.** Its
own docstring warns, at length, about a *different* patching trap.

This is the same failure pointed at a test suite. The absence here is an
absence of *coverage*, and a green test is the most persuasive way there is to
present one — it doesn't look like missing evidence, it looks like proof.

> **A test that patches the unit under test can only assert the wiring around
> it. Naming it after the behaviour it skips is how a missing guard looks
> covered.**

*Renamed to* `test_the_view_maps_the_bound_error_to_409` *— the mapping was
worth pinning; the name was the defect.*

### 5. A timestamp that does not move

`APPLE_STATE_2_RECON.md` §5 argued that nothing had bound the demo household,
citing *"`updated_at` = 2026-09-15, ten days stale; untouched by any Sep-25
run."*

`updated_at` **does not move on an Apple bind.** `_bind_locked` saves with an
explicit `update_fields` list that omits it, so Django computes the `auto_now`
value and discards it. On 2026-09-27 the column read `2026-09-15` on a row that
had been re-bound minutes earlier.

The conclusion was right for other reasons — `apple_original_transaction_id`
was genuinely empty — but the reasoning was invalid, and it would have been
wrong the moment the row was bound.

This one is the inverse of the others and worth separating: cases 1–4 are an
absence that meant nothing. **This is an absence produced by a defect in the
thing being read.** Filed as #780 — the unsound inference is the symptom, the
stale column is the bug.

### 6. A precondition that was true when checked and false when used

Run C — the binding-collision run — was designed against a verified precondition:
household `f2a6f171` **was bound** to series `2000001236861649` **and entitled**.
Both facts were queried directly against production and both were true.

A day later the run was executed and could not fire. The sandbox subscription had
**expired** in the interval (`apple_expires_at 2026-09-28 02:49:32+00`). The
household was still bound — that half held — but `apple_entitled` had gone false
on its own, `Transaction.currentEntitlements` no longer returned the series, and
`getAvailablePurchases()` came back empty. The drain recorded `queue=0`.

Nothing was misread. The query was correct, ran against the right system, and
returned the truth. **What was never asked is how long that truth would hold.**

> **A precondition is not a fact, it is a fact *with a shelf life*. Verifying it
> tells you its value at the moment of the query and nothing about its value at
> the moment of use. If the two moments are separated by time you did not
> measure, the check has silently become a guess.**

This is the same shape as the other five wearing different clothes. There, an
absence was read as an answer to a question the instrument was not answering.
Here, a **presence** was read as an answer to a question the query was not
answering — it answered "is this true now", and it was consumed as "is this true
when I get there".

Note which half survived and which did not, because the distinction is the
lesson: the **binding** is a row we write and nothing external revokes, so it
held. The **entitlement** is derived from an expiry date Apple controls, so it
did not. A precondition that depends on a clock or on a third party decays;
one that depends only on our own writes does not. Those are two different
categories and they were checked as though they were one.

*Consequence for this project:* **every gate in `SUBMISSION_GATE_1_0_24.md` has
this exposure**, and Gate 4a has it most acutely — the demo household can
re-entitle itself between the verifying query and pressing submit, which is
precisely the state that caused an earlier rejection. Gate 4a is therefore
ordered as the **last** action before submission, not an early one. See that
document's "Gate 4a" and "Freshness" sections.

---

## The positive case — the instrument working

Worth recording separately, because this note is otherwise a list of failures and
the discipline it argues for is not free.

The `drain-empty` row with `queue=0` was written on 2026-09-28. **It is the first
one ever recorded.**

It answered in a single row what `APPLE_STATE_2_RECON.md` §5 could not determine
at all across a long analysis: whether `getAvailablePurchases()` was returning
nothing, or whether the drain was never reaching the point of asking. §5 could
only observe that no `drain-delivered` rows existed and reason about which of the
two explanations produced that silence — the exact failure this document is
named after, and one it could not escape by thinking harder.

The fix was not better reasoning. It was **instrumenting the empty case**. Once
the drain emitted a row on the path where it found nothing, the ambiguity
disappeared: `queue=0` says the drain ran, asked StoreKit, and StoreKit returned
an empty set. That is a positive statement about the world. The prior absence was
a statement about our logging.

> **The way out of an uninterpretable absence is not analysis. It is an
> instrument on the empty path, so that "nothing happened" becomes something
> that writes a row.**

Two further things it bought, both unplanned:

- It **confirmed case 6 above independently.** `queue=0` is exactly what an
  expired entitlement produces, and it was recorded before anyone had checked
  the expiry date. The instrument caught the stale precondition before the
  reasoning did.
- It is a **positive control for the drain itself.** A `drain-empty` row proves
  the drain executed. Before it existed, a drain that crashed before reaching
  StoreKit and a drain that found an empty queue were indistinguishable in
  production — and the whole of §5 sat on that distinction.

The cost was one log line on a path nobody thought was interesting. That is the
going rate, and this is the argument for paying it.

---

## Why it keeps happening

All five share a shape, and it is a seductive one:

1. A real query is run against a real system. **The rigour feels complete** —
   this is not sloppiness, and that is exactly why it survives review.
2. The result is empty, or a field is populated, or a test is green.
3. The result is interpreted as an answer to the question **we** were asking,
   rather than the question the **field, instrument or test** actually answers.

Step 3 is invisible from inside. Nothing about an empty result announces which
of "it did not happen" or "it was not recorded" produced it.

---

## The discipline

**Before reading meaning into an absence, ask: what would have written a row?**

- If the answer is "nothing — there is no instrument on that path", the absence
  is worth **zero**. Say so explicitly rather than reasoning past it.
- If an instrument does exist, prove it works **in this run** with a positive
  control: a value you know is present, fetched the same way. If the control
  also comes back empty, the query is broken, not the world.
- Distinguish absences by provenance. In rejection 7, "no `/apple/sync/`" was
  meaningful (server-side, and the launch drain demonstrably existed in 1.0.23)
  while "no error record" was meaningless (D17 did not exist yet). **Two
  absences in the same paragraph, one load-bearing and one worthless.**
- For a field rather than a query: ask what it is *for*, not what it looks like.
  `READY_TO_SUBMIT` is a lifecycle state, not a submission history.
  `merge_commit_sha` is a computed preview, not a record.
- For a **timestamp or status column**: confirm the write path actually writes
  it. An explicit `update_fields` list silently excludes `auto_now`.
- For a **test**: ask what it would still pass with. If deleting the implementation
  leaves it green, it is testing the wiring, not the behaviour — and the name is
  the part most likely to be lying.
- For a **precondition**: ask *when* it was measured and *when* it will be used.
  If those are different moments, ask what could change it in between and who
  controls that — us, a clock, or a third party. Re-verify at the point of use,
  not at the point of planning. **A verified precondition consumed a day later is
  an unverified one.**

### The positive control earns its keep

While verifying the OTA, the EAS CDN 403'd and returned a 1.7 KB HTML error
page. Grepping it scored **zero for every string being looked for** — a clean,
plausible "the code is not in the bundle."

The only thing that caught it was a positive control: a string from the
*previous* release, known to be shipping, also scored zero. That is the whole
technique. Without it the run would have produced a confident, wrong answer that
looked exactly like a careful one.

*See also:* `feedback_check_must_start_from_nothing`,
`feedback_selector_cannot_distinguish` — the same discipline pointed at guards
and at selectors respectively. This note is the third face of it: **absences** —
including the absence of coverage wearing a green tick.

---

## The one-line version

**An empty result is a question, not an answer.**

**And a full one is only an answer for as long as it stays true.**
