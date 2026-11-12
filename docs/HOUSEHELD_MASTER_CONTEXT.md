# HouseHeld — Master Context

**Assembled 2026-10-05. Updated 2026-10-12:** Apple approved 1.0.0 (build
1.0.25), the reviewer's purchase is confirmed, #729 is closed, and the plan for
release and 1.0.1 is set (§7, §8). Hand this to a fresh session. It carries the project,
the way of working, the standing rules, everything learned the hard way, and
what is open right now.

Read it all before acting. The expensive mistakes on this project have come from
acting on a plausible reading rather than a verified one.

---

## 1. What this is

HouseHeld is a gamified family chore-management app — Netflix-style profile
switching, XP and levelling, badges, a reward shop, allowance distribution, and
parent approval workflows.

**Who's who:**

| | |
|---|---|
| **Leke** (Paul Adeleke, paul@benmore.tech) | Lead and sole developer, Benmore Technologies. GitHub @AdelekeAP. Lagos. |
| **Bryson Scales** | Client, House Held LLC. Product direction and QA. Play Console owner. His answers are taken literally. |
| **Richard Buehling** | Benmore CEO. Final scope authority and all legal/business calls — COPPA, Stripe live-mode, Kids Category, pricing, spending. Replaced Leo (out since Apr 2026). |
| **CC** | Claude Code, the execution agent. Builds locally in Leke's terminal, runs the full build/release chain including Heroku. |

**Scope:** Tier 1, MVP only. No V2 features — no routines, no multi-step
tutorials. Ignore any Tier 2/Full references in older docs.

**Stack:** React Native / Expo SDK 54, Expo Router, Zustand, TypeScript on the
front; Django 5.x / DRF / PostgreSQL on Heroku behind it. EAS for builds and
OTA, Expo Push for notifications, Stripe for web checkout, StoreKit for iOS IAP,
server-mediated S3 for photos, Resend for transactional email.

**Infrastructure:**

```
production   househeld-prod-api        www.househeld.app
staging      househeld-staging-api     househeld-staging-api-cba06b620c57.herokuapp.com
```

★ The `heroku` git remote in the repo points at **production**. There is no
staging remote — staging is pushed by URL. A reflexive `git push heroku` deploys
prod.

---

## 2. How Leke works, and what he expects

- **One PR in flight at a time.** No parallel sessions, no "merge X before Y"
  sequencing, no side-prompts. Side work surfaces after the active PR merges, or
  gets folded into it on request.
- **Phase A diagnosis first, no code.** Leke locks scope from the findings, then
  CC builds and holds. Leke merges.
- **CC does not merge to main.** Narrow one-time exceptions get granted
  explicitly, per release, and are recorded as deviations.
- **Irreversible actions stop and ask**: production deploys, ASC submissions,
  production config writes, production data mutations. Everything else inside
  locked scope, take initiative.
- **Verify from artefacts, not source trees or inference.** Leke pushes back
  hard on conclusions asserted without verification, and expects the same
  discipline back.
- **Check before asking.** Only ask when something genuinely cannot be found out
  from files, data, or read-only commands.
- **Relay instructions are copy-paste markdown** — a fenced block for short
  hand-offs, an `.md` file for full specs. Never buried in prose bullets.
- **Documents for humans** (PDFs, Word, reports): Times New Roman, dark font
  colours, Benmore logo. Standing instruction from Richard.
- Backend deploys before OTA, always. Risk tiers: 0 decorative, 1 standard
  feature, 2 sensitive. Backend carries a 75% coverage gate.

---

## 3. ★ The standing pattern — absence as evidence

**This is the single most useful thing in this document.** Every serious defect
and every serious misdiagnosis on this project has been the same shape: **a
check that could not fail for the reason it existed**, or a field that looks
authoritative for a question it cannot answer.

Eight recorded faces:

| # | The trap |
|---|---|
| 1 | `READY_TO_SUBMIT` on the ASC API reads identically for "never attached" and "attached, reviewed, rejected, reverted" |
| 2 | `merge_commit_sha` is populated on any mergeable **open** PR — a test-merge preview, not evidence of a merge |
| 3 | "No rows on the success path" read as "that path never runs", when the success path simply had no instrument |
| 4 | `updated_at` never moves on an Apple bind, because `save(update_fields=[...])` excludes it — so "ten days stale" proved nothing |
| 5 | A test that patched the unit under test. Green for two weeks while the named behaviour did not exist |
| 6 | A precondition verified as true and consumed a day later, after it had expired |
| 7 | `pk_test_ = 0` in the bundle read as "live mode". It meant "no client-side Stripe" — `pk_live_` was equally 0, and that asymmetry was the tell |
| 8 | `device_model` empty on all 25 client-error rows because `Platform.constants.model` resolves null — the one field that would have separated reviewer from simulator |

