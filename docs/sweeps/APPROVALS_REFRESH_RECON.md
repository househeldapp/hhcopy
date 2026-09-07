# Approvals list "didn't refresh" after a successful approve — RECON

**Status:** read-only recon, HOLD. No changes made.
**Report (1.0.14):** approved a chore → row stayed in the approvals list →
tapped it again → error "only approving something awaiting approval" → then
everything worked normally.
**Risk tier if built:** 1 (mobile-only; no new endpoint, no money path touched).

---

## Verdict up front

Leke's read is **half right**.

- ✅ **CONFIRMED** — the second tap's rejection is the status guard working as
  designed, and **no double credit is possible**, even hypothetically.
- ❌ **REFUTED** — "the list didn't refresh". The refresh mechanism is present
  and correct on the single-approve path. The row can only have stayed if the
  **first** approve failed on the client while succeeding on the server.
- ★ **The real defect is not a missing refetch — it's a false success.** A
  failed approve still plays the green checkmark ceremony, because
  `handleApproveChore` swallows its error and the caller never checks. That is
  why the first failure was invisible and the second tap looked unprovoked.

So: worth fixing, but **not the thing the report names**. The fix is ~6 lines
inside one handler and touches no list, refetch, or credit logic.

---

## 1. What refreshes the list after an approve

`pendingChores` is a pure `status` filter over the store
(`approvals/index.tsx:215-221`), so a row leaves the list the instant its
instance's status stops being `awaiting_approval` / `pending_request`. There is
no separate list state to invalidate.

| Path | Mechanism | Stale-row self-heal |
| --- | --- | --- |
| Single approve (`choreStore.approveChore`, `choreStore.ts:315-329`) | Maps the **server's returned instance** over the store row | ✗ none |
| Bulk "Approve all N" (`choreStore.bulkApproveChores`, `choreStore.ts:267-286`) | Same server-response map for `result.approved` | ✓ `loadChoresFromApi()` when `result.failed > 0` (`approvals/index.tsx:357-361`) |

**Answer to "optimistic removal, refetch, or nothing":** none of the three as
stated. It is a **server-response map** — not optimistic (it applies the row
the server returned, `status: 'approved'`), and not a refetch.

**Yes, the answer differs between single and bulk.** Bulk is partial-failure
aware: any instance the server refused triggers a forced household refetch, so
a stale row heals itself and the parent gets a split toast. Single approve has
no equivalent — a failed single approve leaves the store untouched and says
nothing. ★ That asymmetry is the whole bug, and bulk already contains the
pattern the fix should copy.

## 2. Missing, or firing and failing?

**Neither — there is no refetch on this path to fail.** The list update is
driven entirely by the mutation response, so:

- If the response arrived, the row left the list. `set()` runs *before* the
  awaited `refreshProfilesFromServer()` (`choreStore.ts:319-325`), so nothing
  after the map can un-apply it.
- If the row stayed, the response never arrived — i.e. `approveChore` threw.

Ruled out along the way:

- **`refreshProfilesFromServer` cannot revert the row.** It touches
  `authStore` + `profileStore` only (`profileRefresh.ts:28-38`); it never writes
  `choreInstances`. This is *not* a repeat of the hotfix-11 `completeChore`
  race (a different mechanism, and the comment at `choreStore.ts:203-210`
  documents why that helper was removed from *that* path only).
- **The response mapper cannot throw.** `mapApiInstanceToInstance`
  (`services/chores.ts:140-168`) is the same mapper the list load uses, and
  `due_time` is non-null (`chores/models.py:234`, `default="23:59"`), so
  `.slice()` is safe.
- **No focus refetch exists.** The only refetch is the mount `useEffect`
  (`approvals/index.tsx:203-213`) — which is exactly why leaving the screen and
  returning made it "work normally".

### ★ Why the failure was silent

Two independent concealments, both on the popup approve path:

1. **`handleApproveChore` swallows** (`approvals/index.tsx:329-331`):
   `catch { apiErrorAlert(...) }`, no rethrow, returns `void`. It also
   early-returns silently on its `inFlight` guard (line 319).
