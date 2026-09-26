# The absence-as-evidence failure — four times in one week

**Status:** Standing note. Not a recon, not tied to one PR. Read before concluding
anything from a query that came back empty.
**Date:** 2026-09-26

---

## The pattern

> **A field or query that returns nothing is not evidence that nothing happened.
> It is evidence that nothing was recorded — which is a different claim, and
> usually a claim about our instruments rather than about the world.**

Four instances inside seven days, each costing real time, each in a different
subsystem. The recurrence is the point: **the defect is in the reasoning, not in
any of the four cases.**

---

## The four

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

---

## Why it keeps happening

All four share a shape, and it is a seductive one:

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
- For a **test**: ask what it would still pass with. If deleting the implementation
  leaves it green, it is testing the wiring, not the behaviour — and the name is
  the part most likely to be lying.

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
