# QA-9 — Phase A audit (Bryson batch, 20 items)

**Status:** Audit only — no code. For review before Phase B scope lock.
**Date:** 2026-06-05
**Source:** Bryson QA-9 triage (20 items, this week's TestFlight pass). Decisions 1–5 returned by Leke and folded in below.
**Outcome:** All fixes are **mobile-only / OTA-safe** (no new native module). Overdue stacking ships **display-only** (Option A); the data-model variant (Option B) is deferred behind an explicit ask. Ship single-target after Bryson installs 1.0.5.

---

## 🔑 Two unifying insights

### 1. #11 + #17 are ONE systemic fix — and it's the third report of this class
The keyboard-dismiss accessory (`inputAccessoryViewID` + `<KeyboardDoneAccessory>`) is wired in exactly **three screen-level spots** (`(setup)/allowance.tsx:343/384`, `(setup)/members.tsx:87/110`, `(admin)/allowance/settings.tsx:395/444`). But the two **shared components** that host numeric inputs have **no accessory at all**:

- **`PointStepper.tsx`** — raw `RNTextInput`, `number-pad` (`:77`) + `decimal-pad` (`:99`); `returnKeyType="done"` is **inert on number pads** (no native return key). Hosted by **8 screens**: setup chores, setup rewards, in-app chore create/edit/detail, reward create/edit, allowance adjust, request accept.
- **`RecurrenceConfig.tsx`** — three raw `RNTextInput` `number-pad` fields (`:213/253/318`), same inert `returnKeyType`. Hosted by **5 screens**: SetupChoreEditor, in-app chore create/edit/detail, AllowanceCustomRules.

**The fix is NOT per-screen.** Give `PointStepper` and `RecurrenceConfig` their own internal `inputAccessoryViewID` and render one `<KeyboardDoneAccessory>` inside each component. That fixes **13 host screens** (setup **and** in-app, satisfying parity) in **2 components**, and ends the recurrence (QA-6 Issue 5 was the prior report of this class). This is the highest-leverage fix in QA-9.

### 2. Bryson is testing an OLD build (pre-1.0.5) — some items may already be fixed in `develop`
The kebab role-gate Bryson reports in #8b **already exists in current `develop`** (`(app)/chores/[id].tsx:382`, `isAdmin ? <IconButton> : undefined`). #1's intro card has **no truncation constraint** in current code (free-wrapping `Text`, short copy). Both were likely fixed after the binary Bryson is on (`ben-147`). **Action: re-verify #1 and #8b against the 1.0.5 build before doing any work — they may be no-ops.** This is also why the ship plan waits for his install (single-target) rather than dual-publishing into a stale build.

---

## Workstream A — BUGS

### #4 (MED) — Bell badge staleness
- **Where:** `src/components/ui/TabHeader.tsx:23,72` reads `unreadCount` from `useNotificationStore` (`unreadCount = notifications.filter(n => !n.isRead).length`).
- **Root cause:** `app/(app)/notifications.tsx` loads via a **mount-only `useEffect` (`:170`)** — there is **no `useFocusEffect`**. Home (`app/(app)/index.tsx:60`) reloads on every focus; notifications doesn't. So after marking-read and navigating back, the header badge never refetches → stale count.
- **Fix:** add `useFocusEffect → notificationStore.loadFromApi(activeProfile?.id)` to the notifications screen (mirror Home). Per the symmetric-refresh rule, ensure mark-read updates the header source, not just local list state.
- **Effort:** ~30 min · **Risk:** Low · **OTA-safe, no backend.**

### #5a (MED) — Closing a proof photo doesn't reopen the chore detail
- **Where:** `app/(admin)/approvals/index.tsx`.
- **Root cause:** tapping a proof thumbnail calls `closeChorePopup()` (`:487`, sets `selectedChore = null`) **and then** opens the full-screen photo modal (`setPhotoModalUri`). Closing that modal does **only** `setPhotoModalUri(null)` (`:760`) — `selectedChore` is already null, so the chore detail popup never comes back. (There **is** a lightbox here — `PortalSafeModal` at `:759` — my pre-triage "no viewer" note was the wrong screen; this is the approvals flow.)
- **Fix:** stop unconditionally closing the popup. Remember the chore id when opening the photo (`setPhotoChoreId(ci.id)`), and on modal close restore `selectedChore` from it. Pairs with #5b (same modal).
- **Effort:** ~1 h · **Risk:** Low · **OTA-safe, no backend.**

### #9 (MED) — DOB resets/wrong on the second child
- **Root cause (confirmed — NOT store lag):** `DateWheelPicker` keeps **internal** `hasOpened`/`showPicker` state (`DateWheelPicker.tsx:53,57`) that resets **only on mount**. After adding kid 1, `MemberPicker` correctly resets the form (`dobTouched=false`, `dobDate=defaultDob()`, `MemberPicker.tsx:94–97`) — **but the picker instance persists** (role stays `'member'`, no `key`), so its `hasOpened` stays **stale-true**. For kid 2 it shows the default date (~8 yrs ago) **instead of the "Select birthdate" placeholder**, and `onOpen` won't refire to flip the `dobTouched` gate (`:156`) — so the "Add kid" button is disabled while a date looks filled. Reads as "DOB reset/wrong on second child."
- **Fix:** one line — `key={members.length}` on the `DateWheelPicker` (or the form block) so it remounts per add and internal state resets. (Alt: lift `hasOpened` to a controlled prop.)
- **Effort:** ~20–30 min · **Risk:** Low · **OTA-safe, no backend.**

### #11 (HIGH) — Done button / full setup-tree TextInput inventory
Full inventory of the setup tree + shared components it renders:

| Input | File:line | Keypad | Accessory? | Verdict |
|---|---|---|---|---|
| Email / Password | `(setup)/account.tsx:160/173` | email/default | n/a | ✅ native return |
| Household name / add-name | `(setup)/members.tsx:68`; `MemberPicker.tsx:143` | default | n/a | ✅ |
| Master PIN | `(setup)/members.tsx:80` | numeric | ✅ `PIN_ACCESSORY_ID` | ✅ |
| Allowance amount | `(setup)/allowance.tsx:338` | numeric | ✅ `AMOUNT_ACCESSORY_ID` | ✅ |
| Chore/reward name·desc·room·category·checklist | `SetupChoreEditor:465/513/547/581/668`, `SetupRewardEditor:346/356` | default | n/a | ✅ (multiline desc intended) |
| **PointStepper points** | `PointStepper.tsx:77` | **number-pad** | ❌ | ❌ **no Done** |
| **PointStepper dollars** | `PointStepper.tsx:99` | **decimal-pad** | ❌ | ❌ **no Done** |
| **RecurrenceConfig ×3** | `RecurrenceConfig.tsx:213/253/318` | **number-pad** | ❌ | ❌ **no Done** |

- **Conclusion:** the only broken inputs are the **5 numeric fields in the two shared components**. Fix = make those components self-accessory (see Insight 1). Identical to #17; same PR.
- **Effort:** ~1.5–2 h (both components + **iOS-device verification** — numeric keyboards have no native return key) · **Risk:** Low · **OTA-safe, no backend.**

---

## Workstream B — OVERDUE STACKING (#6 + #7) — LOCKED: Option A (display-only)

**Current model:** `ChoreInstance` (`backend/apps/chores/models.py:188`) is one hard DB row per `(chore, assigned_to, due_date)` (`UniqueConstraint :246`), each with its own `status`, `xp_awarded`, `current_streak`, approval timestamps. "Overdue" is **client-derived** (`choreStore.ts:19` `getDisplayStatus`: `incomplete && now > due`). The kid list already groups by status and shows a count ("Overdue (3)") but renders N separate rows (`chores/index.tsx:59`); admin approvals lists each instance flat (`approvals/index.tsx:90`).

**Decision (locked):** **Option A — display-only grouping.** Group consecutive overdue instances of the same recurring chore into one row ("Take out trash — 3 missed") that expands to the individual instances; completion/approval/points stay per-instance behind the row. Zero backend, OTA-safe, reversible, kills the visual stack Bryson described — and his own follow-up ("you can leave that feature out… since we are stacking instances") confirms he cares about the visual stack, not the accounting.
- **Where:** kid list `chores/index.tsx:59` (`groupByStatus`) + a new expand/collapse row; admin `approvals/index.tsx:90`.
- **Effort:** ~3–4 h · **Risk:** Low · **OTA-safe, no backend.**

**Option B (data-model aggregation) — DEFERRED, someday-sprint behind an explicit Bryson ask.** Would add `missed_count`/`missed_dates` (or a new table), rewrite instance generation + complete/approve + serializers + streaks, require a lossy backfill, and ship via Heroku-from-`main` (not OTA), ~20–25 h. **The one question that gates any future B work:** *when N overdue occurrences are combined, does completing the stack award points/streak **per occurrence** or **once**?* Noted here so it's on record — **not blocking A.**

---

## Workstream C — UX BATCH

### #2 (LOW) — Approvals "scheduled for" vs "purchase" date format
- **Root cause:** "Purchase" uses `format(parseISO(rd.createdAt), 'MMM d, yyyy h:mm a')` (`approvals/index.tsx:678`); "Scheduled for" uses the `formatDateTime` helper (`:197–203`) with `'MMM d, h:mm a'` — **missing the year**.
- **Fix:** add `yyyy` to the helper's format string (`:199`) so both read `MMM d, yyyy h:mm a`. Both chore + reward rows share the helper, so one change aligns all.
- **Effort:** ~10 min · **Risk:** Low · **OTA-safe, no backend.**

### #3 (TRIVIAL) — Schedule preview window → 60 days
- **Root cause:** `SchedulePreview.tsx:17` `const PREVIEW_DAYS = 14;` (day-bounded loop) + label "next 14 days" (`:108`).
- **Fix:** `PREVIEW_DAYS = 60` + update label text. Shared component rendered by SetupChoreEditor + in-app create/edit → **parity automatic.**
- **Effort:** ~5 min · **Risk:** None · **OTA-safe, no backend.**

### #5b (MED) — Multi-photo navigation on approvals
- **Finding:** `ChoreInstance.photos` is a **`string[]`** (`src/types/index.ts:233`); approvals already renders them as horizontal thumbnails (`approvals/index.tsx:477`), but the modal shows a **single** `photoModalUri` with no next/prev.
- **Fix:** track a photo index (open with `idx`), add prev/next chevrons (and optionally a swipe gesture) cycling `selectedChore.photos`. Ships with #5a (same modal).
- **Effort:** included with #5a (~1 h combined) · **Risk:** Low · **OTA-safe, no backend.**

### #8 (LOW) — Chore-detail 3-dot menu
- **Where:** `app/(app)/chores/[id].tsx` (the only kebab in the app).
- **(b) Hide from child accounts — ALREADY DONE in `develop`:** kebab is `isAdmin ? <IconButton> : undefined` (`:381`), menu is `isAdmin && overflowOpen` (`:392`); `isAdmin = activeProfile?.role === 'admin'` (`:205`). **Bryson saw this on the pre-1.0.5 build (`ben-147`) — re-verify post-install; likely a no-op.**
- **(a) Add Cancel — net-new:** the menu has only Approve/Reject and no dismiss-without-acting path (no outside-tap scrim). Add a "Cancel" item (`setOverflowOpen(false)`) and a full-screen scrim Pressable behind the menu.
- **Effort:** ~30 min · **Risk:** Low · **OTA-safe, no backend.**

### #10 (LOW) — Chore-editor validation popups (parity violation)
- **Root cause:** `SetupChoreEditor` validates in `handleSave` (`:347–379`) but surfaces failures as an **inline red caption** at the form bottom (`:916`) — usually scrolled off-screen ("no feedback"). The **in-app** editors (`create.tsx`/`edit/[id].tsx:154–156,287–338,923`) already use a visible **`Toast`** for the same errors.
- **Fix:** mirror the `Toast` pattern in `SetupChoreEditor` (it already exists at `src/components/ui/Toast.tsx`) — replace the `setError` inline path with toast state. Closes the parity gap.
- **Effort:** ~45 min · **Risk:** Low · **OTA-safe, no backend.**

### #13 (MED) — Checklist-step reorder: arrows → drag handles (both editors)
- **Root cause:** checklist steps reorder via **up/down arrow buttons** in **all three** editors — `SetupChoreEditor.tsx:662–707`, `(admin)/chores/create.tsx:652–688`, `edit/[id].tsx:663–699` (each with a `moveChecklistItem` handler). Bryson wants a 3-line (≡) tap-and-drag handle.
- **Fix:** reuse the existing `RotationOrderList.tsx` pattern (`DraggableFlatList` + `reorder-three-outline` handle on native, arrow fallback on web, `nestedScrollEnabled` for the form ScrollView). Extract a small `ChecklistReorderList` and drop it into all three editors. **Parity rule: all three change together.**
- **Effort:** ~2–3 h (3 files + nested-scroll verify) · **Risk:** Med · **OTA-safe, no backend.**

### #20 (LOW) — DOB display → "Month Day, Year · Age #"
- **Root cause:** setup member list shows `` `DOB ${member.date_of_birth}` `` → "DOB 2018-06-05" (`MemberPicker.tsx:123`). An age-from-DOB calc already exists (COPPA gate, `(auth)/login.tsx:116–118`).
- **Fix:** extract a shared `formatDobWithAge(dob)` helper (reuse the login.tsx age math) → "June 5, 2018 · Age 8"; apply at `MemberPicker.tsx:123`. **Scope flag:** `(app)/profile/edit.tsx:97` also renders DOB but as an **editable field** (MM/DD/YYYY) — that's an input, not a label; confirm with Bryson whether "members screen" includes it (lean: member-list display only).
- **Effort:** ~45 min · **Risk:** Low · **OTA-safe, no backend.**

---

## Workstream D — TRIVIAL

### #1 (verify) — Setup intro card #4 ("Allowance") cut off
- **Finding:** in current `develop`, `(setup)/intro.tsx` cards use a free-wrapping `Text` with **no `numberOfLines`/height clamp** (`:124`), and card 4's body is short ("Optional. Set a weekly amount per kid if you want automatic payouts." `:55`). **No truncation is reproducible statically** → likely already fixed in `develop` (Bryson on `ben-147`) or device-specific.
- **Action:** re-verify on the 1.0.5 build. If still clipped, it's a flex-row text-shrink issue — add `minWidth: 0`/`flexShrink: 1` to `stepBody`. Trivial either way.
- **Effort:** ~10 min if real · **Risk:** None · **OTA-safe.**

### #12 (TRIVIAL) — Preset chore catalog
- **Where:** `src/mocks/choreTemplates.ts` (frontend mock — **not** backend-seeded → OTA-safe). "Feed Pet" (`:53`) and "Walk Dog" (`:61`), General/Pet Care.
- **Fix:** replace "Walk Dog" → "Walk Dog (AM)" + "Walk Dog (PM)"; replace "Feed Pet" → "Feed Pet (AM)" + "Feed Pet (PM)"; add "Change Kitty Litter". Net **+3 presets** (AM/PM splits replace originals).
- **Effort:** ~15 min · **Risk:** None · **OTA-safe, no backend.**

### #14 (TRIVIAL) — Allowance "Disabled" pill → "None" (both screens)
- **Root cause:** the pill truncates. Label defined in **both** `(setup)/allowance.tsx:51` and `(admin)/allowance/settings.tsx:140` as `{ value: 'disabled', label: 'Disabled' }` — **perfect parity**.
- **Fix:** relabel **both** to `label: 'None'`. **Keep the enum value `'disabled'`** (store/backend unchanged).
- **Effort:** ~5 min · **Risk:** None · **OTA-safe, no backend.**

### #15 (PREPARED — pending 1-line Bryson confirm) — Default period → "Custom"
- **Root cause:** both screens default the period to `'disabled'` (`(setup)/allowance.tsx:100`; `(admin)/allowance/settings.tsx:158` via `EMPTY_CONFIG.period` `allowanceStore.ts:58`); a `'custom'` option exists in both. Read alongside #14/#16, #15 = the period **default selection**, which Bryson wants set to **Custom**.
- **⚠️ This reverses the shipped opt-in default-disabled decision (Phase 3).** Per Decision 2: prepare the change (`'disabled'` → `'custom'` in both screens + store; ensure `customRules` is initialized so a custom-default screen isn't empty), **and Leke confirms with Bryson in one line before that specific commit ships.**
- **Effort:** ~30 min · **Risk:** Low–Med (must init custom rules) · **OTA-safe, no backend.**

### #16 (TRIVIAL + parity flag) — Auto-payout default ON
- **Root cause:** both default **OFF** — setup `(setup)/allowance.tsx:110` (`?? false`); in-app `(admin)/allowance/settings.tsx:169` via `EMPTY_CONFIG.autoPayout = false` (`allowanceStore.ts:63`). Bryson asked for **setup ON**.
- **⚠️ Parity:** he named only setup. Lean = flip **both** ON for parity (and `EMPTY_CONFIG`), but flag for a one-line confirm so we don't unilaterally change the in-app default.
- **Effort:** ~10 min · **Risk:** Low · **OTA-safe, no backend.**

### #17 — Numeric keypad accessory → **identical to #11.** Same fix, same PR (see Insight 1).

### #18 (NO-OP — closes the open caption thread) — Static rate label + dynamic caption
- **Finding:** already coexist. Both allowance surfaces stack a static `= $X` conversion below the input via column flex (`(setup)/allowance.tsx:351`; `(admin)/allowance/settings.tsx:389`, documented in-code as "Phase 3 hotfix 10 Item 1"). **This resolves the previously-open caption question** — static label and dynamic caption coexist without overflow. **No code; closes on Bryson's nod.**

---

## #19 — COPPA / disclosure links (launch-relevant — leads PR-1)

- **Finding:** the parental-consent flow exists at `app/(auth)/direct-notice.tsx`: discloses what's collected/used/shared, lists processors (DigitalOcean, Expo, Sentry, Stripe) in the body and the second consent checkbox (`:95,145`), links **"Read the full Privacy Policy →"** via `Linking.openURL('https://househeld.app/privacy')` (`:13,109`), and gates on two checkboxes (`:115`).
- **Gaps (cheap):** (1) **no Terms of Service link** (no `/terms` anywhere); (2) no Privacy/Terms links on the account/profile settings screens (`profile/index.tsx`, `(admin)/profiles/index.tsx`); (3) external-browser only, no in-app fallback.
- **Fix:** add a `/terms` URL constant + Terms link, and surface Privacy/Terms on the account page.
- **Effort:** ~45 min · **Risk:** Low · **OTA-safe, no backend.**
- **⚠️ Boundary:** we audit only that links **exist and resolve**. **Content adequacy of `/privacy` and `/terms` is Richard's**, not engineering's — flag separately; it's a launch dependency we don't own.

---

## Decisions

**Returned by Leke (folded in above):**
1. **#6/#7:** Option A (display-only) **locked**; Option B deferred behind explicit ask; the per-occurrence-vs-once points question is recorded as the gate on any future B sprint (does **not** block A).
2. **#15:** prepared as default-selection = **Custom** (reverses default-disabled); Leke confirms with Bryson in one line before that commit ships → audited as **"prepared, pending confirm."**
3. **#5a:** confirmed real on the approvals proof-photo path (`approvals/index.tsx:487/760`) — not a no-repro.
4. **#13:** confirmed **checklist-step** reorder (arrows in 3 editors), not rotation order — reuse `RotationOrderList` drag pattern, all three editors.
5. **Ship timing:** **wait for Bryson's 1.0.5 install; single-target everything incl. #19.** Revisit dual-publishing #19 only if his install stalls past ~2 days.

**Still open (one-line confirms — don't block scope):**
- **#16** auto-payout: flip in-app default ON too (parity), or setup-only?
- **#20** DOB format: member-list display only, or also the profile-edit field?
- **#1 / #8b** re-verify on the 1.0.5 build — likely already fixed in `develop` (no-ops).
- **#18** confirm the existing coexisting-caption layout matches intent (expected no-op).

---

## Ship plan & dual-publish reality

All audited fixes are **OTA-safe** — no new native module is introduced (`KeyboardDoneAccessory` already exists; `Linking`, `DraggableFlatList`, `Toast` already in use). Only overdue **Option B** (deferred) would be backend/non-OTA (Heroku-from-`main`).

**Dual-publish trap:** A-4 is pending Bryson's 1.0.5 install; his current device polls **`ben-147`** until then. OTA'ing QA-9 in the interim would force every publish to **both** targets (ben-147 + the 1.0.5 channel) or he won't see it. **Per Decision 5: wait for his install (hours-to-a-day, fired off the moment the push banner verifies), then OTA QA-9 to the single target.** Channel is `production` (not `preview`). If install stalls >~2 days, dual-publish **#19 only**.

## Phase B — PR sequencing

| PR | Contents | Backend? | Est |
|---|---|---|---|
| **PR-1** (launch) | #19 disclosure + Terms links | no | ~45 min |
| **PR-2** (systemic) | #11 + #17 — self-accessory `PointStepper` + `RecurrenceConfig` (fixes 13 host screens) | no | ~2 h |
| **PR-3** (bugs) | #4 bell refresh · #9 DOB `key` · #5a+#5b approvals photo (restore + multi-nav) · #8a Cancel (+#8b verify) | no | ~3 h |
| **PR-4** (overdue) | #6+7 display-only grouping (Option A) | no | ~3–4 h |
| **PR-5** (UX) | #2 date format · #3 60-day preview · #10 setup validation Toast · #13 checklist drag (3 editors) · #20 DOB+age | no | ~4–5 h |
| **PR-6** (trivial/config) | #12 presets · #14 None label · #15 Custom default *(after confirm)* · #16 auto-payout default *(after confirm)* · #1 *(if still repro)* | no | ~1.5 h |
| no-op | #18 (caption coexists) · #8b & #1 if confirmed already-fixed in develop | — | — |

Spine PR-1→PR-4 is as previously accepted; PR-5/PR-6 batch the newly-unblocked items and may be merged/reordered at Leke's discretion. **Total ~14–16 h**, all OTA, single mobile target after 1.0.5 install.

---

*End of Phase A audit.*