**The positive case, and the lesson:** `drain-empty queue=0` — the first such
row ever written — answered in one row what a whole recon document failed to
determine at all. *The way out of an uninterpretable absence is not better
analysis. It is an instrument on the empty path.*

**The discipline:** before trusting any check, ask *could this have passed if
the thing it checks were broken?* And before trusting any zero, ask *what would
have written a row here?* Run a positive control. A bare zero from a query
proves nothing about whether the query worked.

Documented at `docs/sweeps/ABSENCE_AS_EVIDENCE.md`.

---

## 4. Technical landmines — do not relearn these

**Git / release state.** This repo squash-merges every release, so develop's
commits never become ancestors of main even when their content shipped.
"Is it released?" is answered by **content diff**
(`git diff origin/main...origin/develop --stat` empty = in sync), **never** by
`git merge-base --is-ancestor`, which reports false-unreleased.

**Day-index convention.** The chore evaluator uses JS convention (Sunday=0) via
`isoweekday()%7`. `AllowanceConfig.day_of_week` deliberately uses Python
convention (Monday=0). **These are different on purpose. Never "align" them.**

**Binary vs OTA.** `react-native-svg`, `lottie-react-native`,
`react-native-pager-view` and the Lottie native module are **absent from the
binary** and cannot be used in an OTA. App icons compile in and can never be
OTA'd. Available and OTA-safe: `@expo/vector-icons`, `react-native-reanimated`,
`expo-linear-gradient`, `expo-constants`, `expo-font`, `expo-image`,
`react-native-gesture-handler`.

★ **An OTA never reaches a new install's first session.** Read from the 1.0.25
archive's `Expo.plist`, not assumed: `EXUpdatesLaunchWaitMs = 0`,
`EXUpdatesCheckOnLaunch = ALWAYS`. A fresh install runs the **embedded** bundle,
downloads any OTA in the background, and applies it on the next **cold** launch.
Backgrounding and returning doesn't count, and iOS can keep an app suspended for
days. No app code fetches and applies an update on launch: the only `Updates.*`
call is `reloadAsync` behind ErrorBoundary's "Reload app" button. So onboarding
and the purchase-return screen always show the binary's version on a first run,
**for every new user, until a binary carries the change.** Any fix (option C: a
launch-time check, download and reload, gated on "no account yet") must itself
ship in a binary. 1.0.25 was a **local** build: it isn't in `eas build:list`,
and the archives are in `~/Library/Developer/Xcode/Archives/2026-09-2{8,9}/`.

**Android is the same** (verified 2026-10-12 from the vc7 AAB's compiled
manifest, not from config): `EXPO_UPDATES_LAUNCH_WAIT_MS = 0`,
`EXPO_UPDATES_CHECK_ON_LAUNCH = ALWAYS`, channel `production`.

★ **Once option C ships (PR #792; first binaries: iOS 1.0.1 and the next
Android versionCode), any production OTA reaches App Review's FIRST session.**
A reviewer's fresh install has no account, so option C checks, downloads and
applies the latest production OTA before onboarding. Before option C, an OTA
published mid-review reached the reviewer only on a later cold launch. After
it, the reviewer reviews the OTA from the first screen. **So the no-OTA-
during-review rule becomes stricter, not looser:** treat every `eas update`
to `production` while a submission is in review as changing what the
reviewer sees immediately.

**Reward economy.** "Approved-is-final" is the only model where the DB-level
unique constraints hold — any clawback path breaks it. Use `Promise.allSettled`,
not `Promise.all`, for partial-failure tolerance in bulk operations.

**Stripe on web** uses a full-page redirect that destroys React state (unlike
native PaymentSheet), so multi-step flows must encode remaining queue state into
the redirect URL.

**Heroku.** `heroku config:set` echoes stale values — read twice, trust the
second. A release command still running means a config change hasn't applied
yet. `heroku rollback` restores the slug and config but **never the database**,
so migrations survive a rollback. `WEB_CONCURRENCY=2` is set by the buildpack
and invisible to `heroku config:get`.

**EAS.** `eas.json` and the working tree — **not** committed git state — are
what get uploaded, because `requireCommit` defaults false. `build:view` reports
HEAD, which is not necessarily what was archived. Any build failure after
version resolution burns a remote version number, quota exhaustion included.
`eas submit` reporting success does not mean Apple has the build — it has lagged
~120 seconds. `--local` needs fastlane and the Apple WWDR G3 intermediate
installed.

