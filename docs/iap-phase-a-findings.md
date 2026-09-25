# IAP Phase A — Findings (Rejection 7, Guideline 2.1(b))

Submission `0b7f8248-52b0-43b0-8938-5fad08e18943` · reviewed 2026-09-25 on
iPad Air 11-inch (M3) / iPadOS 27.0 · version 1.0.0 (1.0.23).

Read-only. No edits, no commits, no branch, no PR. Evidence is file + line
against the working tree at `c03a8de`.

**One live check was blocked and it matters.** `heroku config:get` was refused
by the permission classifier, so §2 H1/H4/H8 could not be closed against the
running service. That is called out where it bites rather than papered over.

---

## Section 1 — The answer

**The screen in the screenshot is `mobile/app/(admin)/subscription/subscribe.tsx`,
not the signup paywall.** `ScreenHero title="Choose a Plan"` is at
`subscribe.tsx:515`, and the rest of the frame matches that component exactly:
Restore Purchases is disabled by `restoring || iapBusy` (`subscribe.tsx:390`) so
it greys out during a purchase, while "Subscribe on the web" is gated only on
`!selectedPlan` (`subscribe.tsx:376`) so it stays enabled — which is precisely
the combination in the reviewer's image. `(setup)/payment.tsx` cannot produce
this frame: its heading is "Start your trial" and its Apple CTA reads "Continue
to the App Store" (`payment.tsx:524, 637`).

That matters because `(admin)` is behind the master-PIN wall, and every route
into this screen is from the admin subscription surface or the lapsed banner
(`subscription/index.tsx:348,512,532,610`; `SubscriptionLapsedBanner.tsx:77`).
**The reviewer was signed into an existing, unentitled account — the demo
account — not a freshly self-registered one.**

**I cannot determine the exact error string from code alone, and I am not going
to guess one.** What I can determine, and did, is stronger and worse:

> **This screen is structurally incapable of displaying an Apple purchase
> error.** `handleApplePurchase`'s only failure surface is `setError(...)` at
> `subscribe.tsx:180`. The `error` state is never read anywhere in the select
> step — verified by reading every line of `renderSelect()`
> (`subscribe.tsx:296–399`). It is read in exactly one place, inside
> `renderResult()`'s failure branch (`subscribe.tsx:493`), which the Apple path
> never reaches. Every Apple purchase failure on this screen is therefore
> **silent**.

This is not a new class of bug in this file — it is the *same* bug that was
already found and fixed twelve lines above. `handleRestore` carries an explicit
comment saying so (`subscribe.tsx:214–218`): *"A toast, NOT `setError`. `error`
is only rendered inside the 'result' step's full-screen failure state, so
setting it while the customer is still on the plan picker displays nothing
whatsoever — silent failure."* The fix was applied to Restore and **not** to the
purchase handler beside it.

So the visible "error" Apple saw was almost certainly an **iOS system alert
raised by StoreKit itself**, not our UI — because our UI has nothing to raise.

The server-side refusals fare no better. A 409 "already bound to another
household" carries carefully written account-recovery copy
(`apple.py:99–104`), and on the purchase path that copy is produced inside
`deliverPurchase`, called from the transaction listener, whose error is
**deliberately swallowed** (`iap.ts:145–150`). It never reaches any screen.

**And the most severe defect is the opposite of the reported one.** If the
purchase does *not* throw but simply fails to entitle — which is what H1, H2,
H4 and H8 all produce — this screen renders a full-screen
**"Payment Confirmed! … Your subscription is active."** (`subscribe.tsx:470–474`):

```js
await purchaseWithApple(...);      // subscribe.tsx:173
setStep('activating');             // :174
await pollUntilEntitled();         // :175  ← return value DISCARDED
setStep('result');                 // :176
```

`resultType` still holds its `'success'` initial value (`subscribe.tsx:77`) —
it is only ever set to `'failure'` in the *Stripe* handler (`:271`) — and
`activationTimedOut` is never set on this path at all. A reviewer whose sandbox
purchase is refused by our server is told the subscription is active, returns
to a still-locked app, and files exactly the bug they filed.

