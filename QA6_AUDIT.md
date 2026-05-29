# QA-6 — Phase A audit (Leke smoke-pass bugs)

**Status:** Audit only — no code. For review before Phase B scope lock.
**Date:** 2026-05-29
**Source:** Leke full smoke pass on TestFlight (iOS). 6 issues; Issues 1 & 2 appeared to contradict prior audit claims — resolved below.

---

## 🔑 Unifying insight (explains 1 & 3, and why they slipped through)

`PortalSafeModal` renders **differently per platform**: on **web** it's an absolute `createPortal` overlay (modals stack freely); on **iOS** it's a native `RN.Modal` (a separate native window — you generally cannot present a second modal *over* an already-open one when the second is a **sibling** rendered from the root).

The setup chore editor is itself a `PortalSafeModal`, but its secondary modals — `ChoreSchedulingExplainer` (Issue 1) and `EmojiPicker` (Issue 3) — are rendered as **siblings outside** that modal (`SetupChoreEditor.tsx:455` and `:460`, after `</PortalSafeModal>`). On **web** (Leke's usual review surface via `npx serve dist`) they stack fine → looked correct in QA-2/3/5. On **iOS TestFlight** they can't present over the open editor → "tap does nothing." `create.tsx`'s explainer works because that screen is **not** inside a modal.

This is why these regressed silently and why both bugs are real.

---

## ISSUE 1 (HIGH) — Setup chore editor (i) does nothing

- **Where:** `mobile/src/components/setup/SetupChoreEditor.tsx`
- **Root cause:** The `(i)` is correctly wired (`onPress → setExplainerVisible(true)`, `:325`), and `<ChoreSchedulingExplainer>` renders (`:455`) — **but outside** the editor's `PortalSafeModal`. On iOS the explainer's own `PortalSafeModal` (RNModal) can't present over the open editor modal → nothing appears. Works on web (overlay stacking). `create.tsx` works because it's a full screen.
- **Evidence:** `ChoreSchedulingExplainer` uses `PortalSafeModal` (`ChoreSchedulingExplainer.tsx:5,32`); editor renders it as a sibling after `</PortalSafeModal>` (`SetupChoreEditor.tsx:453–458`).
- **Fix:** Move `<ChoreSchedulingExplainer>` **inside** the editor's `PortalSafeModal` tree (a descendant presents within the same native window).
- **Effort:** ~30 min · **Risk:** Low (re-parent JSX).

## ISSUE 3 (MEDIUM) — "Create your own" icon picker won't open

- **Where:** `SetupChoreEditor.tsx` (blank state, but applies to all states)
- **Root cause:** **Same as Issue 1.** `EmojiPicker` is rendered as a sibling outside the editor's `PortalSafeModal` (`:460`); on iOS it can't present over the open editor. The blank-state path is identical to preset-edit — it's broken in both; Leke just hit it via "Create your own." (Not blank-state-specific.)
- **Note:** `SetupRewardEditor.tsx` has the **same** structure (EmojiPicker outside its `PortalSafeModal`) → its icon picker is broken on iOS too. Fix both for parity.
- **Fix:** Move `<EmojiPicker>` (and `<ConfirmDialog>`) inside the editor `PortalSafeModal` in both setup editors.
- **Effort:** ~30–45 min (both editors) · **Risk:** Low.

> Issues 1 + 3 are one fix pattern: **re-parent the secondary modals inside the editor's PortalSafeModal.** Verify on iOS (web already worked, which is what hid them).

## ISSUE 2 (MEDIUM) — Calendar detail (i) "missing"

- **Where:** `mobile/app/(admin)/chores/detail/[id].tsx`
- **Finding (resolves the "conflict"):** The `(i)` **is** present in code — trigger at `:736` (`onPress → setExplainerVisible(true)`) + icon `:741`, explainer rendered `:910`. So my QA-5 statement "detail has the icon" was **accurate**. BUT it lives inside the **"Schedule" `AccordionSection`** (`:731`), which is **collapsed by default** (`AccordionSection defaultOpen = false`). On the detail screen at rest the Schedule section is closed → the `(i)` isn't visible → looks "missing." Expanding Schedule reveals it, and tapping works (detail is a full screen, not a modal).
- **Fix options:** (a) leave as-is (works when expanded) — but fails Leke's visibility expectation; (b) **default the "Schedule" accordion open**; (c) surface the explainer trigger at the section header even when collapsed. Recommend **(b)** or (c) for parity with create/setup. *Decision needed.*
- **Effort:** ~15–30 min · **Risk:** Low.

## ISSUE 4 (LOW, intermittent) — Setup screen freeze after selecting a chore

- **Where:** `mobile/app/(setup)/chores.tsx` + `SetupChoreEditor`
- **Audit:** No infinite loop or heavy sync work found on the selection path. `ALL_TEMPLATES` is computed once at module load; `suggested`/handlers are memoized; `patch()` debounces a backend PATCH (async, non-blocking). The only async ops on select/save are the debounced `flush()` PATCH and modal mount. No reproducible cause from static read.
- **Hypothesis:** Most likely a transient modal-presentation hiccup on iOS (related to the Issue 1/3 nested-modal handling) or a slow debounced flush coinciding with a tap. Not consistently reproducible.
- **Recommendation (per Q4):** **Don't speculatively rewrite.** Add Sentry breadcrumbs around editor open/save and `flush()` (start/success/error) + capture if a flush exceeds N seconds, so the next occurrence is diagnosable. Re-evaluate once the Issue 1/3 modal re-parenting lands (may incidentally resolve it).
- **Effort:** ~30 min (telemetry only) · **Risk:** Very low.

## ISSUE 5 (LOW) — Keyboard "Done" missing on first open

- **Wrapper is fine:** `src/components/ui/TextInput.tsx:80` sets `returnKeyType={returnKeyType ?? (multiline ? 'default' : 'done')}` — a **static** default, first-render-safe. So wrapper-based inputs are correct.
- **Gaps — direct `react-native` TextInputs with no `returnKeyType`:**
  | File | Lines | In modal? |
  |------|-------|-----------|
  | `src/components/FeedbackButton.tsx` | 120–130 | **Yes** (Modal) — top suspect |
  | `src/components/ui/PointStepper.tsx` | 77–107 | inside editors |
  | `src/components/chores/RecurrenceConfig.tsx` | 213/252/316 | varies |
  | `app/(app)/rewards/index.tsx` | 97–105 | no |
  | `app/(admin)/rewards/index.tsx` | 59–65 | no |
- **Root cause (Q2):** Not the wrapper. It's these direct RN TextInputs lacking `returnKeyType`; the "missing first time, present second" timing is the classic modal keyboard-accessory init race (FeedbackButton, inside a Modal). Numeric inputs (PointStepper/RecurrenceConfig) have no native return key at all and rely on an accessory.
- **Fix:** Add `returnKeyType="done"` to the non-numeric direct inputs (search bars, feedback), and ensure numeric inputs use the existing `KeyboardDoneAccessory`/`inputAccessoryViewID` pattern (as allowance already does). Prefer routing through the wrapper where easy.
- **Effort:** ~30–45 min · **Risk:** Low.

## ISSUE 6 (HIGH) — Accepted kid chore not in kid's list

- **Where:** Item 13 accept flow → kid chores list.
- **Data path is correct — NOT a filter bug (hypothesis C eliminated):**
  - Backend `accept_request` (`views.py:624–648`) transitions `pending_request → incomplete`, keeps `assigned_to`, returns the serialized instance.
  - `ChoreInstanceViewSet.get_queryset` (`views.py:401–415`) returns all household instances; no status/scheduleType exclusion. `loadFromApi` calls `listInstances()` with no params → gets it back.
  - `choreStore.acceptKidRequest` (`:262–272`) replaces the instance in `choreInstances`; `chores/index.tsx` reloads via `useFocusEffect → loadFromApi()` on focus.
  - `getTodayInstances` (`choreStore.ts:411–419`) filters only `dueDate === today` + `assignedTo === profile` — **no status or scheduleType filter** → an `incomplete` `on_request` instance due today IS included; serializer maps `assigned_to → assignedTo` correctly.
- **So why the symptom?** Two real gaps remain that the static path doesn't cover:
  1. **No pull-to-refresh on the kid chores list** — only a focus reload (`useFocusEffect`). If the kid is on a separate session/device, nothing refetches until the screen re-focuses; there's no `RefreshControl` to force it. (Hypothesis A.)
  2. **Active instances whose `dueDate` ≠ exactly today fall through every kid tab.** `getTodayInstances` requires `dueDate === today`; `getUpcomingInstances` requires `dueDate > today`. An accepted request whose `due_date` is **before** today (request made a prior day, or a UTC-vs-device-local boundary at `kid_request` time, `views.py:269` uses `now.date()`) is **incomplete but past-due → shown in neither Today nor Upcoming nor Completed → invisible to the kid.** This matches "doesn't appear even after refresh."
- **Fix:** (1) include overdue-but-active instances in the "Today" selector (`dueDate <= today && status not approved`) so an accepted request always surfaces; (2) add `RefreshControl` (pull-to-refresh) to the kid chores list. (1) is the robust fix; (2) covers staleness.
- **Effort:** ~1–2 h · **Risk:** Medium (touches the kid's primary list selector — needs a store test + a manual repro to confirm same-day vs cross-day).
- **To confirm the exact repro:** ask Leke whether the request was made and accepted the **same day** (→ leans hypothesis A/refresh) or across days (→ confirms the past-due gap).

---

## Q&A
- **Q1 (Issue 6 refresh):** `acceptKidRequest` updates the store in place; the kid list reloads on focus via `loadFromApi()`. There is **no pull-to-refresh** — that's a gap. The robust fix is the selector (include overdue actives), plus adding `RefreshControl`.
- **Q2 (Issue 5 wrapper):** The wrapper's `returnKeyType` default is static and first-render-safe — it is **not** the cause. The gaps are direct RN TextInputs that bypass the wrapper (esp. inside the feedback Modal).
- **Q3 (Issue 2 / PR #221 scope):** The `(i)` IS in `detail/[id]` (`:736/:910`) and the explainer's docstring lists setup+create+detail — it was wired to detail. My QA-5 audit ("detail has it") was correct; what I missed was that it sits inside a **collapsed** accordion, so it's not visible at rest. Not a misreport, but an incomplete observation.
- **Q4 (Issue 4 freeze):** Not reproducible statically; no loop/heavy-sync found. Right move = **telemetry, not speculative fix** — add Sentry breadcrumbs around editor open/save/flush + a slow-flush capture, and re-check after the Issue 1/3 modal re-parenting.

## Phase B scope (proposed)

| Issue | Fix | Backend? | Test | Est |
|-------|-----|----------|------|-----|
| 1 | Move `ChoreSchedulingExplainer` inside editor PortalSafeModal | no | jest: (i) opens explainer | 30m |
| 3 | Move `EmojiPicker`/`ConfirmDialog` inside PortalSafeModal (both setup editors) | no | jest: icon tap opens picker | 30–45m |
| 2 | Default-open (or surface) the Schedule accordion on detail | no | jest: (i) present/visible | 15–30m |
| 5 | Add `returnKeyType="done"` to direct RN TextInputs (+ accessory for numeric) | no | jest: returnKeyType set | 30–45m |
| 6 | Today selector includes overdue actives + pull-to-refresh | no | jest: accepted/overdue instance shows | 1–2h |
| 4 | Sentry telemetry on setup editor open/save/flush (no behavioural change) | no | n/a | 30m |

**All mobile-only / OTA-safe — no backend, no Heroku.** Total ~3–4.5 h. Bundle as one mobile PR (multi-commit), or split Issue 6 (HIGH, larger) from the rest. *Decision: one PR or split 6?*

**Decisions needed before Phase B:**
1. Issue 2 — default-open Schedule accordion vs surface trigger at header? (lean: default-open)
2. Issue 6 — confirm same-day vs cross-day repro with Leke; ship both the selector fix + pull-to-refresh regardless? (lean: yes, both)
3. Issue 4 — telemetry-only this round (defer any "fix")? (lean: yes)
4. One PR for all 6, or split Issue 6? (lean: one PR, 6 commits)

---

*End of Phase A audit.*