**Apple / ASC.**
- `CFBundleShortVersionString` (marketing version, currently 1.0.0) lives in
  **`ios/HouseHeld/Info.plist`**, not `project.pbxproj` where `MARKETING_VERSION`
  is inert. `CFBundleVersion` is the build number and EAS owns it under
  `appVersionSource: remote`. **Confusing these cost a whole binary.**
- Hermes bundles mix UTF-8 and UTF-16 — strings with em dashes or smart quotes
  are UTF-16LE. A UTF-8-only grep misses them. Always sweep three encodings and
  run a positive control.
- `isOrEverWasMadeForKids` can't distinguish current Kids Category state — use
  `kidsAgeBand`.
- ASC API tokens cap at 20 minutes; a longer `exp` returns 401, which reads
  identically to "still processing".
- **The ASC resubmit is two steps.** On a rejected submission, `Update Review`
  on the version page *stages* — it moves the version item back to
  `READY_FOR_REVIEW` and attaches the build. `Resubmit to App Review` on the
  submission page is what actually *sends*. The first looks like it did nothing.
  This cost an hour.
- Subscriptions attached to a submission show "Add for Review" **disabled** —
  that means already attached, not broken.
- Documented: product metadata changes can take **up to 1 hour** to appear in
  sandbox (App Store Connect Help). Whether a review-state transition counts as
  a metadata change is **not** documented.

- ★ **US-only availability is deliberate and load-bearing.** 174 of 175
  territories are `CANNOT_SELL` and `availableInNewTerritories` is false. It is
  the **only** region gate for the external-purchase link-out: the app has no
  region check of its own, Stripe has no `automatic_tax`, and web prices are
  hardcoded in USD. The subscriptions are priced in 175 territories, so that
  mismatch is expected. Don't widen territories without the expansion checklist
  in `docs/sweeps/APPLE_3_1_1_PAYMENT_OPTIONS_RECON.md` / `APPLE_KIDS_1_3_RECON.md`.

**Auth tokens.** An `OutstandingToken` row means a **login OR a refresh**:
rotation (`ROTATE_REFRESH_TOKENS` + `BLACKLIST_AFTER_ROTATION`) writes one too.
Tell them apart by the paired blacklist: a refresh blacklists the old token at
the same instant, and a login has no such pair. For an existing account,
`LoginView` (password) is the only fresh mint. The PIN check issues no tokens.
`owner.last_login` moves on login only.

**Demo reset** is intentionally hard-disabled in production.

---

## 5. Rejection 7 — the full arc

**The rejection:** Guideline 2.1(b), 25 Sep 2026, submission
`0b7f8248-52b0-43b0-8938-5fad08e18943`, reviewed on iPad Air 11-inch (M3) /
iPadOS 27, build 1.0.23. *"An error appeared when we tried to purchase the
Subscriptions."*

**What the reviewer's session actually showed:** login 10:56:21 → master PIN
10:56:51 → paywall 10:57:12 → account-token 200 at 10:57:15 → account-token 200
at 10:58:10 (55s later) → session ends. `/apple/sync/` called **zero times,
ever**. Zero `AppleNotification` rows. **StoreKit never produced a transaction.**

**What was found and fixed:**

An Apple ID whose subscription was bound to *another* household taps Subscribe →
StoreKit returns the pre-existing transaction → `transactionCreated: true` →
screen advances → polls find no entitlement → drain syncs → **server binds to
the incumbent household, not the caller** → returns 200 → client reads 200 as
success, calls `finishTransaction`, shows "Payment Received" → Refresh loops
forever.