The sibling screen gets this right: `(setup)/payment.tsx:326–376` checks
`pollUntilEntitled()`'s boolean, explicitly drains with `syncPendingPurchases()`,
and distinguishes delivered/failed/nothing. **That care, and its test
(`__tests__/screens/SetupPaymentApplePurchaseOutcome.test.tsx`), were written for
`(setup)/payment.tsx` only. `subscribe.tsx` — the screen the reviewer actually
used — has no purchase-path test of any kind.**

### What would determine the exact error

1. **G1 (Paid Apps Agreement).** If lapsed, `Product.products(for:)` returns
   empty and openiap throws `skuNotFound` (`OpenIapModule.swift:2060–2065`).
   Apple named this in the rejection; it is the cheapest thing to rule out.
2. **The three live Heroku values** — `APPLE_IAP_SANDBOX_UNTIL`,
   `APPLE_IAP_SANDBOX_HOUSEHOLD_IDS`, `APPLE_IAP_ENVIRONMENT`. I was blocked
   from reading them (see header). Without them H1/H4/H8 stay open.
3. **The current demo household UUID vs the allowlist.** Both seeding commands
   warn that a re-created household must be re-added
   (`create_review_demo_household.py:155`, `create_setup_walk_household.py:178`).
   A re-run that minted a new UUID silently un-allowlists the reviewer.
4. **Production `AppleNotification` row count and any `AppleBindingConflict`
   rows dated 2026-09-25.** A conflict row for the review date proves H2
   outright — `_record_conflict` writes one on every refusal (`apple.py:178–185`).

---

## Section 2 — Hypothesis disposition

