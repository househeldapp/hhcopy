# App sweep findings — iOS and Android

**Session:** sweep session, 2026-10-13.

**Method:** a hands-on walk of the real app.
- idb drives the iOS simulator; adb drives the Android emulator.
- Every flow is tapped through as a parent and as a kid, with a screenshot at each step.
- Code is read **only** to diagnose something already seen on screen.
- Every mutation is checked against the staging database or request log. An empty screen is not proof that nothing went wrong.

**Builds under test** (scratch builds, not in the repo):

| Platform | JS | API | Updates channel | Device |
|---|---|---|---|---|
| iOS | `origin/main` mobile (= `fe070ff`) | staging | `househeld-sweep-noop` (server 404, so no OTA can load; `production` returns 200 as the control) | sim `HouseHeld-Sweep`, iPhone 17 Pro, iOS 26.2, Release, signed to run locally (the Keychain works; the session survived a cold start) |
| Android | same | staging (confirmed: login reached staging, `okhttp` UA) | same | AVD `HouseHeld-Sweep`, Pixel 6, API 36, headless. **Walked 2026-10-13 19:52–21:33Z** with adb + `uiautomator dump`; where the dump can't reach idle (the animated Welcome screen), taps use screenshot coordinates |

**Backend:** `househeld-staging-api` redeployed to main `00b751d` (v14) on
2026-10-13. Migrations applied, data unchanged, Stripe `sk_test_`.

**Test households (staging):**
- **"Sweep Family"**: created through onboarding on iOS. Parents Sam and Alex, kids Mia and Leo.
- **"The Johnson Family"**: the seed account `bryson@demo.household`, which was unentitled.
- **"Droid Sweep Family"**: `droid-sweep-1013@example.com`, created through Android onboarding up to the $1 screen. It's unpaid and unentitled. The password is in my session notes, not here.
- `review@` and household `f2a6f171` were never touched.

**Rules applied:**
- A real StoreKit purchase is marked **DEVICE**.
- Stripe was used only in **sandbox** (checkout page badge "Sandbox", staging `sk_test_`), with Stripe's published test card.
- Anything not reproduced twice is marked *repro 1/2*.

Screenshots: `docs/sweeps/app_sweep/ios/` (and `android/`). Filenames are cited per finding.

---

## Coverage

**iOS** = walked on iOS · **Android** = walked on Android · **untested** (with the reason) · **DEVICE** = needs a physical device.

