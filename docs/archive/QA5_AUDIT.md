# QA-5 — Phase A audit (Items 2–7)

**Status:** Audit only — no code. For review before Phase B scope lock.
**Date:** 2026-05-29
**Batch:** Bryson Items 2–6 (Item 1 "Due Now" already shipped in QA-2, pending Bryson confirm) + Item 7 (Leke smoke observation).

---

## ⚠️ Two cross-cutting facts that change the plan

1. **There are two admin chore-editor screens**, both reachable, both full editors:
   - `app/(admin)/chores/edit/[id].tsx` — `EditChoreScreen`. Reached from the **chores list** (`chores/index.tsx:78`). **This is the primary editor Bryson/Leke mean.** No delete, save-in-scroll, **no Schedule (i) icon**, autofocus bug.
   - `app/(admin)/chores/detail/[id].tsx` — `ChoreDetailEditScreen`. Reached from the **calendar chore chart** (`ChoreChart.tsx:254`). Already has a header trash + "Edit" label, **already has the (i) icon**, and shares the autofocus bug.
   - Items 3 & 7 must be clear about which screen; Item 4 targets `edit/[id].tsx`. Recommend applying Item 3 to **both** (same bug); Item 7 only `edit` (detail already has it).

2. **Item 6 is a BACKEND change.** All notification titles are backend-generated literals; mobile renders them as-is. → Item 6 needs **pytest + a backend (Heroku) deploy**, and is **not** OTA-deliverable. The other items (2,3,4,5,7) are mobile-only/OTA. See Item 6 + "Ship implications" below — this is a decision point (bundle vs split PR).

---

## ITEM 2 — "Outdoor" preset room

**Finding:** `ROOMS` is a local literal **duplicated in 3 files**, none containing `'Outdoor'` (the value only exists in `CATEGORIES`):
- `chores/create.tsx:54`, `chores/edit/[id].tsx:51`, `chores/detail/[id].tsx:49`
- Current: `['Kitchen','Bathroom','Bedroom','Living Room','Dining Room','Garage','Yard','General','Custom']`

There is **no shared rooms constant**. No icon/styling is attached to room values (plain pills).

**Recommendation:** Add `'Outdoor'` (after `'Yard'`, before `'General'`) to **all 3** lists. Optional cleanup: extract to a shared `src/constants` array to kill the triplication — but that's a refactor; minimal fix is the 3 inserts. (~15 min)

## ITEM 3 — Keyboard auto-shows on edit with custom room/category

**Finding (Q4 confirmed):** The trigger is **`autoFocus`** on the custom-value `TextInput`s:
- `edit/[id].tsx:545` (custom room), `:578` (custom category)
- `detail/[id].tsx:510, :542` (same)

On load, `useEffect` pre-fills a chore whose room/category isn't a preset → `setRoom('Custom')` → the `{room === 'Custom' && <TextInput autoFocus/>}` branch renders **immediately on mount** → iOS keyboard pops with no user action. In `create.tsx` (`:549,:582`) the same `autoFocus` is **fine** because the custom branch only appears *after* the user taps the "Custom" pill — so leave create alone.

**Recommendation:** Gate autofocus to user-initiated selection only. Track a "user just tapped Custom" flag (e.g. `customRoomUserInitiated` set in the pill `onPress`, false on the pre-fill path) and pass it to `autoFocus`. Applies to `edit/[id].tsx` and `detail/[id].tsx`. (~1 h)

## ITEM 4 — Sticky save + delete on the chore editor

**Finding:** On `edit/[id].tsx` the Save button is the **last child inside the ScrollView** (`saveButton`, not sticky) and there is **no delete on this screen at all**. Chore deletion currently lives elsewhere: `chores/index.tsx:197` (row trash + confirm) and `detail/[id].tsx:431` (header trash).

**Recommendation:** Restructure `edit/[id].tsx` render to `ScrollView (form) + sticky footer`. Footer = 50/50 **Delete (ghost) + Save**, matching the QA-1 setup-editor footer pattern (and the existing `requests/[choreId]/new.tsx` / `[choreId].tsx` footers). Add a delete handler → `ConfirmDialog` → `deleteChore(id)` → `router.back()`. (~2–3 h)

**Q1 answer:** `edit/[id].tsx` has **no header trash** — so there is **nothing to remove**; the footer Delete is purely additive. The header-trash-vs-footer question only exists on `detail/[id].tsx` (a different screen, reached from the calendar). Recommendation: add the footer Save+Delete to `edit/[id].tsx`; **leave `detail/[id].tsx`'s header trash as-is** (out of Item 4's stated scope — "the admin chore editor" = the list-edit screen). If Leke wants single-pattern consistency across both editors, that's a small follow-up, but I'd not erase detail's working trash in this item.

## ITEM 5 — 3-dots dropdown chore title truncated

**Finding (Q3):** Not a system menu/popover. On the Assign screen the "3-dots" is the **`ellipsis-horizontal` expand toggle** in `AssignmentGrid.tsx:289`. Tapping it expands an **inline detail panel** (`renderExpandedDetail`, `:228`) showing description + Points/Effort/Schedule. Two issues:
- The chore name in the grid row (`AssignmentGrid.tsx:278`) is `numberOfLines={2}` in a narrow name column → long titles truncate.
- The expanded panel **doesn't render the chore title at all** — so there's no full-title fallback when you expand.

**Recommendation:** Add the **full chore name** (no `numberOfLines`) as a header line at the top of `renderExpandedDetail`. That directly satisfies "show FULL title in the dropdown" without disturbing the fixed-width grid row. (~30–45 min)

