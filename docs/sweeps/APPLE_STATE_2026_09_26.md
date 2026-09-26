# HouseHeld — Apple state as of 26 Sep 2026, ~11:35 BST

Successor to the 25 Sep ~23:55 state note. **Nothing has been submitted to Apple.**
Production is at **v437**, commit `6b39549`.

> **Credentials are deliberately NOT repeated here.** The demo password and PINs
> live in the existing handoff; a repo doc is the wrong place for them and
> gitleaks is the wrong thing to argue with. Household and build ids only.

---

## What changed since last night

Last night's root-cause story was **wrong**, and the correction is the substance
of today. Three PRs shipped, two of them instruments that exist only to stop us
reasoning from absence again.

| Then (25 Sep) | Now (26 Sep, proven) |
|---|---|
| `requestPurchase` resolves `[]` when no transaction is created | It **throws** on some taps and **resolves with the customer's PRE-EXISTING transaction** on others |
| The already-subscribed exit dies at `case 'cancelled': break` | It reaches `setStep('activating')` because `transactionCreated` is `true` |
| §5: the drain queue is empty or the read fails, cannot tell | **Neither.** `queue=1 delivered=1 failed=0`, every launch |
| "Payment Received" cause unknown | **#773** — the server returns 200 for a series bound elsewhere |

---

## The proven chain

Demo household `f2a6f171` ("The Carter Family"). The sandbox series
`2000001236861649` is bound to `926370e8` ("The Setup Walk Family") — **our own
Sep-17 test account.** We consumed it ourselves.

1. Tap Subscribe → StoreKit hands back the **pre-existing** transaction →
   `transactionCreated: true` → `setStep('activating')`.
2. `pollUntilEntitled()` false.
3. Drain → `/apple/sync/` → **200** → client counts `delivered=1` → calls
   `finishTransaction`.
4. Poll false again; `lastError` undefined (no 409 was ever possible).
5. Fallthrough → `activationTimedOut=true` → **"Payment Received"**.
6. Refresh → poll → false → same screen → **loops forever.**

**D20a's premise is false.** `transactionCreated: true` means "a transaction came
back", not "a transaction was created by this attempt".

---

## Shipped today

| PR | What | main | Heroku | OTA |
|---|---|---|---|---|
| #769 | Drain instrument — `drain-empty` / `drain-threw` / `drain-delivered` + counts | `ac05628` | v435 | `6a2f0def` |
| #774 | Success-path instrument — `request-purchase-resolved` with the series id | `ca91266` | v436 | `6a89592e` |
| #776 | **#773 server fix** + `release_apple_binding` | `6b39549` | v437 | none (backend-only) |

Each verified end-to-end: content diff checked for strays, rollback target
recorded, Heroku slug commit matched, OTA manifest confirmed to serve the exact
update id with the bundle hash matching the local export.

---

## Ruled out — do not relitigate

Carried forward: H1 sandbox allowlist · H2 binding collision · H4 environment pin ·
H5 no-terminal-state · H8 window expiry · H9 account-token gating · G1 Paid Apps
Agreement · "IAPs not attached" (ASC UI: Items Submitted (4)).

**Added today:**

- **`READY_TO_SUBMIT` is not evidence of anything.** It reads identically for
  "never attached" and "attached and rejected". Settled by the ASC **UI**, not
  the API. *I rebuilt a conclusion on this field today after filing it as a known
  trap — see `ABSENCE_AS_EVIDENCE.md`.*
- **#773 does not explain rejection 7.** The launch drain existed in 1.0.23
  (`f93f1660:_layout.tsx:113`), so the reviewer's zero `/apple/sync/` calls means
  they were never in the already-bound state — that chain always produces sync
  calls. Caveat: their drain could have thrown, which pre-instrumentation is
  indistinguishable from an empty queue.
- **The drain queue was never empty.** §5 is answered.

---

## Open

### Rejection 7's actual cause — still unknown

Split into two claims:

- **(a) the products were never attached to the submission — FALSE.** Settled.
- **(b) StoreKit served no purchasable product to the reviewer's sandbox — OPEN.**
  Does not depend on (a); products can be attached and still not resolve.