| # | Flow | iOS | Android | Notes |
|---|---|---|---|---|
| F1 | Launch & onboarding (welcome → intro → members → chores → rewards → allowance → review → account → $1 payment → complete) | **iOS** | **Android** to the $1 screen (household, PIN, parent + kid with native birthdate dialog, chore, 3 rewards, allowance skip, review, account + consent → signup-lite 201, resume after relaunch) | Full onboarding with a sandbox $1 payment, server-verified |
| F2 | Login / logout / password & PIN recovery | **iOS** (login validation, wrong password, success, sign-out, master-PIN recovery request + bad code) | **Android** (empty submit, wrong password, success, sign-out dialog incl. Back) | Full master-PIN recovery **untested**: needs the emailed code. "Forgot password" opens the **production** web page: not tapped (staging-only rule) |
| F3 | Profile switching & PINs | **iOS** (forced personal PIN, mismatch, kid PIN, wrong PIN, Forgot PIN → master → new, Add User gate, create profile, server lockout) | **Android** (parent/kid PIN, wrong PIN, Add User master gate, create profile, **lockout UI: 6th try → 429 "Too many attempts. Try again in 25 seconds."**) | Lockout *UI message* untested: the lock window (~30 s) is shorter than an idb cycle |
| F4 | Chores (parent) | **iOS** (create recurring/daily/weekly, on-request, edit, discard guard, Assign grid, double-tap create) | **Android** (on-request create, discard guard via Back, **swipe Pause → 400: S-33**, swipe Delete confirm, Edit Chore stepper 35→40→45→40 + save 200, Assign grid: S-20) | Manage-Chores swipe **Pause/Delete** and the Edit-Chore points stepper: **untested on iOS**. idb taps never registered on those controls, so tooling vs app can't be separated. Retest on Android |
| F5 | On-request chores | **iOS** on the seed household (accept, decline, kid request, kid cancel) | **Android** (parent Request → kid, accept kid request with points, kid request + kid cancel) | Can't be created in a new household: S-12 |
| F6 | Kid completion | **iOS** (auto-approve, pending, unmark, reject → redo, catch-up ×29, checklist) | **Android** incl. **photo proof** (OS camera permission → emulator camera → upload 201 → submit 200 → parent sees the photo → approve) | **Photo proof = DEVICE**: no camera in the simulator and no gallery option on chore detail |
| F7 | Parent approval | **iOS** (chore approve/reject with reason, reward approve/deny/deliver, notes) | **Android** (chore approve, reject with reason, reward approve → deliver, kid note shown) | |
| F8 | Points | **iOS** (balances on Home / Shop / Profile vs ledger) | **Android** (balances seen on Home / Shop / Profile; not re-reconciled to the ledger) | Ledger reconciles to the point |
| F9 | Rewards | **iOS** (instant, approval, scheduled, notes, limits, delivery history, create reward) | **Android** (instant, approval, scheduled with native date + time pickers: S-18, create reward, Manage Rewards pause: S-33) | |
| F10 | Allowance | **iOS** (Pay Now with skip-next, settings, distribute, adjust, history) | **Android** (Points & Allowance, settings, Pay 200) | |
| F11 | XP / levels / badges / streaks / leaderboard / tutorials | **iOS** | **Android** (badges, leaderboard, tutorial settings) | |
| F12 | Notifications | **iOS** (in-app list, routing, compose, household + kid settings, time zone, check-in hour) | **Android** (in-app list, routing, compose → send 200, kid notification settings) | **Push delivery / tap = DEVICE** |
| F13 | Calendar | **iOS** (month, week, day panel, chart) | **Android** (month, day panel, chart) | |
| F14 | Household Settings & sub-screens | **iOS** (rename, manage profiles, last-parent guard, edit profile, avatar upload, change master PIN) | **Android** (rename modal, manage profiles, edit profile, role change step-up) | |
| F15 | Deletion / COPPA | **iOS** (kid self-delete, consent withdrawal) | **Android** (kid self-delete inside the 5-min window, consent withdrawal) | Account deletion: last |
| F16 | Subscription | **iOS** (status, cancel, payment history, lapsed banner, real web resubscribe, forged returns) | **Android** (status, payment history) | **StoreKit purchase = DEVICE**. "Manage in browser" opens the production web app: not tapped |
| X | Offline / slow network | untested on iOS (no network control on this simulator) | **Android** (`svc wifi/data`): complete → immediate generic error toast; cold start → "No connection" hold + Try again; reconnect → recovers on foreground or tap, not by itself after the backoff (by design, copy overpromises) | Android `svc wifi` |
| X | Keyboard covering inputs | untested on iOS (hardware keyboard attached; Simulator menu would act on another project's window) | **Android**: login, redeem note, rename, compose OK; **Approvals reject-reason sheet hidden by the keyboard: S-35**; first tap with keyboard open is swallowed (low) | |
| X | Android hardware back | n/a | **Android**: Calendar → Home ✓, dirty-form discard guard ✓, PIN modal dismiss ✓, sign-out dialog dismiss ✓; **after login, Back from picker/Home → logged-out Welcome: S-32** | |

---

## Fix status (fix phase, 2026-10-13/14)

Every fix ships with tests that build the real condition and were run failing on the pre-fix code (runs in each PR). "Re-walk" = the device re-walk on staging, iOS + Android, owed after the batch (one develop build).

| Finding | PR | State |
|---|---|---|
| S-06 / S-10 / S-21 (server) | #796 → release #797 | **Released to production**; re-walked on staging iOS + Android |
| S-06 / S-10 / S-21 (client half), S-31 | #800 | **Fixed + verified iOS + Android.** Kid Edit Profile has no Role/Delete; a sibling's chore can't be completed (`ios_RW_800_*`, `and_RW_800_*`). **S-31 end to end on Android:** Delete Account → Stripe test sub `active` → `canceled` (`and_RW_800_S31_01..03`) |
| S-33, S-20, S-12, S-15, S-17, S-18, S-30 + D-5, S-13 | #801 | Merged. **Fixed + verified iOS:** S-33 (chore + reward pause/resume 200), S-20, S-12, S-17 defaults, S-30 incl. D-5's inert future dots (`ios_RW_801_*`). S-15/S-18 re-walk is the UI session's (rewards split). S-13: not re-walkable on demand (needs a badge-tier crossing). Android owed |
| D-2 (auto-payout), S-19 | #802 | Merged; job verified on staging (3 paid, re-run 0); **Scheduler entry = Leke**. S-19 **fixed + verified iOS** (both screens Last Wed 14 / Next Sun 18; all 7 pills fit; `ios_RW_802_S19_01..02`). Android owed |
| S-34, D-4, S-29, S-11, S-32, S-07 | #803 (+#809) | **Fixed + verified.** iOS: S-29, S-11, S-07, D-4 Add Profile. Android: **S-34 end to end** (OS prompt → token 200 → a real push delivered), S-32, S-29, S-07, D-4 forced-PIN. D-4 Change PIN / Change Master PIN fixed in #809 and verified on Android (`and_RW_809_D4_*`) |
| S-35, S-38, S-22, S-03, S-36, S-02 | #804 (+#809, #811) | **Fixed + verified.** Android: S-35 (reject and deny sheets), S-38 (real thumbnail, Submit visible), S-03, S-22 colours (#809). iOS: S-02 header labels; 6 more unlabelled back buttons fixed in #811. **S-36 not walked:** the after-5 PM branch needs an evening run |
| S-24, S-26 (D-7 copy) | #805 | **Approved + merged** (a2f26d1). S-14 shipped in #808 (UI session) |
| D-4 client gaps, S-22 colours, master-PIN recovery silent failure + email send logging (Leke) | #809 | **Merged + verified on staging.** No key: 503 + `email.failed`. With key: PIN recovery end to end, password reset end to end (old pw 401, old session's refresh 401) |
| Recovery toast title, double Sentry, reset URL from staging builds, "This week" clipped, 6 back labels | #811 | **Merged + verified Android** (reset link → staging; "This week" in full; Back labels on 3 screens). Recovery pad message: tests only (needs an emailed code) |
| S-01, S-28 (+ D-6) | UI session #799 | Merged (UI session) |
| S-27 | UI session #792 | Merged (UI session) |
| S-25 | — | **Decision D-9**: tutorials are switched off in code on purpose |
| S-37 | — | **Decision D-8** |
| S-09 | — | Not fixed: the in-app primer is a UX addition; S-34 makes Android ask at all |

## Findings — ranked

Severity: **CRITICAL** (security, money) · **HIGH** (a feature broken, or the screen claims something false) · **MEDIUM** · **LOW**.

### S-06 · CRITICAL · iOS (confirmed ×2: Mia, Leo) · Android re-checked after the hotfix — a kid can make itself a parent
**Steps:**
1. Enter as a kid with no PIN.
2. Profile → ✎ Edit profile → Role: **Parent** → Save Changes.
3. Switch profile → that kid → "Create Your Personal PIN" (no master PIN asked).
4. Parent Home → ⚙ → Household Settings opens **with no gate**.

**Happened:** `PATCH /api/profiles/<self>/` → 200. The role on the staging DB went `member` → `admin`. The kid then reaches Delete Account, Change Master PIN, Points & Allowance and Subscription.
**Should:** a member can never change its own role. The role field needs an admin credential server-side, and the control should be hidden for kids.
**Diagnosis:** `set_initial_pin` correctly checks the role *row* is admin. The hole is that the profile PATCH lets a member rewrite that row first.
**Screens:** `ios_F14_01..07`, `ios_F14_15`.

**Status (2026-10-13): server-fixed, verified in production.** Hotfix #796 → release #797 (`a10ed05`, prod v444). Staging idb re-walk: Role → Parent → Save with a >5-min-old token → master-PIN prompt, `PATCH` 403, DB still `member` (`ios_HF_02..04`). The client half (clear the admin token on member entry, send `X-Acting-Profile`, hide Role/Delete) rides the batch.

### S-10 · HIGH · iOS (confirmed ×2) — a kid can permanently delete its own profile
**Steps:** as a kid, Profile → ✎ → Delete Profile → Delete.
**Happened:** the server deleted the profile and all its data (Tempkid, Tempkid2 gone from the DB).
**Should:** deletion requires a parent. Same root as S-06.
**Screens:** `ios_F15_01..02`, `ios_F15_06`.

**Status (2026-10-13): server-fixed, verified.** Same hotfix. Staging idb re-walk: Delete Profile → Delete → master-PIN prompt, compliance delete 403, Jack still exists (`ios_HF_05..07`).

### S-21 · HIGH · both (iOS Mia → Leo; Android Lily → Emma) — a kid can complete a sibling's chore
**Steps:** as Mia → Calendar → Day 13 → Leo's "Water Plants" → Mark as Complete.
**Happened:** `POST /chores/instances/<Leo's>/complete/` → **200**. The instance was `approved` for Leo, so credit, streaks and badges go to someone else.
- Leo's photo chore got a 400 (photo requirement), and the UI swallowed it silently.
- The Week view offers the same checkbox.

**Should:** the server enforces own-chore for members; the UI hides the action.
**Screens:** `ios_F13_02..07`.

**Status (2026-10-13): server half live, client half pending (batch).** The installed 1.0.0 client sends no acting profile, so a sibling-complete from the app still returns 200 (staging re-walk 19:43Z, `ios_HF_10_calendar_day13..13`), the documented limit. With `X-Acting-Profile: <kid>` on staging: sibling → **403** "You can only complete your own chores.", own → 200 (positive control). It binds when the batch OTA sends the header.

### S-31 · CRITICAL (money) · server (confirmed ×3 on staging) — deleting the account leaves the Stripe subscription billing
**Steps:** Parent → Household Settings → Delete Account (staging, Stripe test mode).
**Happened:** `POST /api/compliance/account/delete/` → 200 `full_account completed`. The user, household and subscription rows are gone, but the Stripe subscription is still `active`, `cancel_at_period_end=false`, `canceled_at=null`. The family keeps being charged with no account left to cancel from.
**Production (read-only, 2026-10-13):** 1 live active Stripe subscription, matched to a household → **0 orphans today**. Latent, not yet hit.
**Should:** account deletion cancels the Stripe subscription immediately. An Apple-billed household can't be cancelled by us, so the parent is told to cancel in iOS Settings (copy → decision list).
**Fix:** in the batch.

### S-12 · HIGH · both (iOS ×2; Android ×1) — an On-Request chore can't be created
**Steps:** Create Chore → name → Schedule: On-Request → Create Chore.
**Happened:** toast "Please assign this chore to at least one person.", while the Assignees section says on-request chores are assigned from Requests and shows no picker. A new household can never have on-request chores, so the whole request feature is unreachable.
**Screens:** `ios_F4_03`, `ios_F5_02`.

### S-20 · HIGH · both (iOS ×3; Android ×1, same toast) — the Assign Chores grid can't save any change
**Steps:** Assign Chores → tap a cell (add or remove) → Apply.
**Happened:**
- Toast "Failed to save: Make Bed — This field may not be blank.. Reverted." (raw DRF text, double period).
- `PATCH /api/chores/<id>/` → 400. No assignment changed on the server.
- The cell stays "To Add" / "To Remove" and Apply stays pending, despite "Reverted".

**Screens:** `ios_F4_20..23`.

### S-15 · HIGH · both (iOS ×2; Android ×1) — after one redemption, every other reward shows a fake success
**Steps:** kid redeems any reward → Back to Rewards → open another reward.
**Happened:** "Redeemed! Enjoy your reward!" (Movie Night) and "Sent for approval!" (Pick Dinner), with **no redemption made** (staging: none). It survives tab switches; only a cold restart clears it. The kid can't redeem anything else that session and is told they did.
**Screens:** `ios_F9_05..07`.

### S-17 · HIGH · both (iOS ×2; Android ×1, server `fulfilled`, `scheduled_date` NULL) — a scheduled reward without approval is redeemed instantly
**Steps:** a reward with "Require scheduling" ON and "Require approval" OFF. That's the **default** for both "Create your own reward" in setup and admin Create Reward. Kid opens it → "Instant redemption" → Redeem Now.
**Happened:** no schedule step. The server sets `fulfilled` immediately with `scheduled_date` NULL and no parent approval. The editor says "Scheduled rewards always require approval" while showing the approval toggle OFF. (Scheduling + approval both ON works correctly.)
**Screens:** `ios_F1_37`, `ios_F9_08..10`, `ios_F9_19..22`.

### S-34 · HIGH · Android — the push permission is never requested on Android 13+, so Android users never get push
**Steps:** fresh install → log in → enter parent and kid profiles → cold start → kid Notification Settings toggle off → on.
**Happened:** no OS prompt at any point. `dumpsys package`: `POST_NOTIFICATIONS: granted=false` without `USER_SET` (never asked). No Android `device-tokens` POST in the staging log. Notification Settings still shows "Notifications on".
**Diagnosis:** `push.ts` calls `requestPermissionsAsync()` only when `getPermissionsAsync().status === 'undetermined'`. On API 33+, expo-notifications reports a never-asked permission as `denied` (`areAllDenied` / `!areNotificationsEnabled`), never `undetermined`. Same JS in the published Play build.
**Fix:** request when `status !== 'granted' && canAskAgain`. Screens `and_S09_01..03`.

### S-33 · HIGH · both (walked on Android; iOS swipe was untestable) — Pause/Resume on chores and rewards always fails, silently
**Steps:** Manage Chores → swipe a chore → Pause (×2); Manage Rewards → Pause.
**Happened:** `PATCH /api/chores/<id>/` and `PATCH /api/rewards/<id>/` → **400** (41 B), no message, and the item stays active.
**Diagnosis:** `handleTogglePause` → `updateChore(id, {isActive})` → `choreToPayload(partial)` sends `name: ''` (blank → 400) and **no `is_active` at all**. Rewards' `toPayload` sends `name: r.name ?? ''` too. **S-20 is the same root cause.** Screens `and_F4_09..11`, `and_F9_01..02`.

### S-28 · HIGH · iOS (repro 1/2) · Android untested (needs a completed checkout) · fixed in #799 — dead end after a successful web resubscribe
**Steps:** Subscribe on the web → Stripe sandbox paid → "Payment Confirmed!" → Return to App → ‹ Back.
**Happened:** the original Subscribe screen, frozen on "Opening secure checkout… Finish your payment in the browser — we'll pick up when you return." There's no back button and swipe-back is disabled. Background/foreground doesn't clear it; only killing the app escapes.
**Screens:** `ios_F16_21..23`.

### S-27 · HIGH · iOS (confirmed ×2) — **UI-session screen, fixed in #792 (79df98b)**: an unconfirmed setup return claims an active trial
**Steps:** unentitled household → `househeld://payment-return?flow=setup&status=success`.
**Happened:** "Confirming your payment…" (~15 s) → **"You're all set! … Your trial is active"** → auto-redirect.
**Screens:** `ios_P0_06`, `ios_P0_burst_19..22`.

### S-01 · HIGH (copy → DECISION) · both (Android main build `and_F1_12`) · fixed in #799 — the setup payment screen names the wrong billing system
**Happened:**
- The screen says "…then the **App Store** charges $7.99/month — manage your subscription in **Settings**".
- The $1 checkout actually created a **Stripe** subscription: staging `sub_1UQ7X55…`, `trialing`, provider `stripe`. Stripe's page: "Then $7.99 per month — Pay and start trial".
- The bottom of the same screen says "you'll manage or cancel the subscription in HouseHeld".
- The Subscription screen afterwards correctly offers Cancel (Stripe).

`heroDisclosure()` in `(setup)/payment.tsx:130` has no platform branch. It's billing copy on an Apple-3.1.1-sensitive screen, so the wording is Leke's call.
**Screens:** `ios_F1_49`, `ios_F1_57`, `ios_F1_63`, `ios_F1_67`, `ios_F16_01`.

### S-32 · MEDIUM · Android — after a login, hardware Back reveals the logged-out Welcome screen
**Steps:** log in → profile picker (or a profile's Home) → Back.
**Happened:** "Welcome to HouseHeld / Get Started / Log in" while still signed in. Get Started then opens the **new-household** wizard. Its account step would create a second user + household and switch the session. A second Back exits. After a relaunch, Back from Home exits correctly. Screens `and_X_back_01..07`, `and_S32_01..02`.
**Should:** the post-login stack replaces Welcome/Login.

### S-35 · MEDIUM · Android — the keyboard covers the input and the submit button in bottom sheets
**Steps:** Approvals → a chore → Reject → tap "Reason for rejection".
**Happened:** the keyboard (top ≈ y1516 px) hides the field (y1920) and **Submit Rejection** (y2160). The sheet doesn't lift; typing is blind. (Centred modals such as Rename and the redeem note lift correctly.) Edge-to-edge is permanent, so use `endCoordinates.height` (see notes). Screens `and_X_kbd_02..03`.

### S-38 · MEDIUM · Android — the photo-chore confirm sheet hides its Submit button below the fold
**Steps:** a photo + checklist chore → Mark Complete.
**Happened:** "Complete: <chore>" opens with **Submit for Approval / Cancel below the visible sheet** and no scroll cue. A tap where the button seems to be lands on the backdrop and closes the sheet with nothing submitted. Scrolling the sheet reveals the button; then it works (200). The sheet's thumbnail is a grey placeholder while the detail page shows the real photo. Screens `and_F6_06b`, `and_F6_08`.

### S-37 · MEDIUM copy → DECISION · Android — Apple-worded payment disclosure shown to Google Play users
Subscription (and setup payment / subscribe, same `ExternalCheckoutNotice`) says "this is not an App Store purchase. Apple doesn't process it…" on Android. The copy is Apple 3.1.1-approved and test-pinned, so the Android wording is a decision (D-8). Screen `and_F16_01`.

### S-13 · MEDIUM · server-side (iOS repro 1/2; not platform-specific) — a badge earned through an auto-approved chore sends no notification
Mia's Make Bed (0 points, auto-approved) created a BadgeAward at 15:26:58 but **no** `badge_earned` Notification. Feed Fish, approved by a parent, did notify. Staging DB verified. Screen `ios_F12_01`.

### S-18 · **HIGH** · both — a scheduled reward's time is dropped (iOS) or the redemption fails silently (Android)
**Android (×2):** pick 15 Oct + 4:38 PM in the native pickers → Confirm shows "October 15, 2026 • 4:38 PM" → `POST /rewards/redemptions/` → **400**, no message, the kid stays on Confirm. The client sends `scheduled_time: "4:38 PM"` (`rewards/[id].tsx` builds `${h12}:${m} ${ampm}`); DRF `TimeField` rejects it ("Time has wrong format… hh:mm[:ss]", validated on staging; `"16:38"` passes). A kid who picks a time can never redeem a scheduled reward. Screens `and_S18_01..09`.
**iOS:** the time was never changed from the default, so it was sent as null. The kid's schedule step shows a Time picker (4:55 PM), but the server stores `scheduled_time` NULL and the parent sees "at 11:59 PM". Screens `ios_F9_12`, `ios_F7_10`.

### S-19 · MEDIUM · both (Android: Points & Allowance "Next Sun, Oct 18 / Last Tue, Sep 15" vs Allowance Settings "Last payment: None yet", no next line, "Sun" pill clipped; `and_S19_01..04`) — two different "next payment" dates
- Points & Allowance (server): "Sat, Oct 24, 2026".
- Allowance Settings: "Next payment: Tuesday, October 20". The schedule is weekly on Saturday, and the skip was ignored.
- Allowance Settings also clips the "Sun" pill off the right edge.

Screens `ios_F10_11..12`.

### S-30 · MEDIUM · both (Android: future Sun 18 → 200, second tap → `mark-incomplete` 400 silent; `and_S30_01..03`) — Chore Chart: irreversible taps with silent failure
- A parent can complete a **future** chore (4 days ahead). It's auto-approved and the points are credited now.
- Tapping again: `mark-incomplete` → 400 (approved is final), with **no message**; the check stays.
- The chart opens scrolled past today.
- Future completion is a product decision; the silent 400 is a bug.

Screens `ios_F13_09..11`.

### S-29 · MEDIUM · both, intermittent (Android: dots stay filled, a correct PIN sends nothing, Backspace ×4 recovers; one wrong-PIN try cleared normally; `and_S29_01..03`) — the PIN pad freezes after a wrong PIN
After "Incorrect PIN" the 4 dots stay filled and further digits are ignored (no request reaches the server) until Backspace ×4. Screens `ios_F3_16..18`.

### S-25 · MEDIUM · both (iOS: Shop, Badges, Create Chore, after Reset All; Android: Shop) — tutorials never appear
Tutorial Settings lists every tutorial as "New", but none ever displays. Screens `ios_F11_08..09`.

### S-11 · MEDIUM · both (Android: "Hi, there" after TempAnd deleted itself; `and_S11_01..02`) — after deleting the active profile, the app runs as a ghost profile
"Hi, there", the deleted kid's avatar, kid actions. It should return to profile select. Screens `ios_F15_02..04`.

### S-07 · MEDIUM · both (Android: "3 of 38 effort done" unchanged after an auto-approved completion; `and_S07_01..03`) — the Profile "This week" card is stale after a completion
It showed 0% after a completion and updated only after an unrelated profile save. Screens `ios_F11_01`, `ios_F14_03`.

### S-22 · LOW-MED · both (Android `and_S22_01`) — Leaderboard avatar colours differ from the rest of the app
Leo pink vs orange, Mia magenta vs red. Roles show as raw "admin" / "member". Setup has 12 colours and Edit Profile has 16, which is a likely mapping cause. Screen `ios_F11_07`.

### S-09 · LOW · iOS — no in-app primer before the notification permission
The iOS system prompt fires straight after the first parent PIN. On Android the prompt never fires at all: see **S-34**.

### S-03 · LOW · both (Android `and_S03_01`) — Review → Edit → Continue walks every later step
It should return to Review.

### S-02 · LOW (a11y) · both (Android: icon buttons expose private-use glyphs as content-desc; setup colours read as hex)
- Decorative icons are read out as private-use glyphs.
- The PIN show/hide eye, the reward/allowance toggles and the points steppers are unlabelled.
- "Log in" is static text, not a button.
- Avatar colours are read as hex ("#EF4444").
- Room/Category pills aren't buttons.

### S-24 · LOW copy · both — the locked badge says "Requirements hidden" while the list shows "1/10 completions"

### S-26 · LOW copy · both — Payment History labels non-payment events "$0.00 · Paid"

### S-14 · LOW copy — "250 pts have been added **from** your profile"

### S-36 · LOW · Android (shared JS) — a parent's Request defaults to 5:00 PM today even when that has passed
Sent at 21:49 local, so the kid receives it already "Overdue — complete this chore ASAP". Screens `and_F5_02`, `and_F5_08`.

### S-39 · LOW · iOS (walked; same JS on Android) — two extra Back presses after a successful web resubscribe *(filed by the UI session; S-28 accepted as is)*
**Steps:** Subscribe on the web → Stripe sandbox paid → "Payment Confirmed!" → Return to App → ‹ Back.
**Happened (staging, develop `c83b2e9`):** no dead end any more (#799's focus guard recovers the stale screen). But Back goes Subscription → the stale subscribe instance, already recovered to "You're Already Subscribed" → the original Subscription → Home. That's two extra presses.
**Why:** the deep-link return (a root-level route) appears to open a **second** admin stack, so #799's `router.dismissTo('/(admin)/subscription')` can't reach the original and falls back to replacing. (Inferred from the back path, not from expo-router's source.)
**Decision (Leke):** accept. Not worth reshaping the payment-return flow #770 protects.
**Screens:** UI-session re-walk `s28-1..4` (PR #799).

### S-40 · LOW · Android — no timeout on the Play link-out before the browser opens *(filed by the UI session)*
**Where:** `src/utils/externalCheckout.ts` `openExternalCheckout` → `src/services/playLinkOut.ts` `launchPlayLinkOut`: `initPlayLinkOut` (`IAP.initConnection`) → `isBillingProgramAvailableAndroid` → token mint and store → `launchExternalLinkAndroid`. **None of these awaits is bounded.**
**Risk:** if Play's billing check never answers for a real user, they sit on "Opening secure checkout…" indefinitely (hardware Back escapes; nothing tells them what happened).
**Seen:** only on a **sideloaded** emulator build, which Play never grants the external-link permission. That stall is expected there and is **not** a checkout break: the Play-installed `househeld_play` build reached the Stripe card page on 22 Sep, and live Android is the same code. The finding is only the missing bound.
**Fix:** a timeout around the Play steps (e.g. one deadline over connect → availability → token → launch), resolving to the existing fail-closed link-out outcome, plus a **visible failure state** (the screen's persistent inline error with `PLAY_LINK_OUT_FALLBACK_BODY`), never an endless spinner.

**S-40 status (2026-10-14):**
- #810 added the time limit. Under Play's own screen it produced a false
  "Checkout Not Completed" (G-PLAY-PAUSE FAILED on 1.0.15, vc8).
- #821 fixed it: once the hand-off starts, only Play's answer decides.
  Released in b0ef605, shipped as an Android-only OTA and in 1.0.16 (vc9).
- G-PLAY-PAUSE **PASSED** on vc9.
- The launcher-return case below remains.

### S-41 · LOW · Android — coming back from checkout through the launcher icon leaves "Opening secure checkout…" up *(follow-up; found in G-PLAY-PAUSE on 1.0.16, vc9)*
**Where:** the Play link-out path:
- `src/utils/externalCheckout.ts` `openExternalCheckout` calls
  `useExternalCheckoutStore.begin(flow)` only **after** `launchPlayLinkOut`
  resolves ok;
- the subscribe/payment screens' foreground fallback calls
  `handleForegroundReturn()`, which no-ops unless phase is `'awaiting'`;
- `MainActivity` is `singleTask`.

**Seen** (2026-10-14, `househeld_play`, Play-installed vc9, setupwalk, live
Stripe page opened but not touched):
- **App switcher → correct.** Play's `ProxyBillingActivityV2`, still on top of
  HouseHeld's task, resumes and receives Play's result. The launch resolves,
  `begin()` runs, the foreground check runs, and the screen settles on "It
  looks like the payment wasn't finished…".
- **Launcher icon → stuck.** The `singleTask` launch intent finishes the proxy
  without delivering a result (UsageStats: "Unexpected activity event …
  ProxyBillingActivityV2 event: 23").
  - `launchExternalLinkAndroid` never settles, so `begin()` never runs. Every
    later `active` event is ignored because phase isn't `'awaiting'`.
  - The spinner stayed through a second background/foreground. Hardware Back
    escapes to Subscription.

**Not a regression:** it existed before #810. #810's limit turned it into a
false "Checkout Not Completed", and #821 made the spinner visible again.

**Impact:** abandoned checkouts only. A paid checkout returns by the
payment-return deep link, which goes through `handleDeepLinkReturn` and
doesn't need `begin()`. No error is shown, but the parent has to press Back.

**Proposed fix (JS only):**
- Call `begin(flow)` when the hand-off starts: a hand-off-started callback from
  `launchPlayLinkOut`, fired in the same synchronous run that sets
  `attempt.handoffStarted`.
- Call `reset()` if the attempt then ends `!ok`.
- The launcher return's `active` event then runs the normal foreground check
  (abandoned → plan picker with the note; paid → success), whether or not Play
  ever answers.
- Keep `begin()` **out of** steps 1–3, so a background during
  connect/availability/token can't settle "abandoned" while the link-out is
  still in progress.

**Watch:** a Cancel on Play's sheet fires `active` before Play's refusal
arrives. With an early `begin()`, the foreground check could post "wasn't
finished" and then the inline refusal error. Make sure the parent sees one
message: suppress the foreground check while the launch is still pending and
the app was never out of view, or let the refusal supersede it.

**Tests:**
- the hand-off has started and the launch never settles, then `active` → the
  foreground check runs;
- Play refuses after the hand-off → `reset()`, and the inline error stays the
  only outcome;
- a positive control: a hang before the hand-off doesn't call `begin()`.

**Gate:** it touches the Android checkout path, so it must pass
**G-PLAY-PAUSE before any Android OTA**, returning by **both** the app
switcher and the launcher icon.

### Copy and UX notes (low, for the batch or the decision list)
- The reward detail shows "Instant redemption" next to "Requires parent approval".
- The reward approval popup tells the **parent** "Limit reached this week. Try again next Monday."
- Allowance Distribute "Current Period" has no empty-state text.
- "Continue" on the reward schedule step with no date does nothing silently.
- Kid Request list shows "27d overdue" on chores the kid isn't assigned (seed data).
- "Weekly · 2 kids" is lower-case on Review.
- The master-PIN recovery error shows raw server text ("Invalid reset request").
- (Android) The lockout text stays "Try again in 25 seconds" past expiry; it doesn't count down.
- (Android) Offline completion says "Something went wrong" rather than that the device is offline.
- (Android) After the offline backoff is spent, "we'll sign you back in when you're online" isn't kept while the app stays open; it should say "Tap Try again".
- (Android) With the keyboard open, the first tap on a button only closes the keyboard (`keyboardShouldPersistTaps`).
- ~~(Android) The "Reward Approved" notification routes the kid to Home~~ **Withdrawn:** the type routes to `/(app)/rewards`, and the kid's Rewards tab uses the same "Hi, Lily" header, so my three-line read couldn't tell the two apart. Unproven, so not fixed.
- (Android) Assign grid discard dialog: "1 unsaved assignment change … discard **them**".

---

## Product decisions for Leke (not fixed)

| # | Decision | Evidence |
|---|---|---|
| D-1 | **S-01** setup billing copy says App Store/Settings while the checkout creates a Stripe subscription. Which system should bill an iOS family that starts on the web, and what should the copy say? 3.1.1-sensitive. | `ios_F1_49`, `ios_F1_67` |
| D-2 | **Auto-payout** defaults ON with "points distributed automatically on schedule" (setup + settings), and the intro says "automatic payouts". The Distribute screen admits "scheduled payouts aren't sent automatically yet". Build the payout job, or change the default and copy? (The `auto_payout` consumer is a known open issue.) | `ios_F1_39`, `ios_F10_12..13` |
| D-3 | **Leaderboard includes parents**: with everyone at 0 XP a parent gets #1 and the trophy. | `ios_F11_07` |
| D-4 | **The parent personal PIN may equal the master PIN.** Copy says "different from the master PIN"; nothing enforces it. | `ios_F3_05` |
| D-5 | **Completing future-dated chores from the Chart** (points credited early, irreversible). | `ios_F13_10` |
| D-6 | The Apple disclosure promises a "7-day trial" to a returning household. Trial eligibility is Apple's call. | `ios_F16_08` |
| D-7 | The S-14 / S-24 / S-26 copy wording. | |
| D-8 | **S-37**: the payment disclosure is Apple-worded on Android too. What should Android (Google Play) users see? | `and_F16_01` |
| D-9 | **S-25**: tutorials never appear because `tutorialStore.shouldShow` returns `false` on purpose ("spawning one per screen on first login and spamming the user"), while Tutorial Settings lists them all as "New". Re-enable them with a better cadence (and persist "seen"), or remove Tutorial Settings? | `ios_F11_08..09`, `and_S25_01..02` |

---

## Layout audit follow-ups (2026-11-10; fixed in batch 3, 2026-11-13)

Found during layout audit batch 2 (#831, released to main `063ca97`, OTA `aabb1f7d`) by click-through on an iPhone SE at Accessibility XL and a small Android at font 1.3 + larger display size (320×676dp). Leke asked for these to be recorded, **not fixed**, in that batch. Batch 3 (`fix/layout-audit-batch3`) fixed or closed them; each was verified by real click-through, old (develop) bundle vs new, on the SE at Accessibility XL and the 320dp Android at font 1.3.

| Finding | Status |
|---|---|
| S-42 | **FIXED** — the title area scrolls with the suggestions (chores + rewards); default spacing unchanged |
| S-43 | **CLOSED** — steps 3–5 + signup walked clean at Accessibility XL; two new low findings, S-47 / S-48 |
| S-44 | **FIXED** — on a narrow row the time moves under the chore name, so the chip keeps its full size on one line |
| S-45 | **FIXED** — Pay / Decline wrap below the text; the date stays on one line |
| S-46 | **FIXED** — Create Chore close button labelled "Close" (also Edit Chore ×3, Create Chore "Remove icon") |
| S-47, S-48, S-49 | **OPEN** — found while verifying batch 3; recorded, not fixed |

### S-42 · MEDIUM · FIXED (batch 3) (may block setup at large text) · iOS (SE, Accessibility XL) — setup "Add chores" / "Add rewards": the suggestions are squeezed to a thin strip
On setup step 2, the title ("Add chores"), description and hint stay fixed, and the Continue footer is pinned. At Accessibility XL, together they leave only a sliver for the suggestion grid; the chips show as clipped stubs ("the L…", "Car", "t Sho…"). The step needs at least one chore to continue, so a large-text user may not be able to get past it. The Rewards step shares the layout (`SetupTitleArea` fixed + pinned footer). Fix direction: let the title area scroll with the suggestions. Screens `SE_axxl_SETUP/s04_chores_a..b`.

### S-43 · MEDIUM · CLOSED (batch 3) (coverage gap) · iOS — setup steps 3–5 and the signup form were not walked at Accessibility XL
Rewards, Allowance, Review and the account/signup form were not verified at large text, because getting past step 2 needs a suggestion from S-42's squeezed strip. Steps 1 (intro) and 2 (household) were verified. Re-walk after S-42.

**Re-walked 2026-11-10 (batch 3, new bundle, SE at Accessibility XL):** added a chore through the now-scrolling grid, three rewards, skipped allowance, Review, then the account form (email, password, COPPA notice, both consent boxes). Every step: no sideways movement, no element past either edge, the Continue / "Continue to signup" CTAs on screen. **Clean — closed.** Two low findings from the walk, filed below and not fixed: S-47, S-48.

### S-44 · LOW · FIXED (batch 3) · Android (320dp, font 1.3) — calendar day-detail panel: the "Incomplete" status chip breaks mid-word
In the month view's day panel, each chore row's status chip sits in a narrow column and wraps mid-word ("Incom / plete"). Screen `A320_f13/c04_calendar_month_b`.

**Fix (batch 3):** the row measures its width; when the text column would be narrower than `Layout.minReadableTextWidth` × the text scale, the fixed time column goes away and the time shows under the chore name. Normal rows on a normal phone at default size keep the column. A first attempt (shrink-the-chip-to-fit) was dropped after the device check: `minimumFontScale` is iOS-only, so on Android the chip shrank to about half size.

### S-45 · LOW · FIXED (batch 3) · Android (320dp, font 1.3) — Points & Allowance pending-payment rows: the date breaks mid-word
The payment date ("Mon, November 9, 2026") wraps mid-word ("Mon, No / vember 9") in the text column beside the Pay / Decline buttons. Screen `A320_admin/a13_allowance_a`.

### S-46 · LOW (accessibility) · FIXED (batch 3) · both — Create Chore: the back/close control has no accessibility label
The header's close glyph exposes only the icon-font character, with no `accessibilityLabel`, so a screen reader announces nothing useful. Found when the click-through driver couldn't find a "Back"/"Close" control there.

### S-47 · LOW (accessibility) · iOS (SE, found on the S-43 walk) — setup chore / reward editors: the icon "clear" glyph has no label
In the setup "Customize" editor for a chore and for a reward, the small glyph beside "Change Icon" (it clears the icon) exposes only the icon-font character (`\uf24b`), so a screen reader announces nothing useful. Same class as S-46, in `SetupChoreEditor` and the setup reward editor. Not fixed in batch 3 (found during the S-43 walk).

### S-48 · LOW · iOS (SE, Accessibility XL) — setup preset cards truncate long names, some mid-word
On "Add chores" / "Add rewards" the three-column preset cards cut names to two lines with an ellipsis ("Clean Win…", "Skip One…", "Pick Dinn…"), and long first words break mid-word ("Garba / ge D…", "Repla / ce A/…"). Same on the old (develop) bundle. The full name is in the card's accessibility label and in the editor it opens, so nothing is unreachable, but a large-text user reads clipped names. Possible fix: drop to two columns when the text scale is large. Not fixed in batch 3.

### S-49 · LOW · iOS (SE, Accessibility XL) — Points & Allowance: the "Pending Payments" count badge spills off the right edge
The section title is so large at Accessibility XL that the count chip beside it ("3") sits at x=371 with width 18 on a 375pt screen, so it's half cut off. It's the same on the old (develop) bundle, so batch 3 didn't cause it. Fix direction: let the title row wrap (`flexWrap`) like the other label/value rows. Not fixed in batch 3.

## Not findings (checked and ruled out)

| What it looked like | What it actually was |
|---|---|
| An adult "Kid" (age 26) is accepted | The under-18 DOB floor was removed at Bryson's request; it's a one-line revert if wanted |
| Text-field truncation ("Movie Nig", "Ice Cre", "Sweep Fami", "bryson@demo.househ") | idb typing faster than the loaded simulator's JS. Typed in chunks with pauses, every field kept its full value |
| Adjust Points committed 1 instead of 100 | The same tooling speed; slow typing commits correctly |
| The kid's redemption note "not saved" | My query read a nonexistent attribute; `kid_comment` is saved |
| Ice Cream "not deducted" | My arithmetic missed a +50 allowance; the ledger reconciles |
| Catch-up of 29 instances paid only 5 points | By design: Bryson #2's latest-due-only guard. The toast honestly says "+5 pts" |
| The PIN lockout "doesn't trigger" | My taps landed while the pad was frozen (S-29); spaced attempts locked the household server-side after 5 |
| (Android) Jack's Make Bed shows Rare **locked** at "32/50 completions to Epic" | Seeded `completion_count=32` with only 3 real approvals; Feed the Dog (40 real approvals) awarded Rare correctly |
| (Android) The vc7-equivalent APK crashes at launch ("No BuiltInsLoader implementation") | My local Gradle build stripped `META-INF/services`. It's not the EAS-built Play AAB |
| (Android) Sibling rows on the kid Home don't respond to taps | They're inert there by design; the S-21 path is via the Calendar |

## Unconfirmed

- The resubscribe checkout for the seed household offers the $1 consent fee and a trial again. The seed household has no real Stripe history, so the server may be right. It needs a genuinely lapsed household (time-dependent).

## Phase 0 cross-check (iOS, main build)

**Android (main build):** a forged `househeld://payment-return?flow=setup&status=success` on a never-paid household → "Finishing setup…" → "Still processing… as soon as your payment confirms" (held ≥50 s). No false success (`and_P0_05..06`). The vc7-JS walk stays **untested**: my local vc7-equivalent APK crashes at launch (build artifact, above).

- The forged **resubscribe** return on an unentitled household → **"Still Confirming"** (correct; #770 present).
- The real web resubscribe → "Payment Confirmed!", server `trialing`, entitled (correct).
