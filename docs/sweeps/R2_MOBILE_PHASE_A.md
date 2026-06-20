# R2 — Mobile Flow: Phase A (audit + scope map)

**Date:** 2026-06-19 · **Posture:** read-only audit, **no code / no PR / no behavior change.**
**Risk tier:** 2 (consent / child PII / **live user-facing flip**).
**References:** `docs/sweeps/SIGNUP_REARCH_PHASE_A.md` (target design), live R1 endpoints
(`signup-lite` + `commit-setup`, deployed dormant in #408).
**Status: PROPOSAL — HOLDING for Leke's scope-lock. No code, no branches.**

---

## TL;DR (the decisions this doc surfaces)

1. **R2 is OTA-able in full.** The plan worried PIN→SecureStore might be binary-gated like
   expo-image — it is **not**. `ExpoSecureStore (15.0.8)` is in `ios/Podfile.lock` and already
   used. The client-buffering persistence can also be OTA: `ExpoFileSystem (19.0.21)` is in the
   binary too. **No R2 native dep needs the 1.0.6 cut.**
2. **Plan correction:** the Phase A plan (§C) assumed "`zustand` persist + AsyncStorage already in
   the bundle." **AsyncStorage is NOT present** (absent from `package.json` AND `Podfile.lock`).
   Adding it would be binary-gated. Use **`expo-file-system`** (in-binary) for the draft buffer
   and **SecureStore** for the master PIN instead.
3. **Today only the master PIN is the sensitive value synced to the server during setup** — kid
   PINs are NOT entered during onboarding (they're added post-signup in `create-profile.tsx`).
   The child PII synced to `AnonymousSession.data` today is **name + date_of_birth** (+ master_pin).
4. **The switch is small and client-only:** replace one `setupStore.claim()` call with
   `signup-lite` (at `account`) + `commit-setup` (after `payment`'s poll). The legacy backend
   stays untouched (R3 retires it).
5. **Open product-direction calls for you** (FTC direct-notice anchoring, the 409 "confirming
   payment" wait UX, the login resume branch, hybrid-vs-full client buffering) are in the last
   section.

---

## 1. Current mobile onboarding flow

### Screen sequence (Expo Router) — `app/(setup)/_layout.tsx:28-37`

```
app/index.tsx:59  unauthenticated → /(setup)/welcome
  welcome   → intro            (Get Started)
  intro     → members          ensureSession() lazily mints AnonymousSession here
  members   → chores           household name + master PIN + roster
  chores    → rewards
  rewards   → allowance
  allowance → review
  review    → account
  account   → payment          ← setupStore.claim() fires HERE (legacy)  [account.tsx:67-73]
  payment   → complete         $1 Checkout → pollUntilEntitled → complete  [payment.tsx:75-97]
  complete  → /(app)           resetSetup() wipes the store on mount  [complete.tsx:24-40]
```

Authenticated entry: `app/index.tsx:50` → `nextRouteAfterAuth(household, profiles)` →
**always `/profile-select`** (`src/utils/onboardingGate.ts`).

### State layer — where setup state lives TODAY

| Layer | Holds | Persists across restart? |
|---|---|---|
| **`useSetupStore` (Zustand, in-memory)** `src/stores/setupStore.ts:78-140` | the full payload: `householdName`, `masterPin`, `members`, `chores`, `rewards`, `allowance`, reset days | **No** — memory only |
| **SecureStore** (`hh_setup_session_uuid`) `setupStore.ts:46-72` | the AnonymousSession **UUID only** | Yes (native SecureStore / web localStorage) |
| **Server `AnonymousSession.data`** (PATCHed) `setupStore.ts:243-293` → `services/setup.ts:169-175` | the **full payload incl. child PII** | Yes (server, 7-day TTL) |

**The architecture is inverted from the R2 target:** today the **server** holds the data and the
**client** holds a pointer (UUID). `hydrate()` (`setupStore.ts:194-220`) re-fetches the data from
the server on app launch. There is **no local persistence of the payload** — only the UUID.

The sync path: every screen edit → `patch(partial)` (`setupStore.ts:238-241`) updates memory +
schedules a **1s-debounced `flush()`** (`setupStore.ts:146-155`) → `updateSession(uuid, data)` →
`PATCH /api/anonymous-session/{uuid}/` with the **entire payload** (`buildSessionData`,
`setupStore.ts:157-168`).

---

## 2. Child PII written server-side during onboarding (the thing R2 stops)

Every pre-account child-data write goes through the **one** debounced `flush()` → `AnonymousSession.data`:

| Field | Entered at | Reaches store via | Lands on server via |
|---|---|---|---|
| household name | `members.tsx:70` | `patch({ householdName })` | `flush()` PATCH |
| **master PIN** (plaintext) | `members.tsx:82` | `patch({ masterPin })` | `flush()` PATCH |
| **child name** | `MemberPicker.tsx:93-96` | `patch({ members })` | `flush()` PATCH |
| **child date_of_birth** | `MemberPicker.tsx:94-96` | `patch({ members })` | `flush()` PATCH |
| chores / rewards / allowance (non-PII) | `chores.tsx`/`rewards.tsx`/`allowance.tsx` | `patch({ ... })` | `flush()` PATCH |
| reward image (non-PII) | `rewards.tsx` | `uploadSetupRewardImage()` → `setup/{session}/…` S3 key | direct upload `services/setup.ts:145-162` |

**Clarification vs the Phase A plan:** the plan listed "plaintext kid PIN" in `AnonymousSession.data`.
In the current build **kids have no PIN field during setup** — `MemberPicker` only writes
`name/role/avatar_color/date_of_birth` (`MemberPicker.tsx:93-96`); `SetupMember.pin` exists in the
type (`services/setup.ts:30`) but is never populated in the setup flow. So the sensitive setup
writes are **master_pin (plaintext) + child name + child DOB**. (Kid PINs are set later, post-signup,
in `app/(auth)/create-profile.tsx`.)

**Persistence-after-claim gap (still true, R3 target):** `mark_claimed` does not wipe
`AnonymousSession.data`, so a claimed session retains child name+DOB indefinitely. R2 makes the new
path stop writing it; R3 wipes/reaps the legacy rows.

---

## 3. The switch points (smallest client-only flip)

**One legacy call to replace:** `setupStore.claim()` (`setupStore.ts:295-335`) → `signupAndClaim()`
(`services/setup.ts:213-219` → `POST /api/auth/signup-and-claim/`), invoked from
`account.tsx:67-73`.

**Target split (both endpoints live since #408):**

| New call | Where | Body | Notes |
|---|---|---|---|
| `POST /api/auth/signup-lite/` | `account.tsx` submit (replaces `claim`) | `{email, password, household_name, master_pin, coppa_consent, parental_disclosure_consent}` | **No child data.** Returns `{user, tokens}`. Audits the dual-consent attestation. |
| `POST /api/onboarding/commit-setup/` | `payment.tsx` after `pollUntilEntitled()` succeeds | `{members, chores, rewards, allowance}` (the buffered payload, same `SetupData` shape minus household/PIN) | `IsAuthenticated`. `409 consent_pending` until webhook stamps; `409 already_committed` if profiles exist; `201` on success. |

**Minimal switch — files touched (client only, no legacy backend change):**

| File | Change |
|---|---|
| `src/services/setup.ts` | add `signupLite()` + `commitSetup()` API fns; the `SetupData` types are reused verbatim |
| `src/stores/setupStore.ts` | replace `claim()` with `signupLite()` (account) + `commitSetup()` (post-pay); stop syncing PII to the session; add local-persistence of the buffer; `discard`/`reset` clear the local buffer too |
| `app/(setup)/account.tsx` | call `signupLite` instead of `claim`; consent copy / direct-notice anchor (product call — §6) |
| `app/(setup)/payment.tsx` | after `pollUntilEntitled()` → `commitSetup()` with the buffered payload; handle `409 consent_pending` (keep waiting) + `409 already_committed` (proceed) before `router.replace('/(setup)/complete')` |
| `app/(setup)/complete.tsx` | wipe the **local buffer** (not just in-memory) — `reset()` already runs on mount; ensure it clears the persisted draft |
| `src/utils/onboardingGate.ts` + `login.tsx` | add resume branches (entitled+0 profiles → finish-setup→commit; not-entitled+0 profiles → payment) — §4 |

The legacy `signupAndClaim` / `_claim` / `AnonymousSession` PATCH endpoints stay **live and
untouched** on the backend; only the client stops calling the claim + PII-PATCH.

---

## 4. Consent / $1 / webhook race → client poll UX

**Today:** `payment.tsx:75-97` opens Checkout (`createCheckout(plan,{trialDays:7,withTrialFee:true})`
→ `subscriptions.ts:146-171`), then on return `await pollUntilEntitled()`
(`subscriptionStore.ts:181-202`: 1.5 s interval, **15 s** timeout, polls `/subscriptions/me/`
`is_entitled`). On success → `/(setup)/complete`.

**R2 mapping (consent + commit ride the same webhook burst):**
- The `invoice.paid` webhook (R1) stamps **both** entitlement (subscription.created) **and** consent
  (`coppa_consent_at`) in the same burst. So when `pollUntilEntitled()` returns true, consent is
  almost always already stamped.
- After the poll, call `commitSetup(payload)`. Two non-error responses to handle as **waits, not
  failures**:
  - **`409 consent_pending`** — entitlement flipped but the consent stamp hasn't committed yet
    (rare race). Client should **keep polling/retrying commit** on a short interval (reuse the
    `pollUntilEntitled` cadence — 1.5 s, bounded, e.g. ~15-30 s) under a **"Confirming your
    payment…"** spinner — the existing `step === 'activating'` UI (`payment.tsx:163-170`) is the
    natural home. **Never** show an error or hard-block on this 409.
  - **`409 already_committed`** — the household already has profiles (a prior commit succeeded; this
    is a retry/crash-recovery replay). Treat as **success** → wipe local buffer → route to
    `/(setup)/complete`.
- **Hard timeout** (commit never succeeds within the window): keep the user on `payment` with a
  retriable "still confirming — tap to retry" affordance (no data loss; the buffer persists). This
  is the one genuinely new failure-mode UX — **product call on copy/limit (§6)**.

**Recommendation:** add a small `commitWithConsentWait()` helper mirroring `pollUntilEntitled` (poll
commit until `201`/`already_committed`, swallow `consent_pending`, bail to retry on timeout). Pure
JS → OTA.

---

## 5. PINs → SecureStore — current storage + binary verdict

**Current:** the **master PIN** is held in `useSetupStore.masterPin` (in-memory) and **synced to the
server** in `AnonymousSession.data.master_pin` (plaintext) via `flush()`. The only thing in
SecureStore today is the session **UUID** (`setupStore.ts:46-72`). Kid PINs aren't entered during
setup (see §2). Post-auth, JWTs + admin token already use SecureStore (`services/api.ts:35-43`,
`services/adminToken.ts:23-31`).

**R2 move:** the master PIN (and any buffered member PINs, if the roster gains a PIN field later)
stop going to the server and live in **SecureStore** until `signup-lite` (which sends `master_pin`
once, over TLS, to set the household PIN — same as today's claim).

**BINARY VERDICT: ✅ OTA-able — NOT binary-gated.** `ExpoSecureStore (15.0.8)` is in
`ios/Podfile.lock` (lines 254/2531) and already imported in three modules. Unlike `expo-image`
(absent → 1.0.6), SecureStore is present in the live binary. The PIN→SecureStore move ships OTA.

**Buffer-storage choice (for cross-app-kill resume of the full draft):**
- The full payload exceeds SecureStore's comfortable size (expo-secure-store warns > 2 KB on
  Android; a 4-kid + chores + rewards draft can be several KB). So **don't** put the whole draft in
  SecureStore.
- **AsyncStorage is absent** (not in `package.json`/`Podfile.lock`) → using it is **binary-gated
  (1.0.6)**. Avoid for R2.
- **`expo-file-system` (19.0.21) IS in the binary** → write the draft JSON to the app sandbox
  (no size limit) — **OTA-safe.** ⚠ Caveat: `expo-file-system` is not a direct `package.json` dep
  (the native pod is linked transitively via the Expo SDK). **Verify at build that
  `import * as FileSystem from 'expo-file-system'` resolves** before relying on it; if not, adding it
  to `package.json` is a JS-manifest change only (the pod is already in the binary), still
  effectively OTA. Recommended split: **master PIN → SecureStore; the rest of the draft →
  expo-file-system JSON.**

---

## 6. UX reorder — mechanical vs product-direction

**Screen ORDER barely changes.** The Phase A target (§B of the design) keeps the same spine
(welcome→intro→members→chores→rewards→allowance→review→account→payment→complete). The real changes
are timing/data-flow, not screen sequence:

**Mechanical (ours to make):**
- `account` calls `signup-lite` instead of `claim`; `payment` calls `commit-setup` after the poll.
- members/chores/rewards/allowance read/write the **local buffer** instead of the server session
  (no visible change to the user).
- `complete` wipes the local buffer instead of (only) the in-memory store.
- The post-claim "Account created" confirmation branch in `account.tsx:90-130` (a back-from-payment
  hotfix) stays valid — `signup-lite` also flips `isAuthenticated`.

**Genuine product-direction calls (flag for Bryson/Richard):**
- **(P1) FTC §312.4 direct-notice anchoring.** The design says the direct-notice content must
  *precede* consent. Today consent lives on `account.tsx` with inline checkbox copy
  (`account.tsx:181-197`); the fuller FTC notice content lives in the soon-dead
  `(auth)/direct-notice.tsx`. **Does the account screen's current consent copy satisfy the §312.4
  notice-before-consent requirement, or must the direct-notice content be re-anchored into
  `account` before R2 flips the flow?** (Legal/compliance call.)
- **(P2) "Confirming your payment…" wait UX** on `409 consent_pending` (copy, spinner, max wait,
  and the retry affordance if it times out). Proposed: reuse the `activating` spinner with copy
  "Confirming your payment…"; bounded ~30 s; then a "Tap to retry" with no data loss.
- **(P3) Login resume branches.** New: authenticated + entitled + **0 profiles** → "Finish setup"
  (replay the local buffer → `commit-setup`); authenticated + **not** entitled + 0 profiles →
  `/(setup)/payment`. Confirm this is wanted and the entry copy (closes the
  pay-then-quit-before-commit hole).
- **(P4) Buffering scope — hybrid vs full client-side.** See §7; recommend **full client-side
  (in-memory + expo-file-system persist)**, accepting that a reinstall *between pay and commit*
  loses the draft (the user lands in an entitled, consented, empty household and rebuilds members
  in-app — no double charge, consent stands). Confirm this residual-loss tradeoff is acceptable.

---

## 7. Native-dep / binary split (OTA vs 1.0.6)

| R2 piece | OTA or binary-gated? |
|---|---|
| Switch `account` → `signup-lite`, `payment` → `commit-setup` (JS API calls) | **OTA** |
| Stop syncing child PII / master_pin to `AnonymousSession` | **OTA** |
| Master PIN → SecureStore (`ExpoSecureStore` in binary) | **OTA** |
| Full-draft local persistence via **expo-file-system** (`ExpoFileSystem` in binary) | **OTA** (verify the JS import resolves; pod already linked) |
| `409 consent_pending` poll-wait UX + resume branches | **OTA** |
| ~~AsyncStorage-based persistence~~ | **binary-gated (1.0.6)** — **avoid**; use expo-file-system instead |

**Verdict: R2 ships entirely OTA.** Nothing R2 needs must join the 1.0.6 binary cut (which already
carries expo-image + expo-image-manipulator + EXPO_PUBLIC_ENV). The single verify-item is that
`expo-file-system` imports cleanly OTA (native side confirmed present).

---

## 8. Additive / transition integrity

**R2 switches the client; the backend legacy path stays intact** (R3 retires it). After R2:

- The app **stops calling**: `POST /auth/signup-and-claim/`, and the PII-bearing
  `PATCH /anonymous-session/{uuid}/` for `members`/`master_pin` (and, under full client-side,
  **all** `anonymous-session` data writes).
- **Dead-but-present after R2 (the R3 cleanup target):**
  - Backend: `SignupAndClaimView` / `_claim` + the optimistic pre-stamp (`onboarding/views.py`),
    `AnonymousSession` CRUD + `mark_claimed`-without-wipe, the $0.50 VPC service/endpoints
    (`compliance` VPC views/services, `_route_vpc_succeeded`), `test_vpc.py`.
  - Mobile: `setupStore.claim()` + `services/setup.ts:signupAndClaim` + the `AnonymousSession`
    CRUD helpers (`createSession/getSession/updateSession/deleteSession/hydrate`) once full
    client-side buffering lands; the $0.50 path screens — `(auth)/vpc-verification.tsx`,
    `vpc-complete.tsx`, `direct-notice.tsx` (content re-anchored, not deleted, if P1 says so),
    `services/compliance.ts` VPC fns, and the `needsVPC()` routing in `login.tsx:110-121`.
- **Does the app stop writing to `AnonymousSession` entirely after R2?** Under the recommended
  **full client-side** buffering: **yes** — the session is no longer minted/patched (the reward
  setup-image upload, which uses the session id as its only anonymous credential, is the one piece
  to re-home — note for R2 build: reward images during setup either defer to post-commit in-app
  upload, or keep a slim session purely as the image-upload credential). Under **hybrid**: the
  session still holds chores/rewards/allowance (no PII), and only PII writes stop.

---

## R2 in-scope vs deferred-to-R3

**R2 (this sprint — all OTA):**
- Client switch: `signup-lite` (account) + `commit-setup` (post-payment) replacing `claim()`.
- Stop writing child PII (+ master PIN) to the server; buffer the draft client-side
  (SecureStore for the PIN, expo-file-system for the draft).
- `409 consent_pending` poll-wait UX + `409 already_committed` success-handling.
- Login resume branches (entitled+0-profiles → finish-setup; not-entitled+0-profiles → payment).
- Direct-notice anchoring per P1 decision.
- Leke device-gate: full TestFlight signup, kill-app-between-pay-and-commit recovery, web redirect
  return.

**Deferred to R3 (retirement + hygiene):**
- Delete legacy `signup-and-claim` / `_claim` + the optimistic pre-stamp.
- Retire the $0.50 VPC endpoints/services/screens + `needsVPC` routing + `test_vpc.py`.
- `AnonymousSession` `mark_claimed` data wipe + reaping + (if full client-side) retiring the
  session entirely; the dead mobile CRUD helpers.
- Pre-launch prod data wipe / kept-tester re-consent (Bryson input).

---

## Open product-direction questions for Leke (resolve before lock)

1. **P1 — FTC direct-notice:** is `account.tsx`'s current consent copy sufficient as the §312.4
   notice, or must the `direct-notice.tsx` content be re-anchored before consent in R2? (Legal.)
2. **P2 — consent-pending wait UX:** confirm the "Confirming your payment…" copy, the max wait
   (~30 s?), and the timeout affordance (retry button vs support).
3. **P3 — login resume branches:** confirm the two branches + their entry copy.
4. **P4 — buffering scope:** full client-side (recommended; reinstall-between-pay-and-commit loses
   the draft — acceptable?) vs hybrid (session keeps non-PII). This also decides whether R2 fully
   stops touching `AnonymousSession` (§8).
5. **Reward images during setup:** under full client-side, the anonymous setup-image upload loses
   its session credential — defer reward-image upload to post-commit in-app, or keep a slim
   session just for image staging? (Minor, but affects whether the session is fully retired.)

**HOLDING.** No code, no branches. Awaiting scope-lock on the five questions above before R2 build.
