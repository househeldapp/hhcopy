# HouseHeld — Submission Gate (build 1.0.24)

Seven rejections. Two of them were spent on a fix that was never verified to have
landed. This document is the set of conditions that must be **witnessed** before
the submit button is pressed.

Nothing here is satisfied by a passing test suite, a green CI run, or a UI that
says it worked.

## ★ Freshness — applies to every box in this document

**A ticked box records that something was true at a moment. It does not record
that it is true now.** Every gate below has this exposure; Gate 4a has it most
acutely, and it has already fired once (2026-09-28, see that gate).

For each box, before trusting the tick, ask which kind of fact it holds:

- **Durable** — a fact only we can change (a binary uploaded, a string compiled
  into an IPA, a row we wrote and nobody else touches). Verify once. It keeps.
- **Perishable** — a fact a clock or a third party can change without telling us
  (an entitlement with an expiry, a sandbox subscription that renews, an Apple
  agreement status, a credential that can be rotated, an ASC item state Apple
  reverts on rejection). **Verify at the point of use, and date the result.**

A perishable box verified more than a few hours before submission is not
verified. Re-run it. Where the answer below depends on a date or on Apple, the
box says so.

---

## What we actually know

**Established from evidence, not inference:**

- The IAPs **were** attached. ASC Items Submitted (4) shows the subscription
  group and both subscriptions at "Ready for Review"; only the app version is
  Rejected. This is not rejection 5 repeating.
- The `READY_TO_SUBMIT` state the API returns today is the post-rejection
  reverted state. It reads identically for "attached and rejected" and "never
  attached". **Never use it to answer whether something was submitted.**
- The reviewer's session: login 10:56:21 → master PIN 10:56:51 → paywall loaded
  10:57:12 → account-token 200 at 10:57:15 (tap 1) → account-token 200 at
  10:58:10 (tap 2, 55s later) → session ends.
- `/apple/sync/` was called **zero times, ever**. Zero `AppleNotification` rows.
  **StoreKit never produced a transaction.**
- The rejection screenshot is Apple's own capture, attached to their 11:58
  message. Not a repro, and there is no second session.
- Paid Applications Agreement Active, Jun 4 2026 – May 19 2027. Not a factor.
- `APPLE_IAP_SANDBOX_UNTIL` now `2026-12-31T00:00:00Z`, set and read back.

**Dead: H1, H2, H4, H5, H8, H9, G1, and "IAPs not attached."** Do not
relitigate any of them.

**The failure is client-side, inside `requestPurchase`, on iPad in iPhone
compatibility mode, and it was invisible because of D2.** Three live candidates:

- **(a)** StoreKit sheet fails to present — no active scene to attach the
  confirmation UI to under compat mode on iPadOS 27. Best fit for a button that
  goes busy and never shows a sheet.
