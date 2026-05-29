# Item 13 — "Accept kid-requested chore opens a configuration form" (Phase A audit)

**Status:** Audit only — no code. For review before Phase B scope lock.
**Date:** 2026-05-29
**Origin:** Bryson QA batch Item 13. Previously rejected with the broader "Request Chore rework"; **Richard has reapproved this specific item.**

> Bryson's ask: *"Accepting a chore that is requested by a child for admins should pull up a new request form with the user already selected that way they can still add point rewards for the user to earn."*

---

## TL;DR

The accept-with-points capability **already exists end-to-end** — store, service, and backend all accept a `reward_points` override. The **only** gap is the UI: today the Accept button calls `acceptKidRequest(id, null)` immediately, with no chance to set points. Item 13 = insert a small config screen between the Accept tap and that call.

- **Backend change needed?** ❌ No — `accept-request` already takes `reward_points`. (Only true if we *also* want due-date/time/reassignment overrides, which Bryson did not ask for.)
- **New store/service plumbing?** ❌ No — `acceptKidRequest(instanceId, rewardPoints)` already threads points through.
- **What's actually new?** One mobile config screen + rewiring two Accept buttons to navigate to it. **Mobile-only, ~2–3 h.**

---

## 1. Current request flow

| Stage | Where | Detail |
|-------|-------|--------|
| **Originate** | `mobile/app/(app)/chores/request.tsx` (kid) → `kidRequestChore(choreId, profileId)` | Kid taps **Request** on an `on_request` chore. Kid can only request existing on-request chore templates — not free-form. |
| **Store** | Backend `ChoreInstance` in status **`pending_request`** (no separate request table) | `POST /chores/{choreId}/kid-request/` body `{profile_id}`. Creates an instance: `assigned_to = requested_by = kid`, `due_date = today`, `due_time = chore.complete_by_time`, `per_instance_reward_points = null`. Admins notified (`CHORE_REQUEST_RECEIVED`). |
| **Show to admin** | `(admin)/requests/index.tsx` → **Requests** tab → "Incoming — from kids", **and** `(admin)/requests/[choreId].tsx` → "Active Requests" | Both list `status === 'pending_request'` instances. (This is the **Requests** flow — distinct from **Approvals**, see §6.) |
| **Accept / Decline** | Both screens | Accept → `acceptKidRequest(id, null)`; Decline → `declineKidRequest(id, feedback)` (deletes the instance). |

## 2. Current accept flow (code path)

**Mobile (two call sites, both pass `null`):**
- `(admin)/requests/index.tsx:284` — green ✓ → `acceptKidRequest(ci.id, null)`
- `(admin)/requests/[choreId].tsx:59` — "Accept" → `acceptKidRequest(id, null)`

**Store** (`choreStore.ts:262`): `acceptKidRequest(instanceId, rewardPoints?) → choresApi.acceptKidRequest(instanceId, rewardPoints)` then replaces the instance in state.

**Service** (`services/chores.ts:393`):
```ts
POST /chores/instances/{instanceId}/accept-request/  body: { reward_points: rewardPoints ?? null }
```

**Backend** (`apps/chores/views.py` `ChoreInstanceViewSet.accept_request`):
- Validates `status == PENDING_REQUEST` (else 400).
- If `reward_points` present → sets `instance.per_instance_reward_points` **and** `chore.default_request_points` (so the value sticks as the next default).
- Transitions **`pending_request` → `incomplete`**. Notifies kid (`CHORE_REQUEST_ACCEPTED`).
- **Does not create** a chore/instance — pure transition. Assignee unchanged (already the requesting kid).
- **Immediate**, not background.

So accept already supports a points override; the UI just never offers it.

## 3. What needs to change

| Layer | Change |
|-------|--------|
| Mobile — Accept buttons | Both Accept call sites navigate to a config screen instead of calling `acceptKidRequest(id, null)` directly. |
| Mobile — config screen | New screen pre-filled with: chore name/icon (read-only), requesting kid (read-only — "already selected"), **Reward points** (`PointStepper`, default `chore.defaultRequestPoints`). |
| Mobile — on save | Call the **existing** `acceptKidRequest(instanceId, points)`; pop back; surface API errors via `apiErrorAlert`. |
| Backend | **None** for points-only scope. (Optional extension only if due-date/time overrides are added — see Q4.) |

## 4. Existing architecture to reuse

- **`(admin)/requests/[choreId]/new.tsx`** — the closest template. It's the *admin-initiated* request-assignment form (NOT the accept path; it calls `createRequestAssignment` → `POST /chores/{id}/request-assignments/`). It already has the exact UI we want: `CalendarDatePicker` + `DateWheelPicker` + reward-points field defaulting to `chore.defaultRequestPoints` + assignee picker. **Model the Item 13 screen on this**, minus the assignee picker (the kid is fixed) and the date/time pickers (unless backend is extended).
- **`PointStepper`** (shared UI, polished in QA-3 Item 3) — drop in for the points field instead of the raw `TextInput` `new.tsx` uses.
- **QA-3 Item 2 parallel** — same shape as "open an editor pre-filled vs blank." Here we open a config form pre-filled from the pending instance.
- **`(admin)/chores/create.tsx`** accepts pre-fill params via `useLocalSearchParams` (`name/effort/points/room/category/scheduleType`) — but it *creates a Chore*, the wrong operation. **Do not reuse for accept.**