**What would evidence (b):** a `preflight-missing-sku` or `preflight` row from a
review-session device. D16's preflight (#760) now reports exactly this and is the
only thing that separates "catalogue empty for them" from every other silent
failure. Note our rows carry `sf=NGA`; a US-storefront reviewer is a different
catalogue, and #744 already shows storefront-dependent pricing.

**Position:** treat "we fixed the 2.1(b) cause" as **unproven** until either a
`preflight-missing-sku` row appears or a green-path purchase completes.

### Client half of #773 — next PR

`deliverPurchase` still treats HTTP 200 as delivery and calls
`finishTransaction`. The server fix removes this instance; the client fix is what
protects against any future 200 that binds nothing to the caller.

### State 2 — still unbuilt, and possibly unnecessary

With a real 409, the client already has recovery copy for the already-bound case.
Decide after a green-path run rather than in advance.

### Pending, awaiting go

`release_apple_binding --original-transaction-id 2000001236861649 --execute` on
production. Dry-run verified: household `926370e8`, expired 02:47 UTC,
`apple_entitled=False`, no `--force` needed. **Irreversible** — not run.

### Issues

| # | What |
|---|---|
| #770 | Web return path renders "Payment Received" from a URL parameter, no server check |
| #772 | Cap/sample `drain-empty` before public iOS launch |
| #773 | **Closed by #776** (server half). Client half open |
| #762 | `_bind_locked` IntegrityError misattribution |
| #764 | Throttle runs ~2x, resets on dyno restart |
| #765 | `payment.tsx` / `subscribe.tsx` duplication |
| #767 | jest `clearAllMocks` implementation leak |
| #744 | Storefront pricing — review-blocking |
| #739 | Updated |

---

## Blocked

- **Sandbox Apple Account** not findable under Settings → Developer on the
  iPhone 12 Pro even with Developer Mode on. The old Nigerian sandbox account
  stays signed in. **Note:** that subscription **expired 2026-09-26 02:47 UTC**,
  so the Apple ID can now make a fresh purchase — but it will reuse series
  `2000001236861649`, which is why the reset is the unblocker for the green path.
- **The green path has never been proven** across eight rounds.

---

## Still owed before submitting

1. Run the reset (`--execute`), then the green path (Run A).
2. Client half of #773.
3. Runs C (409 collision — now actually reachable) and D (web + Android regression).
4. New binary **1.0.25**. 1.0.24 is consumed, and the 1.0.24 in ASC is pre-PR3.
   `CFBundleShortVersionString` is `1.0.0`; `1.0.24` is `CFBundleVersion`. Do not
   confuse them.
5. Demo household unentitled at submission — **currently true** (`f2a6f171`,
   `is_entitled=False`, `apple_otid` empty). Re-verify by query after any run.
6. Richard: D9, #765, #764, `payment.tsx` production exposure.
   Brief for #773 is at `BRIEF_APPLE_PAID_AND_GOT_NOTHING.md`.
7. **Reply to Apple in Resolution Center** asking what error they saw. Free, and
   nobody has done it across seven rounds.

---

## Key ids

| Thing | Value |
|---|---|
| Demo household | `f2a6f171-bed4-4700-b898-6312f43a93b3` — "The Carter Family" |
| Series incumbent | `926370e8-6ac2-4d9c-9b0a-91a4cfb512f7` — "The Setup Walk Family" (ours) |
| Sandbox series | `2000001236861649`, Sandbox, expired 2026-09-26 02:47 UTC |
| Gate build | `ee76a027-a039-4e48-93c6-018a427e5cfa` — 1.0.24, internal, channel `production`, commit `8caa01cc` |
| Current OTA | group `6a89592e`, iOS `01a0dd29-3e85-72e8-9ba4-d5fb8f65f1d3` |
| Heroku | `househeld-prod-api` — v437 (the `heroku` git remote is PRODUCTION) |
| Sandbox testers | `aladenusiadeleke+sandbox1/2/3@gmail.com`, all US, all clean |

---

## Reading order for whoever picks this up

1. `ABSENCE_AS_EVIDENCE.md` — first. Three failures in a week, all the same move.
2. `APPLE_STATE_2_RECON.md` — **read the correction box at the top before the body.**
3. `BRIEF_APPLE_PAID_AND_GOT_NOTHING.md` — #773 in plain language.
4. This file.

**The standing lesson:** an empty result is a question, not an answer. Before
reading meaning into an absence, ask what would have written a row — and fire a
positive control in the same run.