| # | Verdict | Evidence |
|---|---------|----------|
| **H1** sandbox household not allowlisted | **UNDETERMINED** — blocked on live config | Path is real: `verify_signed_transaction` → `build_verifier(sandbox_for_household=household.id)` (`assn.py:472`) → `_use_sandbox_pin` (`assn.py:182–200`) → allowlist **or** window. If neither, verifier pins `Environment.PRODUCTION` (`assn.py:226`), a Sandbox JWS fails `INVALID_ENVIRONMENT`, `AssnVerificationError` → **400** (`views.py:326–327`). ★ But on the review date the repo's stated `APPLE_IAP_SANDBOX_UNTIL = 2026-10-01` would have had the window **open**, which would make H1 *not* fire — if that value is actually set on prod. Could not verify. ★ Either way the 400 lands inside `deliverPurchase` in the listener and is swallowed (`iap.ts:145–150`), so H1's symptom is **silence**, not an error. |
| **H2** already bound to another household | **CONFIRMED as a defect; UNDETERMINED as this reviewer's trigger** | Refusal is real and terminal: `apple.py:277–278` → `_CollisionDetectedError` → `AppleSubscriptionAlreadyBoundError` → **409** (`views.py:322–325`). No recovery path exists in the client. The rescue copy (`apple.py:99–104`) is discarded on **both** routes: purchase swallows it in the listener (`iap.ts:145–150`); restore collapses it to `failed` (`iap.ts:237–243, 358`) → generic toast *"We couldn't restore your purchase. Please try again."* (`subscribe.tsx:219–221`). The one message written to save this user cannot reach them. |
| **H3** already-purchased surfaced as an error | **UNDETERMINED as trigger; handling defect CONFIRMED** | openiap throws `"Finished an inactive subscription transaction. Please retry the purchase."` for an inactive sub transaction (`OpenIapModule.swift:600–606`). That message does not match `/cancel/i`, so `subscribe.tsx:179` classifies it as a hard error → `setError` → invisible (§1). No routing to restore exists. |
| **H4** environment pinned from config, not payload | **KILLED as stated — with one surviving instance** | The entitlement-bearing stamp *is* derived from the payload: `_environment_str` (`assn.py:294–323`), written at `apple.py:289`. The docstring at `assn.py:296–310` shows this exact tautology was already found and closed. ★ Two real residues: (a) there is **no production→sandbox fallback retry** — verification is one pinned attempt, so a wrong pin fails the decode outright rather than falling back as Apple documents; (b) `AppleNotification.environment` is still stamped `_expected_environment()` (`assn.py:400`) — audit field only, not an entitlement input, but it is the same shape and will mislead whoever reads that table during triage. |
| **H5** in-flight state has no terminal edge | **KILLED as literally stated; CONFIRMED in effect** | `requestPurchase` always settles: `.userCancelled` throws, `.pending` throws, all other errors `emitPurchaseError` **and** throw (`OpenIapModule.swift:441–462, 647–657`). `finally { setIapBusy(false) }` (`subscribe.tsx:183`) therefore always runs — the button is **not** permanently stuck. The longest genuine stall is `fetchAppleAccountToken`'s 60s axios timeout (`iap.ts:293`; `api.ts:305`), and the screenshot is fully consistent with a frame captured inside that window. ★ **There is no timeout on the flow as a whole** — stated plainly, as asked. And the terminal state, when it arrives, displays nothing (§1), which is the defect the reviewer actually experienced. |
| **H6** "Opening the App Store…" on the StoreKit path | **CONFIRMED** | `subscribe.tsx:347` and `payment.tsx:637` — the only two sites. On `subscribe.tsx` it is self-contradictory: idle reads "Subscribe with Apple" (in-app StoreKit sheet), busy reads "Opening the App Store…". On an app with four prior 3.1.1 rejections, the in-app purchase button announcing that it is leaving for the App Store is the worst available wording. |
| **H7** iPad / compat-mode specific | **PARTIALLY CONFIRMED** | iPhone-only confirmed: `TARGETED_DEVICE_FAMILY = 1` (`ios/HouseHeld.xcodeproj/project.pbxproj:394,425`), `"supportsTablet": false` (`app.json:13`) — so compat mode is expected, matching the scale control in the screenshot. ★ **Clipping has a concrete cause:** `subscribe.tsx:516` is a bare `<ScrollView contentContainerStyle={...}>` with **no `style`, no `flex: 1`, and no scroll-region wrapper**. Its sibling `payment.tsx` has exactly that hardening — a `scrollArea` wrapper at `flex: 1` (`payment.tsx:459, 701–703`) plus `ScrollFadeEdge` — added under a comment naming this device class verbatim: *"worst on iPad in iPhone compatibility mode"* (`payment.tsx:164–168`). The fix was made on one screen and never ported to the other. **No popover-anchor exposure:** the payment flows use only `Linking.openURL` (`externalCheckout.ts:125,187`), which needs no iPad popover source; there is no `Alert`, `ActionSheet`, `Share` or `SFSafariViewController` in them. |
| **H8** `APPLE_IAP_SANDBOX_UNTIL` expires 2026-10-01 | **CONFIRMED as a code fact; unverified as a live fact** | `_sandbox_window_open()` (`models.py:57–93`) returns False once past. For a non-allowlisted household that flips `_use_sandbox_pin` to False → Production pin → `INVALID_ENVIRONMENT` → 400 → swallowed in the listener → **silence**. Six days out from the review date. Must move before any device testing or resubmission regardless of what else is found. |

---

## Section 3 — Every defect found

