# QA-3 — Setup ↔ In-App Editor Parity Audit (Phase A)

**Status:** Audit only — no code written. For review with Leke before Phase B scope lock.
**Date:** 2026-05-29
**Scope:** Bryson batch items 2, 3, 4, 7, 8 (item 13 deferred pending clarification).

---

## TL;DR — what actually matters for launch

| Item | Editor | Severity | One-line verdict |
|------|--------|----------|------------------|
| **3** | Chore editor | 🔴 High | Setup hardcodes **reward points = 5** regardless of effort, and drops description / photo / room / category. Points is the real bug. |
| **7** | Reward editor | 🟠 Med | Setup only offers Unlimited/Monthly limits, no description, no scheduling/approval toggles. Per-user pricing & image are *correctly* deferred. |
| **8** | Allowance | 🟡 Low-Med | Same data model (single global config + per-kid amounts). Setup just can't pick **which day** payouts land — backend silently defaults to Monday / 1st. |
| **2** | Build from scratch | 🟢 Trivial | The editor *already* supports a blank draft (`initial={null}`). Just needs a button to open it. No new UI. |
| **4** | Start over | 🟢 Trivial | `setupStore.discard()` already does the full wipe. Just needs a gated button + confirm dialog on the intro screen. |

The two "build" / "start over" items are essentially free (existing code already supports them). The parity items (3/7/8) are where the real Phase B decisions live — and most gaps are **intentional onboarding simplifications**, with a small number of genuine bugs.

---

## ITEM 3 — Chore Editor

**Component pair:**
- **Setup:** `mobile/src/components/setup/SetupChoreEditor.tsx` (modal, opened from `app/(setup)/chores.tsx`)
- **In-app:** `mobile/app/(admin)/chores/edit/[id].tsx` (and its near-identical mirror `create.tsx`)

**Shared data type:** `SetupChore` in `mobile/src/services/setup.ts` — notably the type *already* carries `description`, `monthly_days`, and `recurrence_pattern: 'custom'`, none of which the setup editor surfaces.

### Fields / Options Comparison