## ITEM 6 — Title-case notification titles ⚠️ BACKEND

**Finding (Q2):** **Backend-generated, mobile renders as-is.** 16 inline `title=` string literals, currently sentence-case, across:
- `apps/chores/views.py` (×8: "New chore request" ×2, "Chore awaiting approval", "Chore approved!", "New badge!", "Level up!", "Request accepted", "Request declined", "Chore needs redo")
- `apps/rewards/views.py` (×3: "Reward request", "Reward approved!", "Reward denied")
- `apps/allowance/views.py` (×2: "Allowance paid!", "Allowance declined")
- `apps/subscriptions/services.py` (×1: "Trial ends in 3 days")
- `apps/notifications/services.py` (×1: "On-request chore available")

No shared constants file — literals are inline at each call site. Mobile (`services/notifications.ts`, `NotificationItem.tsx`) passes `title` through untouched. **Titles are static** (never interpolated; only bodies interpolate names).

**Recommendation:** Apply Title Case per Bryson's definition ("first letter of each word capitalized") **inline at the 16 literals** — e.g. "New Chore Request", "Chore Approved!", "Trial Ends In 3 Days", "On-Request Chore Available". Minimal-diff Approach 1 (no new constants module). **No migration** — existing stored notifications keep their old casing (only new ones get Title Case; acceptable, no backfill expected). (~30–45 min + pytest)

**Ship implication:** This is the only backend item → requires **pytest in self-audit** and a **backend deploy** after merge to main. It will **not** ride the OTA. *Decision needed:* bundle Item 6 into the QA-5 PR (one PR, mixed mobile+backend, two deploy actions: Heroku + OTA) **or** split it into its own backend PR. My lean: **split** — keep the QA-5 mobile PR clean/OTA-only, ship Item 6 as a tiny separate backend PR. Awaiting your call.

## ITEM 7 — (i) Schedule explainer missing in admin EDIT

**Finding:** Confirmed missing in `edit/[id].tsx` only. The "3 places" QA-2 #221 added it to were **`SetupChoreEditor`, `create.tsx`, and `detail/[id].tsx`** — `edit/[id].tsx` was missed. Evidence:
- `create.tsx` imports `ChoreSchedulingExplainer` (`:32`), renders the tappable (i) next to "Schedule" (`:706`) + the modal (`:938`).
- `detail/[id].tsx` imports it (`:27`) + renders it (`:902`).
- `SetupChoreEditor` imports it (`:53`).
- `edit/[id].tsx` — **no import**, and its Schedule section header (`:692-693`) is a plain `<Text>` with no (i). (Its other `information-circle-outline` icons at `:624/:765/:825` are unrelated info rows — points/assignee hints.)

**Recommendation:** Mirror `create.tsx`: import `ChoreSchedulingExplainer`, add an `explainerVisible` state, wrap the "Schedule" title in a `sectionTitleRow` with a tappable (i), and render the explainer modal. (~15–30 min)

---

## Answers to Q1–Q4
- **Q1 (Item 4):** `edit/[id].tsx` has no header trash, so nothing to remove — footer Delete is additive. Header trash lives on `detail/[id].tsx` (different screen); leave it. Add sticky Save+Delete (50/50) to `edit` only.
- **Q2 (Item 6):** Backend-generated (16 inline literals, 5 files); mobile renders as-is. Transform on the backend. → backend change, pytest + Heroku deploy, no migration.
- **Q3 (Item 5):** It's the `AssignmentGrid` `ellipsis-horizontal` inline expand toggle (not a system menu). Row title is `numberOfLines={2}`; the expanded panel omits the title. Fix = show full name in the expanded panel.
- **Q4 (Item 3):** Confirmed — `autoFocus` on the custom room/category inputs fires on mount when an existing chore's custom value renders the `Custom` branch. Gate it to user-initiated "Custom" taps. (`edit` + `detail`; `create` is already correct.)

---

## Phase B scope (proposed)

| Item | Files | Backend? | Tests | Est |
|------|-------|----------|-------|-----|
| 2 — Outdoor preset | create/edit/detail `ROOMS` (×3) | no | config — skip | 15 m |
| 3 — autofocus fix | edit + detail | no | jest: no focus on mount, focus on Custom tap | 1 h |
| 4 — sticky save+delete | edit | no | jest: footer present, delete confirm→deleteChore→back | 2–3 h |
| 5 — full title in expand | AssignmentGrid | no | jest: full name shown when expanded | 30–45 m |
| 7 — (i) in edit | edit | no | jest: explainer opens from edit | 15–30 m |
| **6 — title-case notifs** | **backend ×5** | **YES** | **pytest: titles Title-Cased** | 30–45 m |

**Mobile items (2,3,4,5,7):** ~4.5–6 h, OTA-safe, no backend.
**Item 6:** backend-only, needs Heroku deploy — recommend **separate PR**.

**Decision to lock before Phase B:**
1. Item 6 — bundle into QA-5 PR or split into its own backend PR? (lean: split)
2. Item 4 — confirm leave `detail/[id].tsx` header trash untouched (lean: yes).
3. Item 3 — apply to `detail/[id].tsx` too, or `edit` only? (lean: both — same bug.)
4. Item 2 — add to 3 inline lists, or extract a shared constant? (lean: 3 inline, minimal.)

---

*End of Phase A audit. Awaiting decisions to lock Phase B.*