2. **`handleChoreApproveFromPopup` plays the checkmark unconditionally**
   (`approvals/index.tsx:421-443`): `await handleApproveChore(...)` then
   `setShowApproveCheckmark(true)` with no success check. A failed approve
   renders the same green ceremony as a successful one, then dismisses the
   popup 700 ms later.

And the error message itself was very likely unseen on tap 1: `apiErrorAlert`
routes to the **root-mounted** `GlobalToast` (`app/_layout.tsx:161`), while the
chore popup is `PortalSafeModal` → a native `RNModal` window on iOS
(`PortalSafeModal.tsx:52-59`). iOS draws the root toast **behind** that window.
This is already documented in-repo as an established fact, with a local-toast
workaround shipped for the same reason at
`components/setup/SetupRewardEditor.tsx:194-197` ("the previous showAlert fired
the root GlobalToast, which iOS draws BEHIND the modal window, so the feedback
was invisible"). The screen's own success `<Toast>` is outside the modal too.

★ This also explains the *ordering* Leke saw. Toasts auto-dismiss after 3 s
(`Toast.tsx:35`) but the popup closes after 700 ms
(`APPROVE_CHECKMARK_MS`) — so an error raised **inside** the popup becomes
visible for ~2.3 s **after** it dismisses. The guard message appearing "after
the second tap" is consistent with the second tap's own 400 surfacing late.

### Why the server had already approved — candidates, none provable from here

1. **Heroku 30 s H12.** `approve()` makes up to **three blocking Expo push HTTP
   calls inside the `@transaction.atomic` view** (`notifications/services.py:80`
   → `push.py:169` `PushClient().publish_multiple`, no explicit timeout; approved
   + badge + level-up). H12 kills the response while the worker finishes and
   **commits**. The client's axios timeout is 60 s (`api.ts:305`), i.e. *longer*
   than the router's — so Heroku wins this race, and the client sees a 503 HTML
   page → fallback copy, no `detail`.
2. **Network drop after commit** (backgrounded app, carrier handoff).
3. **Double-fire of the Approve button.** Both the `inFlight` guard (line 319)
   and `disabled` (line 860) read state that hasn't re-rendered yet, so two
   taps in one tick fire two requests — one 200, one 400. ★ Listed for
   completeness but it **does not fit this report**: the 200 would have removed
   the row.

★ **Sentry cannot arbitrate.** `apiErrorAlert` captures with
`tags: {source: 'apiErrorAlert', title}` (`apiErrorAlert.ts:151-154`), but
telemetry is off in prod (DSN deleted, Kids 1.3 flip) — there is no capture for
tap 1. Candidate (1) is the one worth instrumenting if this recurs.

## 3. The error Leke saw — confirmed expected, no double-credit risk

**Confirmed.** `apps/chores/views.py:1076-1088` (pre-fix: 1063-1069):

```python
if instance.status not in (Status.AWAITING_APPROVAL, Status.REJECTED):
    raise ValidationError("Only awaiting_approval/rejected instances can be approved.")
```

DRF renders that as `400 {"detail": "..."}`;
`extractApiErrorMessage` returns `obj.detail` verbatim
(`apiErrorAlert.ts:104`) and `showAlert` prefixes the call-site title, so a
stale tap produces exactly:

> **Could not approve: Only awaiting_approval/rejected instances can be approved.**

Word-for-word what was reported. It is the guard, not a new failure.

> ★ **Superseded:** the guard string above is quoted as Leke saw it in 1.0.14.
> The build pass reworded it to *"This chore is no longer awaiting approval — it
> may already have been approved."* The guard itself is unchanged.

**Double credit is impossible on this path — three layers, all intact:**

| Layer | Where | Effect |
| --- | --- | --- |
| Status guard | `views.py:1076-1088` | Rejects any non-`awaiting_approval`/`rejected` row |
| `select_for_update()` row lock | `views.py:1075` | Two concurrent approves serialize, so the guard can't be straddled |
| Unique DB constraint | `allowance/models.py:153-158` `unique_chore_reward_credit_per_instance` (`type="chore_reward"`, `reference_id`) | A second credit raises `IntegrityError` → 400 "This chore has already been credited." |

The `F()` balance bump (`views.py:1115-1118`) is inside the **same savepoint**
as the `PointTransaction` insert (`_log_chore_reward`, `views.py:134-140` (unchanged)), so
a constraint hit rolls the balance back with it. Approved-is-final is enforced
too: `redo` (`views.py:1060`) and `cancel` (`views.py:1162`) both refuse an
approved row, so nothing legitimately re-opens a credited instance.

★ **One nuance worth recording:** the second constraint people remember —
`XPTransaction` unique `reference_id` (`gamification/models.py:126-128`) — **no
longer participates** in chore credit. The XP engine writes no row for a zero
award (`gamification/services.py:55-71`), and per-completion XP is now always 0.
The `PointTransaction` constraint is therefore the **sole** DB backstop. It is
sufficient (points are the only thing moving), but the "two constraints" mental
model is now one.

## 4. Is it worth fixing?

**The refresh: no. The false checkmark: yes.**

- Leaving the refresh alone is correct — it isn't broken, and the report's
  premise is refuted. Adding a post-approve refetch "just in case" would paper
  over the failure instead of surfacing it, and costs a household-wide
  round-trip on every approval.
- But this is **not cosmetic**. The parent was shown a **success animation for
  an action that failed**, and the error explaining why was drawn behind the
  modal. Recommending "leave it" would mean shipping a screen that lies about a
  credit action. The self-correction Leke observed is a screen remount, not the
  code recovering.
- Money is genuinely safe (§3), and the worst outcome remains a confusing
  error — so this is **not urgent** and does not need to hold anything. But the
  fix is small, contained, and doesn't reopen the approvals refresh model.

## 5. Smallest change

**A — mobile only, ~6 lines, one handler (recommended).** Reuse the pattern
`handleApproveAll` already has:

1. `handleApproveChore` returns `boolean` instead of `void` — **line 424 is its
   only call site** (verified by grep across `app/` + `src/`).
2. In `handleChoreApproveFromPopup`, on `false`: close the popup and
   `await loadChoresFromApi()` instead of playing the checkmark — mirroring
   `if (result.failed > 0) await loadChoresFromApi()` (line 359).

That kills the false success **and** heals the stale row, on the failure path
only. Nothing changes on the success path. Test: the harnesses already exist
(`__tests__/screens/ApprovalsApproveAll.test.tsx`,
`ApprovalsParentCatchUp.test.tsx`) — add a rejected-approve case asserting no
checkmark + one refetch.

**B — backend, one string (optional, needs a deploy).** See attribution below.

**C — local in-modal `<Toast>` (do NOT fold in).** Would make errors raised
inside the popup actually visible, following the `SetupRewardEditor` precedent.
Larger, and it touches the popup's layout — separate PR if wanted.

### Attribution — is #654 or #672 implicated?

- **Longstanding, not a regression.** The swallow arrived in **#135**
  (`7c576e1`); the unconditional checkmark ordering arrived with the
  approve-ceremony in **#144** (`2177585`, ε-approve). Both predate #654 and
  #672.
- **#654 (`be41a2a`) — not implicated.** It touched this screen for **copy
  only** (points-vs-"XP" labels; the `APPROVER_XP_BONUS` mirror notes). No
  handler, error, or list logic.
- **★ #672 (`c3c6f8d`) — implicated, but in the *message*, not the behaviour.**
  That sweep rewrote the *neighbouring* stale-row error in the same file to
  `"Already finished: {names}. Pull down to refresh."` and **left `approve()`'s
  raw internal string untouched**. So the developer-facing wording Leke saw is a
  **gap in the error-message sweep**, not new damage. (#672's mobile change was
  `apiErrorAlert.ts` — the admin-PIN-cancel silencer — which doesn't reach this
  path.)
  ★ Caveat if fixing B: the sibling's copy **cannot be reused verbatim** —
  neither approvals list has a `RefreshControl`, so "Pull down to refresh"
  would instruct the parent to do something the screen doesn't support.

### Adjacent, UNVERIFIED, out of scope

`AdminPinPrompt` is also root-mounted (`app/_layout.tsx:157`) and built on the
shared `ui/Modal` (`AdminPinPrompt.tsx:62`). `approve` is admin-gated
(`views.py:575-597`), so if the admin token expires while the chore popup is
open, the PIN prompt may be drawn behind the same native modal window — leaving
the approve promise pending with no visible cause. Not reproduced, not part of
this report; flagged only so it isn't rediscovered as a separate mystery.