| Field/Option | Setup | In-app | Gap? | Recommendation |
|--------------|-------|--------|------|----------------|
| Name (required) | ✅ | ✅ | none | — |
| Icon (emoji picker) | ✅ | ✅ | minor | In-app icon is clearable (→ null); setup always keeps a default 📋. Cosmetic. |
| Description (multiline) | ❌ | ✅ | **MISSING** | Add to setup — low effort, type already supports it. |
| Room (pill + custom) | ❌ (hardcoded `General`) | ✅ | **MISSING** | Optional for onboarding. Defer unless Bryson wants it. |
| Category (pill + custom) | ❌ (hardcoded from preset) | ✅ | **MISSING** | Presets already carry a category; manual edit is low-value in setup. Defer. |
| Effort level (Easy/Med/Hard) | ✅ | ✅ | DIFFERS | Setup lets you pick effort but **ignores it for points** (see next row). |
| **Reward points** | ❌ **hardcoded `5`** | ✅ PointStepper, default keyed to effort (5/15/30) | **🔴 MISSING — real bug** | **Highest priority.** A "Hard" chore created in setup is worth 5 pts; in-app it'd be 30. Add a PointStepper (or at least effort→points defaulting). |
| Require photo (toggle) | ❌ (hardcoded `false`) | ✅ | **MISSING** | Cheap to add; reasonable for setup. |
| Checklist steps (add/reorder/remove) | ❌ | ✅ | **MISSING** | Defer — heavy UI, low onboarding value. |
| Schedule type (Recurring/On-Request) | ✅ | ✅ | none | — |
| Recurrence pattern | partial (daily/weekly/monthly) | full (daily/weekly/monthly/**custom**) | DIFFERS | Custom (ordinal+DOW) missing in setup. Defer — power feature. |
| Recurrence interval (every-N-weeks) | ❌ | ✅ | **MISSING** | Defer — niche. |
| Weekly day picker | ✅ | ✅ | none | Both validate ≥1 day. |
| Monthly day picker | ✅ | ✅ | none | Added to setup in hotfix 9; both 1–28, both validate ≥1. |
| Custom monthly rules | ❌ | ✅ | **MISSING** | Defer with custom pattern. |
| Start date | ❌ (backend backfills) | ✅ | **MISSING** | Defer — sane default exists. |
| Never-recur flag | ❌ | ✅ | **MISSING** | Defer. |
| Complete-by time | ❌ (defaults 23:59) | ✅ | **MISSING** | Defer — default is fine. |
| Schedule preview | ❌ | ✅ | **MISSING** | Nice-to-have, not parity-critical. |
| requires_approval | hardcoded `true` | derived (`points > 0`) | DIFFERS | Tie to points once points is editable. |
| Assignees | ❌ | ✅ | **MISSING (intentional)** | See Q1 — no Profile UUIDs exist pre-signup. |
| Assignment mode (Same/Rotate) | ❌ | ✅ | **MISSING (intentional)** | Depends on assignees. |
| Rotation order (drag) | ❌ | ✅ | **MISSING (intentional)** | Depends on assignees. |
| Chore status summary | ❌ | ✅ | n/a | Only meaningful for an existing chore with instances. |
| Unsaved-changes guard | ❌ | ✅ (`useUnsavedChangesGuard`) | minor | Setup auto-persists via `patch()`; guard less relevant. |

### Recommended Phase B for Item 3 (prioritized)
1. **Reward points** (PointStepper, effort-defaulted) — closes the only true behavioral bug. ⬅ must-fix
2. **Description** — trivial, type already supports.
3. **Require-photo toggle** — trivial.
4. Everything else (room, category, custom recurrence, interval, start date, complete-by, checklist) → **defer**, confirm with Bryson which (if any) he actually wants in onboarding.

---

## ITEM 7 — Reward Editor

**Component pair:**
- **Setup:** `mobile/src/components/setup/SetupRewardEditor.tsx` (modal, opened from `app/(setup)/rewards.tsx`)
- **In-app:** `mobile/app/(admin)/rewards/edit/[id].tsx` (mirror: `create.tsx`)

**Shared data type:** `SetupReward` in `setup.ts` — type supports `limit_period: daily/weekly/monthly/yearly/unlimited` and `requires_scheduling`, but the setup UI only exposes a subset and hardcodes the rest.

### Fields / Options Comparison

| Field/Option | Setup | In-app | Gap? | Recommendation |
|--------------|-------|--------|------|----------------|
| Name (required) | ✅ | ✅ | none | — |
| Description (multiline) | ❌ | ✅ | **MISSING** | Add — trivial, type supports it. |
| Icon (emoji picker) | ✅ | ✅ | minor | In-app clearable; setup keeps default 🎁. |
| Image upload (camera/library) | ❌ | ✅ | **MISSING (intentional)** | Onboarding friction; defer. |
| Point cost | ✅ (plain numeric input) | ✅ (PointStepper, step 10, "10 pts = $1" caption) | DIFFERS | Align UI (stepper + caption) for consistency; low effort. |
| All-Users toggle + **per-user pricing** | ❌ (single price for all) | ✅ | **MISSING (intentional)** | No Profile UUIDs pre-signup (same as chores). Defer. |
| Limit type (Per-User / Per-Household) | ❌ | ✅ | **MISSING** | Consider adding — small segmented control. |
| **Limit period** | partial (Unlimited / Monthly only) | full (Daily/Weekly/Monthly/Yearly/Unlimited) | **🟠 MISSING** | Biggest reward gap. Expand setup options to match. |
| Limit count | ✅ ("times per month") | ✅ (stepper, any non-unlimited period) | DIFFERS | Generalize once full periods land. |
| Weekly reset-day picker | ❌ | ✅ | **MISSING** | Global setting; can default. Defer. |
| Monthly reset-day picker | ❌ | ✅ | **MISSING** | Global setting; can default. Defer. |
| Require-scheduling toggle | ❌ (hardcoded `false`) | ✅ | **MISSING** | Add — cheap, real config. |
| Require-approval toggle | ❌ (hardcoded `true`) | ✅ (auto-true when scheduling on) | **MISSING** | Add alongside scheduling toggle. |
| Unsaved-changes guard | ❌ | ✅ | minor | Setup auto-persists. |

### Recommended Phase B for Item 7 (prioritized)
1. **Limit period** full set (Daily/Weekly/Monthly/Yearly/Unlimited) — main parity gap.
2. **Require-scheduling + Require-approval** toggles — currently silently hardcoded.
3. **Description** — trivial.
4. Point-cost UI alignment (stepper + $ caption) — polish.
5. Per-user pricing, image upload, reset-day pickers → **defer** (per-user is structurally blocked pre-signup anyway).

---

## ITEM 8 — Allowance Editor

**Component pair:**
- **Setup:** `mobile/app/(setup)/allowance.tsx`
- **In-app:** `mobile/app/(admin)/allowance/settings.tsx` (+ `index/distribute/adjust/history` which are runtime/management screens, not config — not parity-relevant)

**Q4 answer (model):** In-app uses a **single global `AllowanceConfig`** (one period + one schedule, shared household-wide) with a `perUserAmounts` map for per-kid dollar/point values — **not** per-kid editors. Setup uses the **same model** (`SetupAllowance`: one period + `per_user_amounts` keyed by member *name*). So the structural model already matches; the gap is purely in **schedule richness**.

### Fields / Options Comparison

| Field/Option | Setup | In-app | Gap? | Recommendation |
|--------------|-------|--------|------|----------------|
| Enable / disable | ✅ toggle + "Set up later" skip | ✅ via `Disabled` period option | DIFFERS (both valid) | Setup's explicit toggle+skip is arguably better onboarding UX. Keep. |
| Period: Daily / Weekly / Monthly | ✅ | ✅ | none | — |
| Period: Custom (ordinal+DOW rules) | ❌ | ✅ | **MISSING** | Defer — power feature. |
| **Weekly day-of-week** | ❌ (never set → backend defaults Mon) | ✅ picker | **🟡 MISSING** | Pick "weekly" in setup → payouts silently land Monday with no choice. Add a day picker if Bryson cares about launch. |
| **Monthly day(s)** | ❌ (never set → backend defaults day 1) | ✅ multi-select 1–28 + preview | **🟡 MISSING** | Same silent-default issue for monthly. |
| Auto-payout toggle | ✅ | ✅ | none | Same semantics, both default off (manual). |
| Per-kid amounts (pts/$ unit toggle) | ✅ | ✅ | none | Both points-canonical, both have UnitToggle. |
| $ caption under amount | ❌ | ✅ ("= $X.XX") | minor | Polish. |
| Payment schedule preview | ❌ | ✅ (last/next payment card) | n/a | Pre-signup — no payment history exists. |
| Pending-distribution banner | ❌ | ✅ | n/a | Runtime-only. |
| Tutorial popup | ❌ | ✅ (`allowance_view`) | n/a | Post-signup only. |
| Unsaved-changes guard | ❌ | ✅ | minor | Setup auto-persists. |

### Recommended Phase B for Item 8 (prioritized)
1. **Weekly day-of-week** + **monthly day(s)** pickers — closes the "silent Monday/1st default" gap. This is the only meaningful parity gap; everything else is runtime or polish.
2. Custom rules, $ caption → **defer**.

---

## ITEM 2 — "Build your own chore from scratch"

**Where it lives:** `mobile/app/(setup)/chores.tsx` — currently two card grids: **"Your chores"** (added) and **"Suggested"** (presets). There is **no blank-slate entry point.**

**Key finding:** `SetupChoreEditor` **already fully supports a from-scratch path.** When opened with `initial={null}` it renders header *"Add chore"* with empty defaults (name blank, 📋 icon, Medium effort, recurring/weekly). The only thing missing is a UI affordance to trigger that mode — every existing open path passes a preset-derived or existing draft.

**Q3 answer (conflict?):** No conflict. There is currently **no** "add custom chore" flow in setup at all (only preset-tap). This is genuinely a new *affordance*, but it **reuses the existing editor** in its already-built blank mode — not a new screen.

### Button placement & behavior
- **Where:** A visually distinct **"➕ Create your own"** card as the **first cell of the "Suggested" grid** (dashed border + plus icon, vs. the solid preset cards). Keeps the card-grid mental model. Alternative: a text button in the title area under "Add chores".
- **State it creates:** calls `setEditorInitial(null); setEditingIndex(null); setEditorVisible(true)` — opens the blank editor; on Save it `patch`es a new `SetupChore` onto `chores` (same path as preset-add).
- **Visually distinct?** Yes — dashed/outline card with `+` glyph so it reads as "create" not "a preset named …".

**Effort:** ~30–60 min (one card component + one handler). No editor changes.

> Note: `app/(setup)/rewards.tsx` has the same preset-only structure — if Bryson wants symmetry, the identical "Create your own reward" pattern applies (`SetupRewardEditor` also supports `initial={null}`). Not in QA-3 scope but trivially parallel.

---

## ITEM 4 — "Start Over" text button

**Q2 answer (existing pattern?):** **Reuse, not net-new.** `setupStore` already has **`discard()`** which does the complete teardown:
- `DELETE /api/anonymous-session/<uuid>/` (backend session) — best-effort, Sentry-logged on failure
- `storedUuidClear()` — removes the `hh_setup_session_uuid` secure-store / localStorage key
- resets all in-memory fields (`householdName`, `masterPin`, `members`, `chores`, `rewards`, `allowance`) with `hydrated: true`

(There's also a `reset()` that only wipes memory — used post-claim on `/(setup)/complete`. For Start Over we want **`discard()`** because it also kills the backend draft.)

### Implementation map
| Question | Answer |
|----------|--------|
| **"Has save data" trigger** | `uuid !== null && hydrated === true` in `setupStore`. UUID is minted lazily on the intro→Continue `ensureSession()` call, so its presence == in-progress setup. |
| **Where the button lives** | `app/(setup)/intro.tsx` — text-only / ghost button in the CTA section, below "Continue". Render only when `uuid !== null`. (Intro is the natural spot: it's the pre-flow preview screen a resuming user passes through.) |
| **What gets cleared** | (1) `setupStore` state via `discard()`; (2) `hh_setup_session_uuid` storage key; (3) backend `AnonymousSession` (the DELETE). No auth tokens to clear — none exist pre-claim. No orphaned server records — Household/Profiles/Chores aren't created until `signupAndClaim()`. |
| **After discard** | navigate to `/(setup)/welcome` (or stay on intro with a fresh empty session minted on next Continue). |

### Confirmation copy (proposed)
> **Title:** Start over?
> **Body:** This permanently deletes the household setup you've started — members, chores, rewards, and allowance. This can't be undone.
> **Confirm:** Start over (destructive) · **Cancel:** Keep my progress

**Effort:** ~30–45 min (gated ghost button + `ConfirmDialog` + `discard()` call + nav). `ConfirmDialog` component already exists and is used throughout.

> ⚠️ One thing to confirm with Leke: where a returning user with save data actually **re-enters** the flow (welcome vs. resumed step). If they don't reliably pass through `intro`, the button may also need to live on `welcome.tsx`. Worth a 2-min check of `(setup)/_layout.tsx` routing before Phase B.

---

## Answers to Phase-A Questions

**Q1 — Chore fields that intentionally don't belong in setup:**
Yes. **Assignees, assignment mode (Same/Rotate), and rotation order** are structurally impossible pre-signup — they reference Profile UUIDs, and Profiles aren't created until `signupAndClaim()`. (Members exist in setup only as `SetupMember` objects keyed by name.) **Chore status summary** is also inherently post-signup (needs live instances). Everything else missing from setup is a *simplification choice*, not a hard constraint — the standout being **reward points**, which is currently a hardcoded `5` and should be editable.

**Q2 — Existing reset/clear pattern for Start Over:**
Reuse `setupStore.discard()` — it already handles backend session deletion + secure-store wipe + in-memory reset. Net-new work is only the gated button, confirm dialog, and post-discard navigation.

**Q3 — Does "build from scratch" conflict with an existing custom-chore flow?**
No. Setup has no custom-chore entry today (preset-tap only). `SetupChoreEditor` already supports a blank (`initial={null}`) mode; Item 2 is just surfacing it with a button. No new editor, no conflict.

**Q4 — Allowance: single config vs per-kid editors?**
Single **global** `AllowanceConfig` (one period/schedule for the household) with a `perUserAmounts` map for per-kid values — both in-app and setup use this same model. Setup already has per-kid amounts + period + auto-pay; the only real gap is the **day-of-week / day-of-month scheduling** (setup falls back to backend defaults of Monday / 1st).

---

## Proposed Phase B scope (for the lock review)

**Tier 1 — genuine bugs / silent-default traps (recommend ship):**
- Item 3: editable **reward points** in setup chore editor (effort-defaulted PointStepper).
- Item 8: **weekly day / monthly day** pickers in setup allowance.
- Item 2: "Create your own chore" card (≈free).
- Item 4: "Start over" button (≈free).

**Tier 2 — cheap parity wins (recommend if time allows):**
- Item 3: description + require-photo toggle.
- Item 7: full limit-period set + require-scheduling/approval toggles + description.

**Tier 3 — defer / confirm with Bryson (likely intentional omissions):**
- Chore: room, category, custom recurrence, interval, start date, complete-by, checklist, assignees*.
- Reward: per-user pricing*, image upload, reset-day pickers.
- Allowance: custom rules.
- (*structurally blocked pre-signup — cannot close without architectural change.)

**Rough effort:** Tier 1 ≈ 3–5 h (points stepper + 2 day-pickers are the bulk; build/start-over are trivial). Tier 1+2 ≈ 6–9 h. Tests written inline per editor. One PR, multi-commit (one commit per item).

---

---

## Design Decisions (Phase B — shipped)

Phase B closed the Tier-1 gaps plus the two cheap reward wins. The
following omissions were **deliberately not built** — documented here so
the choices are on record. If Bryson pushes back on the shipped result,
we revisit on merits.

| Omitted from setup | Item | Rationale |
|--------------------|------|-----------|
| **Assignees / assignment mode / rotation order** (chore) | 3 | Structurally impossible pre-signup — these reference Profile UUIDs, and Profiles don't exist until `signup-and-claim` creates them. Members exist in setup only as name-keyed `SetupMember`s. Assignment is done in-app post-signup. |
| **Description / require-photo / room / category / checklist / custom recurrence / interval / start-date / complete-by** (chore) | 3 | Onboarding simplification. The first-run goal is "get a few chores on the board fast." These are all reachable in the richer in-app editor after signup. (Reward **points** was the one true bug and *was* fixed.) |
| **Per-user pricing** (reward) | 7 | Same Profile-UUID constraint as chore assignees — per-kid prices key on profileId, which doesn't exist yet. Setup ships a single price for all; per-kid pricing is set in-app. |
| **Image upload** (reward) | 7 | Onboarding friction (camera/library permission prompts mid-setup). Emoji icon covers the first-run need; photos are added in-app. |
| **Require-scheduling / require-approval toggles** (reward) | 7 | Sensible onboarding defaults locked in (`requires_scheduling=false`, `requires_approval=true`). Exposing them mid-onboarding adds decisions without first-run value; both are editable in-app. |
| **Custom allowance rules** (ordinal+DOW, e.g. "2nd Tuesday") | 8 | Power feature. Setup covers daily/weekly/monthly with a concrete payout day; custom cadences are an in-app refinement. |
| **"Disabled" as an explicit period** (allowance) | 8 | Setup keeps its clearer Enable toggle + "Set up later" skip instead of a Disabled dropdown entry — better onboarding affordance for an optional step. |

### Behavior decisions worth flagging
- **Chore points are direct-entry, not effort-derived.** Confirmed from
  code: the in-app editor does not derive points from effort (the
  `defaultPts` 5/15/30 map is vestigial). Setup matches: a `PointStepper`
  independent of the effort segment, defaulting to 0 on a from-scratch
  chore (the in-app create default). Presets carry their own
  `suggestedPoints`.
- **`requires_approval = points > 0`** for setup chores, mirroring the
  in-app derivation (previously setup hardcoded `true`).
- **"Start over" lives on `intro`, not `welcome`.** Routing check: every
  returning visitor cold-starts at `/welcome` and can only advance via
  Get Started → `/intro`, so the button is reachable for all returning
  users while the `uuid !== null` gate hides it from fresh visitors.
- **No backend changes.** `signup-and-claim` already reads
  `reward_points`, `description`, `limit_period`, `limit_count`,
  `day_of_week`, and `monthly_days`; the AnonymousSession `data` blob is
  unvalidated on PATCH. So all five items are mobile-only/additive — no
  serializer, migration, or Heroku deploy.

---

*Phase A audit complete; Phase B (Items 2, 3, 4, 7, 8) implemented in this PR.*