| ID | Area | Severity | What breaks | Where | Review-blocking? |
|----|------|----------|-------------|-------|------------------|
| **D1** | Client / subscribe | **Critical** | A purchase that does not entitle renders **"Payment Confirmed! Your subscription is active."** `pollUntilEntitled()`'s boolean is discarded; `resultType` keeps its `'success'` default; `activationTimedOut` never set. | `subscribe.tsx:173–176, 77, 470–474` | **Yes** |
| **D2** | Client / subscribe | **Critical** | Every Apple purchase failure is silent. `setError` writes state that the select step never renders. | `subscribe.tsx:180` vs `296–399`; read only at `:493` | **Yes** |
| **D3** | Client / iap service | **High** | The 409 "already bound" account-recovery copy never reaches any screen — swallowed in the listener on purchase, collapsed to a generic toast on restore. | `iap.ts:145–150`; `iap.ts:237–243,358` → `subscribe.tsx:219–221` | **Yes** (this is H2's user-visible face) |
| **D4** | Copy / 3.1.1 | **High** | In-app StoreKit CTA says "Opening the App Store…", contradicting its own idle label and implying a link-out on a 4×-rejected-under-3.1.1 app. | `subscribe.tsx:347`; `payment.tsx:637` | **Yes** |
| **D5** | Layout / iPad | **High** | Plan card clipped under the header in compat mode: `ScrollView` has no `flex: 1` and no scroll-region wrapper; the hardening exists only on the sibling screen. | `subscribe.tsx:516` vs `payment.tsx:459,701–703,164–168` | **Yes** |
| **D6** | Config / sandbox | **High** | `APPLE_IAP_SANDBOX_UNTIL` lapses 2026-10-01 → non-allowlisted sandbox purchases fail closed and **silently**. | `models.py:57–93`; `assn.py:182–200` | **Yes** — any October review fails identically |
| **D7** | Error classification | **Medium** | Purchase errors are classified on `message` (`/cancel/i`), not `error.code`. Works today only because openiap's string happens to be *"User cancelled the purchase flow"* (`OpenIapError.swift:10`). If the envelope is absent, `fallback.message = 'Failed to request purchase'` wins (`errorMapping.ts:280`) and a plain cancel reads as a hard failure. | `iap.ts:155–156`; `subscribe.tsx:178–179`; `payment.tsx:381–382` | No — but it is a tautology that breaks the moment upstream rewords |
| **D8** | Ask-to-Buy | **Medium** | `.pending` (deferred / Ask-to-Buy) throws `"Payment was deferred (pending approval)"` — no `/cancel/i` match → treated as a hard error → invisible on `subscribe.tsx`, mislabelled *"We couldn't reach the App Store"* on `payment.tsx`. | `OpenIapModule.swift:652–654`; `OpenIapError.swift:24` | No (unless the reviewer's sandbox account has Ask-to-Buy on) |
| **D9** | Signup funnel / 3.1.1 | **High** | A brand-new user must complete an **external Stripe $1 card charge** before the Apple IAP is ever offered — the Apple CTA only renders at `step === 'consented'`. | `payment.tsx:632–641`, `393–436` | **Yes** — 3.1.1 exposure stacked on the 2.1(b) one |
| **D10** | Test coverage | **High** | `subscribe.tsx`'s purchase path has **no test**. The careful outcome handling and its test went to `(setup)/payment.tsx` only. 1307/1307 mobile and 484/484 backend subscription tests pass — none of them touch D1/D2/D3. | `__tests__/screens/` (see §A5) | Indirect — it is why D1/D2 shipped |
| **D11** | Audit field | **Low** | `AppleNotification.environment` still stamped from `_expected_environment()` rather than the payload — same tautology shape, audit-only blast radius. | `assn.py:400` | No |
| **D12** | Known issue #739 | **Low** | Client-sync path passes no `renewal_info`, so `apple_auto_renew` is permanently `True`. **Answerable from code now** — not blocked on ASSN traffic, contrary to the issue's framing. | `assn.py:484` vs `assn.py:386`, `333` | No |
| **D13** | Known issue #738 | **Low** | No Stripe/Apple double-subscription detection at bind: zero `stripe_subscription_id` references in either Apple module (verified by count). | `apple.py`, `assn.py` | No |
| **D14** | Build metadata | **Info** | `app.json` says `1.0.14`; the reviewed binary is 1.0.23 (EAS remote versioning). Do not read `app.json` as authoritative for what was reviewed. | `app.json:6` | No |
| **D15** | #744 | **Info** | `fetchProducts` has zero production callers — confirmed. **Not fatal**: `storeProduct` self-heals via `Product.products(for:)` (`OpenIapModule.swift:2056–2067`). Consequence is that prices shown are backend USD strings, never Apple storefront values, and product unavailability is not detected until purchase time. | `iap.ts:248` (no callers); `subscriptionStore.ts:64–85` | No |

---

## Section 4 — Proposed Phase B scope

**Do not start any of this.** Estimates are build + test, excluding review.

### Review-blocking

| Order | Item | Est. |
|-------|------|------|
| 1 | **D6** — extend `APPLE_IAP_SANDBOX_UNTIL` (config only, no deploy). Must precede *all* device testing. | 5 min (Leke) |
| 2 | **D1 + D2** — make `subscribe.tsx`'s Apple path honest: consume `pollUntilEntitled()`'s boolean, set `resultType`/`activationTimedOut`, and route failure to a surface that actually renders. Port the `(setup)/payment.tsx:326–376` drain-and-distinguish block. | 3–4 h |
| 3 | **D3** — surface the 409 account-recovery copy on both purchase and restore. Requires plumbing the server's `code` out of `deliverPurchase` instead of swallowing it. | 2–3 h |
| 4 | **D4** — CTA copy: in-flight label to "Contacting the App Store…" or "Confirming with Apple…" on both sites. | 30 min |
| 5 | **D5** — port the `scrollArea` flex wrapper + `ScrollFadeEdge` from `payment.tsx` to `subscribe.tsx`. | 1 h |
| 6 | **D10** — tests for `subscribe.tsx`'s purchase path covering: entitled, not-entitled, 409, cancel, deferred. This is the gate that would have caught D1/D2. | 2–3 h |
| 7 | **D9** — decide and implement the funnel order. Scope call for Leke, not CC: either offer the Apple IAP before the $1, or justify the current order to Apple in the notes. | scope call |

### Should-fix, not blocking

| Item | Est. |
|------|------|
| **D7** — classify on `error.code`, not `message`, at all three sites. | 1 h |
| **D8** — give `.pending` / Ask-to-Buy its own branch and honest copy. | 1 h |
| **D11** — stamp `AppleNotification.environment` from the payload. | 30 min |
| **H4(a)** — production→sandbox verification fallback, so environment is an output of verification rather than a pinned input. Larger change; sequence after the blocking set. | 4–6 h |
| **D12 / #739**, **D13 / #738** — per their issues; both post-launch. | per issue |

---

## Section 5 — Hardware proof protocol

The thing that has failed twice is shipping without device evidence on the green
path. This protocol proves it, and deliberately exercises the H2 state.

### Preconditions (Leke, before any of it)

- **G1** Paid Applications Agreement **Active** — Apple named it. Nothing below
  is meaningful until this is confirmed. Account-holder action → Richard.
- **G2** Record both product states (6812063151, 6812062862) and group 22385200.
- **G3** **Three** unused sandbox Apple IDs, not two — Run C consumes one
  irreversibly (see below).
- **D6** `APPLE_IAP_SANDBOX_UNTIL` extended **first**. Every run below fails
  silently otherwise, and silence is exactly what we are trying to stop.

### Build

Internal-distribution EAS build, **Release** configuration, **development**
provisioning profile. Do not attempt a Debug build — the 28 undefined RN Fabric
symbols are pre-existing and out of scope.

★ **Honest answer on the Settings → Developer question:** the sandbox-account
row appears because the device has been *provisioned for development*, which a
development provisioning profile does deliver — the profile, not the build
configuration, is what installs the developer entitlement. A Release build
signed with a development profile should therefore expose it. **I have not
verified this on this hardware and it is not safe to assume.** Check for the row
before Run A; if it is absent, fall back to signing into the sandbox account at
the StoreKit prompt during purchase, which does not require the Settings row.

### Runs

**Run A — the never-proven green path.** Fresh sandbox Apple ID #1, fresh app
account via signup. Walk the *whole* funnel: signup → $1 Stripe consent →
`(setup)/payment` at `consented` → Apple purchase → entitled → `/(setup)/complete`.
Capture: the StoreKit sheet, the post-purchase screen, and the entitlement state
*from the server* (`GET /subscriptions/me/`), not from the UI. **The UI saying
"confirmed" is not evidence — D1 is precisely the UI lying about this.**

**Run B — the reviewer's actual path.** Demo account
(`review@demo.household`), sandbox Apple ID #2, via `(admin)/subscription` →
"Choose a Plan". This is the screen in the screenshot and the one with no test.
Confirm the layout is not clipped in compat mode — run it on an **iPad**, not an
iPhone, since that is what Apple reviewed on.

**Run C — H2 on purpose.** *A guard that has never failed on purpose is not
known to work.* Take the Apple ID from Run A (already bound to household A),
sign into a **different** app account, and attempt to purchase. Expected: 409,
and the user sees the account-recovery copy. Today it shows nothing (D3) — so
this run must be re-executed after the fix, and its pass condition is the copy
appearing on screen, not the server log.

★ This consumes Apple ID #1's clean trial eligibility permanently. That is why
G3 asks for three, and why Run C is ordered last.

**Run D — regression.** Web/Stripe checkout on iOS and the Android link-out,
confirming the IAP work did not disturb them.

### Exit criteria

All four runs, on iPad hardware, with server-side entitlement confirmation for
each — plus Run C re-executed post-fix. No run passes on UI text alone.

---

## Appendix A5 — Regression sweep results

| Check | Result |
|-------|--------|
| Backend subscriptions suite | **484 passed** (`pytest apps/subscriptions/tests/`, 14.4s). The 75% coverage line fails only because a subset was run — not a regression. |
| Mobile suite | **1307 passed / 192 suites**, full run. |
| `SubscribeExternalReturn.test.tsx` under `-t` filter | Failed under name-filtered runs, **passes in isolation and in the full run**. Cross-test contamination via `runToken` module state in `externalCheckoutStore.ts:57`. Test-harness artifact, not a product defect — worth a note, not a fix. |
| `is_entitled` OR across providers | Intact — `models.py:407`, `stripe_entitled or apple_entitled`. Apple column does not touch Stripe evaluation (`models.py:343–345`). |
| Stripe `successUrl` / bounce handoff | Unchanged — `buildBounceSuccessUrl('resubscribe')` / `('setup')`, `subscribe.tsx:62`, `payment.tsx:89`. The retired `https` successUrl is still retired and pinned by criterion 1 of `SubscribeExternalReturn.test.tsx`. |
| Android external-links path | Unchanged — `playLinkOut.ts`; fail-closed branch intact at `subscribe.tsx:260–263` and `payment.tsx:424–429`. |
| Restore re-binds a released binding | Yes — `restore()` → `syncPendingPurchases()` → `deliverPurchase` → `bind_transaction`. `onlyIncludeActiveItemsIOS` default preserved (`iap.ts:206–225`). |
| Restore in the H2 state | **Defective** — collapses to `{status:'failed'}` → generic toast. See D3. |
| Double-credit guards | Unique constraints intact — `gamification/models.py:57,72,136,148,158`. Untouched by the Apple work. |
| Day-index convention | **Untouched and not "fixed."** `recurrence.py:37` still `isoweekday() % 7` (JS Sunday=0); `AllowanceConfig.day_of_week` remains Python Monday=0. Deliberately different. |

## Appendix — versions, verbatim

- `expo-iap` **5.6.0** — `mobile/package.json:35`, confirmed in
  `package-lock.json` (`node_modules/expo-iap`, resolved to the 5.6.0 tarball).
- `openiap` **3.4.0** — `ios/Podfile.lock:225,326`. Swift source is vendored at
  `ios/Pods/openiap/packages/apple/Sources/`, so every native claim above is
  read from the code that is actually compiled into the binary, not from docs.
- `requestPurchase` contract, verbatim (`expo-iap/src/index.ts:963–964`):
  *"The result is delivered through `purchaseUpdatedListener` — NOT the return
  value."* ★ On iOS 5.6.0 the promise nonetheless **does** carry the purchase
  (`index.ts:1030–1050`) and **does** reject on every error path, which is why
  H5-as-stated is killed.