- **(b)** `skuNotFound` — `fetchProducts` has zero callers (#744), so product
  resolution happens lazily at purchase time and throws if it returns empty.
- **(c)** Something else in the openiap 3.4.0 path specific to that OS version.

**We have not reproduced any of them.** That is the gap this gate exists to
close.

---

## Gate 0 — Can we reproduce it at all?

★ **If the cause is (a), it exists only on iPad.** An iPhone Run B would pass
cleanly and prove nothing. Settle this before building anything else.

| Situation | What to do |
|---|---|
| Real iPad available | Run B on the iPad. This is the only true reproduction and the gate is straightforward. |
| No real iPad | Do not proceed on an iPhone-only result. Options, in order: borrow one; buy the cheapest current iPad; or — last resort — close (a) and (b) by construction (see Gate 2) and submit with the residual risk stated openly to Richard. |

An iPad **simulator** can fetch products but cannot purchase. It is sufficient
for the D5 layout check and for observing whether `fetchProducts` returns
products in compat mode — which partially addresses (b) — and for nothing else.

---

## Gate 1 — The failure is reproduced and named

Not "tests pass." Not "it works on my phone."

- [ ] Run B executed on iPad hardware with `review@demo.household` and a fresh
      sandbox Apple ID, against build 1.0.24 with PR1's instrumentation.
- [ ] The failure **reproduced**, and PR1's now-visible terminal state printed
      the actual error code and message. Record it verbatim.
- [ ] If it does **not** reproduce, that is not a pass — it means the trigger is
      environmental and unidentified. Stop and report before going further.
- [ ] The named error maps to one of (a), (b) or (c), or to something new.
- [ ] The fix for that specific error is built, and Run B re-executed, and the
      purchase **completes**.

★ A guard that has never failed on purpose is not known to work. The same
applies to a fix: a fix whose failure mode was never witnessed is not known to
fix anything.

---

## Gate 2 — Defensive closure regardless of root cause

Because we may never reproduce (a) without the exact device, close what can be
closed by construction.

- [ ] `fetchProducts` is called **before** `requestPurchase`, and an empty or
      failed fetch has its own visible terminal state. This closes (b) outright
      rather than merely making it readable.
- [ ] Every failure path on `subscribe.tsx` renders something. Verified by
      walking each branch, not by reading the code.
- [ ] A whole-flow timeout exists. There is currently none.
- [ ] **Client error telemetry.** `POST /subscriptions/apple/client-error/`
      recording error code, message, device model and OS version. No new
      dependency. Mobile telemetry is a no-op shim — `captureException` goes
      nowhere — so without this, round eight is as blind as round seven.
- [ ] D5 layout confirmed unclipped on an iPad simulator in compat mode.

---

## Gate 3 — Server-side proof, not UI text

- [ ] Every run's entitlement confirmed from `GET /subscriptions/me/`.
- [ ] An `AppleNotification` row exists for the test purchase. Zero rows means
      no transaction reached us, whatever the screen said.
- [ ] `/apple/sync/` shows in the logs for the test purchase.

★ D1 is precisely the UI claiming "Payment Confirmed!" when nothing entitled. A
run graded on the screen is not graded.

---

## Gate 4 — The demo account is reset

★ **Run B entitles `review@demo.household`.** An entitled demo account puts the
paywall into its nothing-to-do branch and hides the IAP from the reviewer. That
is how an earlier rejection happened.

- [ ] Apple binding on the demo household cleared after all testing.
- [ ] `IS_ENTITLED=False` verified by direct query, immediately before submitting
      — not before testing, not from memory.
- [ ] Credentials in the review notes still valid. Re-running the seeding
      command mints a new household UUID and prints credentials **once**,
      unrecoverably, invalidating the notes. Do not re-run it casually.
- [ ] Household UUID unchanged at `f2a6f171-bed4-4700-b898-6312f43a93b3`.

---

## Gate 4a — The reset is the LAST action, and it is witnessed after it

★ **Measured 2026-09-27, not predicted. Releasing the binding early does not
hold, and the failure is silent.**

The binding was released at 2026-09-26 18:50 and verified free: `otid=''`,
`resolve_household` falling through to the caller. **By 09:23 the next morning
the demo household was entitled again**, bound to the same series
`2000001236861649`, with three `drain-delivered` rows at 09:19:47, 09:20:41 and
09:23:24.

Nothing went wrong. The **sandbox subscription renewed** — expiry moved from
`2026-09-26 02:47` to `2026-09-28 02:49` — so the Apple ID holds a live
entitlement, `getAvailablePurchases()` returns it, and the launch drain binds it
to whichever household is logged in. That is the system working exactly as
designed, and it means:

> **A server-side release cannot outlast the next app launch on a device signed
> into a sandbox Apple ID that owns the series.** Releasing early and assuming
> it held is a silent failure — the UI shows an active subscription and nothing
> logs a complaint.

- [ ] Every test run on every device is **finished**. No further launches of the
      app while signed into a sandbox Apple ID that owns the series.
- [ ] **Then** run the release:
      `heroku run --app househeld-prod-api -- python manage.py release_apple_binding --original-transaction-id <series> --execute`
      (dry-run first; it fails closed on an entitled binding and needs `--force`
      if the sandbox series has renewed again — read the output rather than
      reaching for the flag).
- [ ] **Then** verify, and verify the thing that matters rather than the field
      that looks like it:

      HouseholdSubscription.objects.get(household_id='f2a6f171-…')
        .apple_original_transaction_id == ''      # bound to nobody
        .is_entitled is False                      # the reviewer-visible fact

- [ ] ★ **Do NOT use `updated_at` as evidence of anything here.** `_bind_locked`
      saves with `update_fields=[…apple columns…]`, which excludes `updated_at`,
      so the column **does not move on an Apple bind**. On 2026-09-27 it read
      `2026-09-15` on a row that had been re-bound minutes earlier. Filed as a
      bug; until it is fixed, a stale `updated_at` proves nothing.
- [ ] No app launch between the verifying query and pressing submit. If the
      device is launched again, **this gate is void and must be re-run.**

### ★ Gate 4a is the LAST action before submit. Not an early one.

Added 2026-09-28 after the sixth instance of the standing pattern (see
`docs/sweeps/ABSENCE_AS_EVIDENCE.md` case 6).

Run C was planned against a precondition verified directly against production
and **true when verified**: `f2a6f171` bound to `2000001236861649` and entitled.
A day passed. At execution the binding still held but the entitlement did not —
the sandbox subscription had expired at `2026-09-28 02:49:32+00` on its own. The
check was correct, ran against the right system, and had become a guess.

> **Verifying `is_entitled is False` is a measurement with a shelf life, not a
> fact you can bank.** The same sandbox renewal that re-entitled the demo
> household overnight on 2026-09-26→27 can do it again between your query and
> your submission. Nothing logs a complaint when it does.

Therefore, and this is an **ordering requirement, not a recommendation**:

- [ ] Gate 4a runs **after** Gates 0–4 and **after** Gates 5–7. Everything else
      — binary uploaded, IAPs attached, review notes written, screenshots in —
      is finished and witnessed *first*.
- [ ] The release + the verifying query are the **final two actions** performed
      before pressing submit, in that order, with nothing between them and the
      button.
- [ ] If anything at all happens after the verifying query — an app launch, a
      seeding re-run, an overnight gap, a renewal window crossing — **re-run the
      query.** It is one command and it is the only thing standing between this
      submission and the rejection that started this file.
- [ ] Record the wall-clock time of the verifying query alongside its result. An
      undated "verified False" is not evidence a week later, and this document
      already contains one gate that was invalidated exactly that way.

---

## Gate 5 — The binary is the one we think it is

- [ ] `CFBundleShortVersionString` set in `ios/HouseHeld/Info.plist`. **Not**
      `project.pbxproj` — `MARKETING_VERSION` there is inert and setting it
      silently does nothing. This has already cost a whole binary.
- [ ] ~~`eas build:view` run **before** downloading anything~~ — **does not apply
      to 1.0.25, which was built with `eas build --local`.** There is no cloud
      build record to view and nothing to download; the IPA is written straight
      to the `--output` path. Verify the artifact itself instead (below). Anyone
      following the old instruction will find no build and may conclude the
      binary is missing.
- [ ] `eas submit` success does not mean Apple has the build. Poll ASC `/builds`
      until it appears — it has lagged ~120s behind a CLI success. ★ And a
      submission that has not failed has not necessarily *run*: on 2026-09-28 the
      CLI reported "Scheduled iOS submission" and the submission sat at
      `IN_QUEUE` with `error: null` for 20+ minutes while ASC showed nothing.
      Absent from ASC means queued, failed, **or** not yet started — query the
      submission's own status to tell them apart, don't infer from the absence.
- [ ] The build tested in Gate 1 is byte-identical to the one submitted, or the
      difference is stated and justified.

### Verifying a LOCAL build (new for 1.0.25)

`eas build --local` is not the path any previous binary took, so every artifact
check baselined against an EAS-built IPA has to be re-established rather than
assumed. Method that works, and the trap in it:

- [ ] **Run the harness against a known-good EAS IPA first.** Download a prior
      cloud build (`eas build:list --json` → `artifacts.applicationArchiveUrl`)
      and run the identical checks over it. A harness that has never produced a
      pass on a binary you already trust is not evidence about a new one. This
      immediately caught a bad assertion of mine (`pk_live_ > 0`) that would have
      reported a phantom defect on the submission binary — there is no
      client-side Stripe, so no publishable key belongs in the bundle at all.
- [ ] Every check carries a live control; any check whose control does not fire
      is reported **INCONCLUSIVE**, never as a pass.

**1.0.25 result, 2026-09-28 — 14 checks, 14 pass, 0 fail, 0 inconclusive**, and
identical to the EAS 1.0.24 baseline on every one: `CFBundleVersion` 1.0.25 ·
`CFBundleShortVersionString` 1.0.0 · `UIDeviceFamily [1]` · EXUpdates channel
`production` read out of the binary · runtimeVersion `exposdk:54.0.0` · 12
privacy manifests, 0 declaring a collected type (synthetic control fired) ·
prod API URL inlined, staging absent · no `pk_test_` · Sentry org 0 hits · no
Stripe/Sentry framework or file. All string sweeps covered UTF-8, UTF-16LE and
UTF-16BE.

Structural diff vs the EAS artifact: 106 files each, `Frameworks/` identical,
top-level identical, signing chain identical (`iPhone Distribution: House Held
LLC` → WWDR → Apple Root CA). Entitlements match on `get-task-allow = false`,
`aps-environment = production`, `application-identifier`.

- [ ] ★ **One real difference, stated rather than buried:** the local build
      carries `beta-reports-active = true`, which the EAS 1.0.24 artifact does
      not. It is the TestFlight entitlement, so it is additive and in the right
      direction — but it is a local-vs-cloud difference and satisfies the
      "stated and justified" clause above rather than being waved past.
- [ ] `ITSAppUsesNonExemptEncryption` present and `false` (it is), or the build
      sits in ASC as **Missing Compliance** and is not installable by testers —
      a silent block that looks like a processing delay.

**Local-build prerequisites nothing else documents** (both cost time on
2026-09-28, both invisible until the build fails):
- Apple **WWDR G3** intermediate must be installed. Only the expired G1 was
  present; EAS reports this as "Distribution certificate … hasn't been imported
  successfully", which is misleading — the import succeeds, the chain just
  won't validate. Read the leaf's issuer `OU` from ASC to confirm the generation
  rather than guessing.
- CocoaPods must actually run (`pod --version`), not merely be installed. A Ruby
  upgrade left it unable to resolve `ffi`.
- ★ **A failed build still burns the remote version.** Resolution happens before
  credentials and compilation, so a credentials failure took the counter
  1.0.24 → 1.0.25 with no binary. Build with a profile whose `autoIncrement` is
  `false` to consume the already-bumped value instead of skipping another.

---

## Gate 6 — The submission carries everything

Two accounts of what "Resubmit to App Review" does are in conflict, and only one
check settles it.

- The trap in `HOUSEHELD_SUBMISSION_CONTEXT.md` says it sends the version alone.
- But all four items currently sit in **this** submission at "Ready for Review",
  not in a separate draft — which is the situation the trap was written about.

So: attempt the simple path, verify by product state, and fall back if it fails.

**Path A (try first):** upload 1.0.24 → attach to version 1.0.0 → Resubmit to
App Review.

**Path B (fallback):** remove the version from the rejected submission (it goes
COMPLETE) → create a draft from the Subscriptions page → Add for Review on group
22385200 → Add for Review on each product → add the version → Submit.

★ A version can belong to only one submission at a time. If the rejected
submission still holds 1.0.0, "Add for Review" will not appear on the version
page until it is removed.

- [ ] After submitting, **both products independently read `WAITING_FOR_REVIEW`**
      — 6812063151 and 6812062862 — checked per-product via
      `/v1/subscriptionGroups/22385200/subscriptions`. Not `READY_TO_SUBMIT`.
      Not the submission UI looking green. `include=subscription` is not a valid
      relationship on `reviewSubmissionItems`.
- [ ] Group 22385200 also attached.
- [ ] ASC API token `exp` under 20 minutes. A longer one returns 401, and that
      401 is indistinguishable from "still processing" to a naive poller.

---

## Gate 7 — Review notes

- [ ] Explicit path: sign in as `review@demo.household`, enter PIN 4829, go to
      Settings → Subscription → Choose a Plan. Send them to the screen proven in
      Run B rather than letting them find their own way.
- [ ] D9 language, **pending Richard's sign-off**: the $1 charge is verifiable
      parental consent under 16 CFR §312.5(b)(2)(ii), unlocks no content, and
      the subscription itself is an Apple in-app purchase.
- [ ] Nothing in the notes claims anything that was not witnessed in Gate 1.

---

## After approval — do not forget

- **#729** — close `APPLE_IAP_SANDBOX_UNTIL`. It is now open to 2026-12-31 and
  is a live free-subscription exposure, not housekeeping.
- **#738** — Stripe/Apple double-subscription detection.
- **#744** — storefront pricing; invisible only while US-only.
- Google Play: managed publishing is ON, so approval will **not** auto-publish.
  Someone has to press it.

---

## The standing rule

Every defect on this project has been the same shape: **a check that could not
fail for the reason it existed.** `isOrEverWasMadeForKids`. A selector returning
0 for empty and full alike. `READY_TO_SUBMIT` meaning both "never attached" and
"attached and rejected." A test suite at 1307/1307 while the purchase screen
reported success for failed purchases.

Before ticking any box above, ask: **could this have passed if the thing it
checks were broken?** If yes, it is not a check.

And its sixth face, added 2026-09-28 — a check that **could** fail, **did** pass,
and was **true when it passed**, consumed after it had expired:

Before *relying* on any ticked box, ask: **when was this measured, and can it
have changed since?** If it can, the tick is a timestamp, not a fact. Re-measure
at the point of use. See "Freshness" at the top of this document and
`docs/sweeps/ABSENCE_AS_EVIDENCE.md` case 6.