**#773 was the core defect:** the server's collision check compared a value
against itself, so it could never fire. `resolve_household` answers *"whose
series is this?"* — right for a notification, wrong for a client sync. Real
customer outcome: **pays, receives nothing, and Apple never replays the
transaction because the client already finished it.** Fixed server-side (#776)
and client-side (#778).

**Five PRs shipped:** #760 (error visibility), #761 (client-error endpoint +
production→sandbox fallback + environment stamp + tri-state auto-renew), #766
(the four-state matrix), #769 (drain instrument), #774
(`originalTransactionId` instrument), #776, #778, #781 (XP guard).

**The four-state matrix** — an Apple ID arrives in exactly one of four states and
all four must terminate somewhere sane:
1. Never purchased → purchase completes, entitled.
2. **Already owns it** → detect, restore, bind, entitle. Not an error.
3. Owned by a different household → the 409 recovery copy, visible.
4. Ask-to-Buy deferred → honest wait state.

Two rules underneath: **entitlement comes from the server, never inferred
client-side**; **every flow has a terminal state for "nothing happened"**.

**Ruled out — do not relitigate:** sandbox allowlist, binding collision as the
rejection-7 cause, environment pinning, no-terminal-state, window expiry,
account-token gating, Paid Apps Agreement (Active Jun 2026 – May 2027),
"IAPs not attached" (the ASC UI showed Items Submitted (4)).

★ **Rejection 7's actual cause is still UNPROVEN.** #773 was real and is fixed,
but that chain always produces `/apple/sync/` calls and the reviewer's log shows
zero. The leading remaining hypothesis is that StoreKit served no purchasable
product in the reviewer's sandbox — invisible in 1.0.23 because `fetchProducts`
had no callers. D16's preflight now records that as `preflight-missing-sku`.
**Never let "we fixed the 2.1(b) cause" become established.**

**Update 2026-10-12:** 1.0.25's reviewer hit an empty product list **7 minutes
after submission** (9-29 15:26Z), inside the first hour after submission. It
had cleared by 10-07, when the same reviewer purchased successfully (§7).
Rejection 7's reviewer may have hit the same window. That is **consistent, not
proven**: 1.0.23 had no preflight check, so it left no row either way.

---

## 6. Run A — the first verified purchase in the project's history

29 Sep 2026. Household `1e4c919d`, StoreKit transaction `2000001244016363` on
series `2000001236861649`, server-verified, entitled, `SUBSCRIBED/RESUBSCRIBE`
notification received and recorded.

Across all seven prior rounds, **nobody had ever watched an Apple purchase
complete end to end.** Every attempt had hit a refusal path.

★ **Apple REUSED the series** rather than minting a new one. Had the old binding
still been in place, that purchase would have hit the 409 and looked like the
fix failing rather than test residue. Releasing it first was the difference
between a pass and a false negative.

**Run C was dropped** — the sandbox subscription lapsed between baseline and
test, and a re-subscribe had roughly even odds of minting a new series and
"passing" having tested nothing. The six backend tests construct the real
condition and fail without the fix; that is the coverage kept.

**Run D passed on device** by forging
`househeld://payment-return?flow=resubscribe&status=success` with an unentitled
household — screen correctly read "Still Confirming", never "Payment Received".
No live charge needed, and it tested the changed branch more directly than
paying would have.

★ **A binding conflict row exists** — 29 Sep 14:12:01, incumbent `1e4c919d`,
claimant `926370e8`, source `client_sync`. First one ever written. That is
#773's guard firing correctly on real traffic, by accident, when Run D's login
triggered a launch drain.

---

## 7. Where things stand right now

**Apple: APPROVED, not yet live.** From the API on 2026-10-07: version 1.0.0
(`741b13a7`, build 1.0.25) is `PENDING_DEVELOPER_RELEASE` with
`releaseType: MANUAL`, so it **will not release itself**. Leke presses "Release
This Version" in ASC. No phased release is configured. Both subscriptions
(`6812063151` monthly, `6812062862` annual) are `APPROVED`. Submission
`0b7f8248` is `COMPLETE`, and all four items are `APPROVED` (`6|…` is the
version; `18|…` ×2 and `19|…` are the subscription items, inferred, because the
items endpoint can't `include` subscriptions). "Live" means `appStoreState ==
READY_FOR_SALE`. Check that, not the approval email.

★★ **The reviewer completed a purchase during review. Confirmed.** Leke
confirmed nobody on the team has signed into `review@` since submission.
2026-10-07: password login 21:03:30Z → **monthly failed** with "Unable to
Complete Request" (21:04:56Z, StoreKit's generic error, nothing reached
`/apple/sync/`) → **annual succeeded** 29 s later (21:05:25Z), USA storefront.
It was a new series (`otid == txn == 2000001247438171`), verified server-side
and bound to `f2a6f171` with **zero binding conflicts**. Staging (where the
Sandbox ASSN URL points) got `SUBSCRIBED/INITIAL_BUY` at 21:05:15Z, then a daily
`DID_RENEW`. **The first evidence in seven rejections that a reviewer completed
the purchase flow.** The monthly failure is unexplained. A reviewer who stopped
there would have had a 2.1(b) case, so watch it in 1.0.1's review. Full record:
`docs/SESSION_RECORD_REJECTION_7_TO_SUBMISSION.md` §8.

**Google Play:** Submission 2 has read "In review" since 22 Sep. Nothing wrong
at our end — no policy message, nothing incomplete, managed publishing confirmed
*not* the cause. Attributed to the families/child-safety queue (Parenting
category, 6+ target age). versionCode 7, version name 1.0.14.

**Resolved (was an open watch):** the two `preflight-missing-sku` rows at
15:26:52 and 15:27:22 on 29 Sep (`f2a6f171`, USA) were **Apple's reviewer**,
7 minutes after submission. The 15:25:29 token was a **password login**, not a
refresh (no paired blacklist; see §4 *Auth tokens*), so the simulator
explanation is ruled out. The count never climbed. It cleared by 10-07, and the
same reviewer purchased. For 1.0.1's review: **an empty product list in the
first hour after submission is expected.** Read these rows by date before
treating them as a regression.

★ **A simulator CANNOT bind.** Simulator StoreKit transactions are signed by
Xcode's local test certificate and cannot pass `verify_signed_transaction`
against Apple's roots. So simulator activity can write noise rows but can never
entitle a household. The demo account is structurally safe from it.

**`scripts/prereview_check.sh`** is the standing verification — demo household
entitlement fields, credentials, profiles, new drain rows, conflicts, resolver
with a positive control, sandbox window, submission and product states. Run it
any time; it exits non-zero on failure.

### Standing rules

- ★ **No-production-OTA rule: LIFTED 2026-10-12.** 1.0.0 is `READY_FOR_SALE`.
  The ASC API read it at 10:56:33Z, and the US storefront's
  `currentVersionReleaseDate` is 10:37:10Z. Production OTAs are allowed again.
  **It comes back for 1.0.1's review window** (from submission until 1.0.1 is
  `READY_FOR_SALE`), because an OTA reaches the reviewer's device: 1.0.25
  carries `expo-channel-name: production`.
  ★ Every production OTA group goes to **both** platforms, so it also reaches
  Android vc7 (1.0.14) devices. Walk any production OTA on Android as well as
  iOS.
- ★ **Any change to the Android checkout's LOGIC passes G-PLAY-PAUSE before it
  reaches Android users, OTA included** (the gate is in §8). Refined by Leke
  2026-11-09.
  - "Checkout logic" means `playLinkOut.ts`, `externalCheckout.ts`, expo-iap,
    and the subscribe/payment screens' redirect and return handling — their
    handlers, hooks, AppState listeners, timers and navigation. The gate exists
    to protect that timing logic.
  - ★ **Styling-only changes to checkout screens do NOT need the gate.** They
    need two things instead, both recorded in the PR:
    1. **Diff proof.** Show the diff for every checkout-screen file touched
       (subscription, subscribe, history, payment, setup-complete) and any shared
       component they render (e.g. `ScreenHero`). Nothing in handlers, hooks,
       AppState listeners, timers or navigation may change. If anything beyond
       styling changed, it is a logic change: stop and run the gate.
    2. **Visual check** on Android at font scale 1.3 + a larger display size
       (`wm density`), and on an iPhone SE at Accessibility XL: on Subscription
       and Subscribe the plan picker and "Continue in browser" are fully visible
       and tappable with nothing overlapping; on Setup Complete both buttons are
       reachable.
  - First applied: layout audit batch 2 (header title cap on the subscription
    screens via `ScreenHero`; Setup Complete content made scrollable).
  - Why: on 2026-10-14, #810 reached Android users through a production OTA
    before the gate had run. The gate then caught a false "Checkout Not
    Completed" shown while Stripe's page was open.
  - Server data showed no real user hit it (2 Android link-out tokens ever,
    both from gate runs). That was luck, not process.
  - An Android-only OTA (`eas update --platform android`) is allowed while iOS
    is in review, but only after this gate.
- **HouseHeld stays deleted from Leke's phone.** A launch drain under the demo
  household could re-bind and re-entitle it, which hides the IAP from the
  reviewer — that is how an earlier round was lost.
- **Gate 4a is perishable.** The demo household must be verified unentitled as
  the *last* action before any submit, with the wall-clock time recorded. Never
  early.
- ★ **Before 1.0.1's submission:** `f2a6f171` now holds the reviewer's series
  `2000001247438171`, which is still renewing daily in sandbox. Production shows
  it expired on 10-08 only because no client sync has happened since. The
  household is allow-listed, so one sync from that Apple ID re-entitles it and
  hides the paywall from the next reviewer. Release that binding as part of
  Gate 4a.
- The other rules above (phone, Gate 4a) apply again for the 1.0.1 review.
- ★ **Option C tightens the no-OTA-in-review rule.** From the first binary
  carrying option C (#792), a production OTA lands in a reviewer's first
  session, not on a later cold launch (§4). No `eas update` to `production`
  while any submission is in review, with no exceptions for "small" changes.
- ★ **GitHub Actions is OFF; every merge is gated locally (since 2026-11-09).**
  Leke disabled Mobile CI, Backend CI, Secrets Scan and Claude Code to save
  Actions minutes. The local gate before every merge: `npm run lint` (0
  errors), `npm run type-check`, `npm run format:check`, `TZ=UTC npx jest`,
  gitleaks, plus ruff/mypy/pytest when `backend/` is touched; results go in the
  PR description. Only Dependabot Updates and Dependency Graph remain active:
  GitHub refuses to disable them (HTTP 422).
- ★ **"Deploy Mobile Web (Vercel)" is disabled ON PURPOSE (2026-11-10).** It had
  failed on every push to `main` since 2026-10-14 with "Could not retrieve
  Project Settings" (last success 2026-09-26, fe070ff): the stored
  `VERCEL_TOKEN` (set 2026-04-23) authenticates but can no longer reach the
  project. The web project is `househeld-web`
  (`prj_rAvSH13L9Rd3NLmXN0HRqyLUmYip`) in the Vercel team
  `benmore-technologies` (`team_U3SlqsBe12b035gyoOM4VFrH`), set up by Richard
  Buehling on 2026-04-17; paul@benmore.tech is not a member (dashboard 404)
  and Leke's personal Vercel account cannot see the team. **Re-enable it**
  (`gh workflow enable 338955551`) once a new `VERCEL_TOKEN` with
  benmore-technologies team access is set; `VERCEL_ORG_ID` and
  `VERCEL_PROJECT_ID` are probably still correct. Until then the live
  househeld-web.vercel.app / app.househeld.app pages are the 09-26 build, so
  any change to `mobile/app/checkout.tsx` or `payment-return.tsx` is NOT live
  on the web.

### Credentials and IDs

```
Demo (in review notes)  review@demo.household / password + PIN: see docs/sweeps/APPLE_IAP_HANDOFF.md (gitignored)
                        household f2a6f171-bed4-4700-b898-6312f43a93b3
                        profiles: Dad (admin), Emma (member)
Run A household         1e4c919d  — holds series 2000001236861649; sandbox sub expired 2026-09-30
Run D household         926370e8  setupwalk@demo.household / password + PIN: not in the repo; see the local 5 Oct original
Sandbox testers         aladenusiadeleke+sandbox1/2/3@gmail.com — all US, all unused
ASC                     app 6769126579, subscription group 22385200
Apple Developer         team A47HC88C6D, House Held LLC
TestFlight              paul@benmore.tech is the only working tester;
                        internal group house-heldv1 cannot take arbitrary emails
APPLE_IAP_SANDBOX_UNTIL UNSET (closed 2026-10-12, release v440, #729)
Allow-list               384e27af…, f2a6f171… (review@), 926370e8…  (kept)
```

★ `create_review_demo_household` prints credentials **once** and a re-run mints a
new household UUID, silently invalidating the review notes. Verify before
submitting, never trust a written line.

---

## 8. Open work, in priority order

**The plan (agreed 2026-10-12):**
1. ~~Close #729~~ — **done**, see below.
2. ~~Release 1.0.0~~ — **done 2026-10-12.** `READY_FOR_SALE` from the API; on
   sale 10:37:10Z (storefront). Android 1.0.14 / vc7 approved 9 Oct, verdict
   "publish as-is" (`docs/sweeps/ANDROID_PREPUBLISH_CHECK.md`), published by
   Leke 2026-10-13.
3. **OTA for returning users:** `fix/onboarding-copy-trial-string` ("Your trial
   is active" → "Your subscription is active") and the UI polish. The three bare
   screens are "Welcome back, what should we call you", "You're all set!" and the
   "Still Confirming" return screen; backlog at `docs/UI_POLISH_BACKLOG.md`,
   OTA-safe toolkit only. ★ Because of the first-launch finding (§4), these
   **never** reach a new install's first session from an OTA, and all three are
   first-session screens.
4. **1.0.1 binary = UI polish built in + sweep fixes + option C** (the
   launch-time check, download and reload, gated on "no account yet"), so later
   OTAs also reach the first session. A new review: the Gate 4a and binding
   release rules above apply.

Rejected: pulling the approved 1.0.0 back ("Developer Reject") to put the polish
in before release. That's an 8th review for UI polish.

**1.0.1 pre-submission gate — named items** (each one checked, and the result
recorded with the time, before anything is submitted):

- ★ **G-PLAY-PAUSE — the Play link-out time limit doesn't fire on Play's own
  screen** (S-40, PR #810, added 2026-10-14). The link-out now has one 15-second
  limit over connect → availability → token → launch. Play's launch call
  resolves only after the parent answers Play's "leaving Google Play" screen, so
  the limit is built to **pause while the app is in the background** and assumes
  Play's screen puts it there. That assumption can't be tested on a sideloaded
  build: Play grants the external-link permission only to Play-installed apps,
  so a sideloaded build never reaches Play's screen.
  - **When:** once the new Android build is on the internal testing track.
  - **How:** install it **from Play** on the `househeld_play` emulator. Sign in
    as a household with no subscription → Subscription → Subscribe → Continue →
    "Continue in browser". When Play's screen opens, wait **at least 45 s**,
    then continue.
  - **Pass:** the checkout page opens, and back in the app there is no
    "Checkout Not Completed".
    - ★ Return through **both** the app switcher **and** the launcher icon.
      They behave differently (see the launcher-icon spinner in §8).
    - ★ Don't use Sentry as evidence. Mobile `captureException` is a no-op
      shim with no Sentry SDK in the app, so "no event" proves nothing.
      Production exposure is read from `AndroidLinkToken` rows instead.
  - **Control first:** the same flow, continuing on Play's screen at once,
    reaches the checkout page. Without it, a pass can't be told apart from a
    build where the link-out doesn't work at all.
  - **Fail** = the limit fired under Play's screen, so Play's screen doesn't
    background the app. The limit then needs a different signal before 1.0.1
    ships. Don't submit.
  - **Result, 2026-10-14:**
    - **FAILED on 1.0.15 (vc8).** Stripe opened on top of "Checkout Not
      Completed". The limit fired on the app's return to the foreground, before
      Play delivered its result.
    - Fixed in #821: once the hand-off starts, only Play's answer can end the
      attempt. Shipped as an Android-only OTA and in 1.0.16.
    - **PASSED on 1.0.16 (vc9) at 19:06Z:** the control, plus about 5 min on
      Play's screen.
  - ★ **The emulator needs re-setup for every run.** `househeld_play` boots
    from a quickboot snapshot taken before any of the setup below, so a
    shutdown (or a `-no-snapshot-save` start) loses all of it:
    - Leke's Play sign-in (`aladenusiadeleke@`; Leke signs in);
    - the build installed from Play;
    - the Billing Lab sign-in and Country US. That configuration also
      **expires about 2 h after activation** while running, so reactivate it
      right before testing;
    - Chrome's first-run screen ("Stay signed out" needs Leke's OK, because it
      accepts terms).
    - Budget for all of it before each gate run.

**Android checkout: launcher-icon return leaves a spinner** (found in
G-PLAY-PAUSE 2026-10-14; follow-up, not this round; full write-up in
`docs/sweeps/APP_SWEEP_FINDINGS.md`, S-41). Coming back from Stripe through
the **launcher icon** leaves "Opening secure checkout…" up indefinitely.
- Cause: MainActivity is `singleTask`, so the launcher intent finishes Play
  Billing's `ProxyBillingActivityV2` before Play's result is delivered.
  `launchExternalLinkAndroid` never settles, so `begin()` never runs.
- The app switcher works, hardware Back escapes, and the paid path is
  unaffected (deep link).
- Pre-existing: #810 had turned it into a false failure, and #821 made it
  visible again.
- Proposed fix: `begin()` when the hand-off starts. **It must pass G-PLAY-PAUSE
  (both return routes) before any Android OTA.**

**Security alerts — triaged 2026-10-14.** 170 open Dependabot alerts (4
critical, 95 high, 65 medium, 6 low). None of the critical or high ones is a
real production risk: they're unused code paths, build-only tooling, or dev
dependencies that aren't installed on dynos. Checked against the release
sourcemap and a staging dyno. DRF 3.17.2 (#151, unbounded JSON bodies on
unauthenticated endpoints) and PyJWT 2.15 ship as a backend-only release (PR #816).
★ **GitHub secret scanning is switched OFF on this repo, and code scanning is
not enabled**, so "no secret alerts" means nothing is checking. A local
full-history gitleaks scan the same day found nothing; the positive control
fired.
- **Follow-up: axios 1.17 → 1.20 in the first OTA after 1.0.1 is approved.**
  Its alerts don't apply to the shipped browser build, so it was held to avoid
  re-verifying 1.0.1. It's JS-only, so it can go by OTA.

**#729 — CLOSED 2026-10-12.** Before closing, production held 2 Sandbox
subscription rows (`f2a6f171`, `1e4c919d`). Both were test accounts and both
had already expired, so **no household lost access**. A control that pushed the
expiries forward in memory, never saved, showed the check would have caught one
that did. `heroku config:unset` → v440, release succeeded. Verified on a fresh
dyno: window closed; a random household → Production verifier; `f2a6f171`
(allow-listed) → Sandbox; ASSN path (`None`) → Production. Reopen the window
only if a reviewer signs up on their own instead of using the demo account, and
only for the length of that review.

**Open PRs / branches:** #787 (gate + testflight eas.json profiles),
`chore/prereview-check-script` (now also carries session record §8, unpushed).

**Filed issues:**

| # | What |
|---|---|
| #738 | A household can hold both Stripe and Apple subscriptions and nothing detects it |
| #739 | `renewalInfo` never reaches client-sync. The write-destroys-truth half is fixed |
| #744 | Prices rendered from backend USD strings, not the Apple storefront. Confirmed live — paywall showed $39.99 against StoreKit's ₦12,900. **Reclassified review-blocking.** |
| #762 | `_bind_locked`'s blanket `except IntegrityError` tells a paying customer their subscription is on another household |
| #764 | **Security.** `auth_login`, `master_pin_recovery`, `password_reset`, `signup_claim` all enforce ~2× their stated rate and reset on every dyno restart. No `CACHES` → per-process `LocMemCache` + `WEB_CONCURRENCY=2`. Needs Redis — a paid addon, Richard's call. |
| #765 | `payment.tsx` and `subscribe.tsx` implement the same purchase flow twice and have drifted repeatedly. Every defect this round traced to it. |
| #767 | `jest.clearAllMocks()` clears calls but not implementations — one test's mock leaks into later tests. Two instances fixed, the class not swept. |
| #772 | Cap or sample `drain-empty` before public launch |
| #780 | `updated_at` not persisted on Apple binds — anything using it to find recently-changed subscriptions is blind |
| #788 | `device_model` empty on every client-error row |
| — | `AppleNotification` rows don't record `original_transaction_id` |
| — | `auto_payout` on `AllowanceConfig` is stored and serialised with **no consumer** — parents can switch on automatic payouts and nothing happens |
| — | Production carries `sk_live_` alongside `pk_test_` — a live mode-inference trap |
| — | 6 Django models missing `__str__`, B904/S110/SIM105, S105 demo password, 19 mypy errors — all suppressed via per-file-ignores with TODOs |

**Deferred by decision — D9.** A brand-new user must complete the external $1
Stripe consent charge before the Apple IAP is ever offered. A 3.1.1 exposure on
an app with four prior 3.1.1 rejections. **Not reordered** — Apple didn't cite
3.1.1 this round, the reviewer never entered that funnel, and reordering means a
product change plus a COPPA change plus an untested path. Handled with review-note
language instead: the $1 is verifiable parental consent under 16 CFR
§312.5(b)(2)(ii), unlocks no content. **Standing risk, Richard's call.**

**For Richard, queued:**
- #764 (needs Redis, paid)
- #765 (the duplication refactor)
- `payment.tsx` production exposure — a new parent whose Apple ID already owned
  the product completed onboarding **unentitled**, holding a toast saying the
  purchase was "still confirming". Revenue and support exposure, not a review
  detail. The message actively suppresses the support ticket.
- D9's standing risk
- ASSN routing: the sandbox notification URL points at **staging**, which is why
  production has zero notifications. Not broken, just where it's routed. The
  sandbox window is now closed (#729), which removes the earlier objection.
  Repointing is **held until 1.0.0 is live** (Leke's rule).

**Battle pass** (post-launch, unscoped): Bryson wants a paid battle pass.
★ That is a **second purchase inside a children's app** and needs Apple's rules
worked out before anything is written. It also changes three store declarations
(cash rewards/gift cards, chance-based purchases, financial features) on two
stores, and could affect Play's Teacher Approved badge. The open legal question
— *is the coupon token identifying or anonymous?* — decides the entire
vendor-analytics path and is unanswered. Attorney question.

---

## 9. How to be useful here

The role is a technical lead who thinks ahead of the build: diagnose before
building, lock scope, write execution specs CC can run unattended, and verify
results rather than accepting them.

**Write prompts for CC as copy-paste fenced blocks.** Specific files and
symbols, explicit out-of-scope lists, explicit hold points, and a statement of
what evidence would prove the fix. Include "make the check start from nothing"
and demand negative controls — a test that passes with and without the change
proved nothing.

**Push back on CC when it asserts without evidence**, and expect it to push back
in return. It has been right against me more than once on this project — on the
version-field confusion, on releasing the binding before Run A, on refusing to
submit on a premise it couldn't verify. That dynamic is the thing that got this
unstuck. Don't flatten it.

**When something comes back zero, ask what would have written a row.**

**Separate what is proven from what is inferred, every time**, and say which is
which. Seven rejections were lost to the gap.