## 5. State-machine questions / edge cases

- **Cancel-without-saving:** the `pending_request` instance already exists independently of the form. If the admin opens the config screen and backs out, we simply never call `acceptKidRequest` → instance **stays `pending_request`**, re-openable later. No auto-decline. *(Confirms Q1 instinct.)*
- **Kid cancels while admin has the form open:** kids *can* self-cancel a `pending_request` (see `request.tsx` `ctaStateFor` → `'cancel'`, which deletes the instance). If that happens mid-form, the eventual `acceptKidRequest` hits a deleted/again-non-`PENDING_REQUEST` instance → backend 400/404. Handle gracefully: `apiErrorAlert` + pop back + refresh the list (the now-stale card disappears on reload).
- **Double-accept:** backend re-validates `status == PENDING_REQUEST`, so a second accept 400s — safe.

## 6. Where admin sees requests + relationship to other flows

- **Requests** live in `(admin)/requests/*` (index Requests tab "Incoming", and the per-chore detail). Badge count via `useTotalPendingRequests`.
- **Approvals** (`(admin)/approvals/index.tsx`, `awaiting_approval → approved/rejected`) are a **separate** flow — kid *completed* a chore, admin approves. Item 13 does **not** touch approvals.
- **QA-2 "Due Now":** that work was the *kid-side* CTA derivation (`ctaStateFor` in `chores/request.tsx`) for `incomplete/upcoming/awaiting_approval`. It shares the `ChoreInstance` status enum but is a different surface. Item 13 is purely the *admin accept* path. **Independent.**

---

## Answers to Q1–Q5

**Q1 — Cancel-without-saving:** Confirmed. The instance stays `pending_request` (the form is just a gate before the accept call). Admin can re-open later. No auto-decline.

**Q2 — Pre-fill source:** The kid request is **minimal** — `{profile_id}` against an existing `on_request` Chore; it carries no title/description/suggested points. Pre-fill comes from: the **Chore** (name, icon — read-only), the **requesting kid** (already on the instance as `assigned_to`/`requested_by` — shown selected/read-only), and **points default = `chore.defaultRequestPoints`** (same default `new.tsx` uses; backend also persists this on accept). The admin's job is to confirm/adjust points, not to fill in the chore.

**Q3 — Reuse vs new screen:** New dedicated screen (e.g. `(admin)/requests/accept/[instanceId].tsx`), **modeled on `new.tsx`** and reusing its components (`ScreenHero`, `PointStepper`, pickers). Do **not** reuse `create.tsx` (it creates a Chore, wrong op) and do **not** overload `new.tsx` (it creates new assignments via a different endpoint). The accept screen's Save calls the existing `acceptKidRequest`.

**Q4 — API contract:** No new endpoint needed. `accept-request` already accepts `reward_points`; `acceptKidRequest(instanceId, points)` already plumbs it. A new/extended endpoint is required **only** if we also want due-date/time or reassignment overrides — backend currently locks those at request-creation (`due_date = today`, `due_time = complete_by_time`). Bryson's ask is points-only, so recommend **no backend change**.

**Q5 — Multi-step UX:** Single screen. The payload is essentially "points for this one kid + a read-only summary." `new.tsx` is already a single scroll form; the accept screen is even simpler (no assignee multi-select). No need for review→configure→confirm steps.

---

## Proposed Phase B scope

**Recommended (points-only, matches Bryson exactly, mobile-only):**
1. New screen `(admin)/requests/accept/[instanceId].tsx`: read-only chore + kid header, `PointStepper` defaulting to `chore.defaultRequestPoints`, **Accept** (calls `acceptKidRequest(instanceId, points)`) + Back.
2. Rewire both Accept buttons (`requests/index.tsx`, `requests/[choreId].tsx`) to `router.push` the new screen instead of `acceptKidRequest(id, null)`.
3. Graceful handling if the instance vanished (kid cancelled): error + back + refresh.
4. Tests: mobile render/nav test (Accept navigates, not immediate accept), pre-fill defaults to `defaultRequestPoints`, save calls `acceptKidRequest` with the entered points.

**Optional add-on (needs a backend change — confirm with Bryson/Richard):** also let the admin adjust **due date/time** on accept. Requires extending `accept_request` to read/persist `due_date`/`due_time` (+ pytest). Adds ~1–2 h and a Heroku deploy. *Recommend deferring unless explicitly wanted — Bryson only mentioned points.*

**Effort:** points-only ≈ **2–3 h** (one screen + 2 rewires + tests), no backend, OTA-safe. With due-date/time ≈ 4–5 h + backend deploy.

**Risk:** Low for points-only — reuses existing accept endpoint + components; the two Accept buttons are the only behavior change; decline/cancel/approve paths untouched.

---

*End of Phase A audit. Awaiting review to lock Phase B scope (esp. the Q4 decision: points-only vs also-due-date/time).*
