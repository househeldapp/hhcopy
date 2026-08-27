# RECON — overdue notifications for 23:59 (no-deadline) chores

**Status: READ-ONLY. No code changed. HOLD for Leke's scope call.**
**Bryson's ask:** *"If 11:59pm means sometime that day, the user should still be
notified if the day passes and the chore is marked overdue."*
Prior disposition: `BRYSON_FIVE_REPORTS_RECON.md` §2 — "working as designed."
This pass re-tests that verdict against his reasoning rather than restating it.

---

## TL;DR

1. **He is right on the semantics, and the app already agrees with him.** The
   mobile client *already* renders these chores as **Overdue** (red badge) the
   moment local midnight passes — `getDisplayStatus()` in
   `mobile/src/stores/choreStore.ts:22-28` treats a missing/sentinel time as
   `23:59` and flips to `'overdue'`. So the current state isn't "23:59 has no
   deadline"; it's "the UI says Overdue and the notification silently doesn't."
   That inconsistency is the actual defect, and it's his exact wording.
2. **Of the docstring's three justifications, one dies and two survive** — but
   the two survivors are *implementation* objections, not product objections.
   They tell you what the mechanism has to look like; they don't say no.
3. **★ Removing the `.exclude()` alone would fire exactly zero notifications.**
   Heroku Scheduler fires at the top of the hour (prod evidence: `08:00:45`,
   `12:00:37`), so `local_time` is always `HH:00:xx`. The filter needs
   `23:59 < local_time` on the *same* local day — unreachable. Every household
   tz in the curated picker is a whole or half hour offset, so none of them land
   at `:59` either. This is **not** a filter change. It is a second mechanism.
4. **★ "Marked overdue" is not a real state.** `ChoreInstance.Status` has no
   `OVERDUE` member (`backend/apps/chores/models.py:220-226`). Overdue is a
   client-side display derivation only. Worth telling Bryson before building —
   if he is picturing a server-side transition, that doesn't exist and isn't
   needed.
5. **Zero XP impact.** The sweep writes `Notification` rows only, never touches
   `status`. The XP denominator already counts these misses against the kid
   (`INCOMPLETE` is in the denominator). So the miss *already* has a
   consequence — the only thing missing is the telling.
6. **The backlog burst is real but a "yesterday only" morning pass disposes of
   it with no ship-date constant.** Prod numbers below: **1,851** sentinel
   instances are owed with a past due date (oldest 2026-05-19) across 24
   profiles — that's the burst if you sweep history. Restrict to *yesterday*
   and day one is **38 rows → 15 pushes**, which is also the steady-state daily
   rate. The cutoff falls out of the mechanism for free.

**Recommendation: a morning, yesterday-only pass — smallest change that
satisfies his intent.** Two decisions are his/Bryson's, listed in §6.

---

## 1. The three justifications, re-tested

Docstring, `sweep_overdue_chores.py:12-15`:

> *"chores left at the default `due_time == 23:59` have no real deadline and are
> excluded … This also sidesteps the midnight-rollover edge and any
> launch-backlog burst (same-day-only + one-shot)."*

| # | Justification | Verdict under Bryson's reasoning |
|---|---|---|
| 1 | **"no real deadline"** | ❌ **Dies.** 23:59 means *end of the day*, and a day does end. Once the date rolls, the work is unambiguously not done on time — which is why the client already paints it Overdue. The premise that there's no deadline to miss is the weak link, and he found it. |
| 2 | **"sidesteps the midnight-rollover edge"** | ✅ **Survives — as a constraint, not a veto.** It's a true statement about *when you can't fire*, not about *whether the user should be told*. See §2. |
| 3 | **"sidesteps any launch-backlog burst"** | ✅ **Survives — and it's the bigger of the two.** The `same-day-only + one-shot` parenthetical is doing the work here, not the exclusion. Quantified in §3; disposed of by the mechanism in §6. |

There is also a **fourth objection the docstring doesn't state**, which turns
out to matter more than #1: 23:59 is the *model default*, so it means both "the
parent wants end-of-day" and "the parent never opened the time picker." The
current copy can't distinguish them (§6, copy note). That's a copy problem, not
a reason to stay silent.

**One more piece of provenance worth knowing:** `test_sentinel_excluded`
(`test_phase2_jobs.py:181-189`) runs the sweep at `23:59:59 UTC` — a wall-clock
the real hourly scheduler never reaches. The test proves the `.exclude()` line
is wired, but it does *not* prove the exclusion is load-bearing in production.
Per §3, it isn't.

---

## 2. ★ The midnight edge — filter change or new mechanism?

**New mechanism.** Three separate reasons, all in the current command:

| Current shape | Why it blocks a sentinel fire |
|---|---|
| `due_date=local_today` | A 23:59 chore is only overdue on the **next** local day. Same-day-only can never see it. |
| `due_time__lt=local_time` | Needs local wall-clock past `23:59:00`. Hourly scheduler runs at `HH:00:xx` (prod: `08:00:45`, `12:00:37`). Never satisfied. |
| no quiet-hours guard in `notify()` | If it *did* fire at the boundary it would push at **00:00 local** — the worst available time, to a household with children. Nothing in `notifications/services.py` would suppress it. |

**So: removing `.exclude(due_time=SENTINEL_DUE_TIME)` is a no-op change.** It
would ship green, pass review, and deliver nothing. (Stray exception: if a
scheduler tick drifted into `23:59:00–23:59:59` for a UTC household it would
fire once, at midnight. Non-deterministic, and the wrong outcome anyway.)

**Can `send_daily_checkin` host it? Yes — it is already the right shape.**

- Household-local morning gate: fires on the first hourly tick at-or-past
  `Household.daily_checkin_hour` (`default=8`, parent-settable,
  `apps/users/models.py:140`).
- The gate is deliberately `>=`, not `==`, so a drifted or dropped tick
  self-heals later the same day — the lesson recorded in its own docstring
  (`send_daily_checkin.py:6-8`). A yesterday-only pass needs exactly that
  property, or a dropped 8am tick silently eats a day of misses forever
  (one-shot dedupe means there's no second chance).
- It runs hourly on the same scheduler, and is confirmed live in prod
  (3,063 `daily_overview` rows, newest `2026-08-27 12:00`).

Whether to fold the pass *into* that command or stand up a sibling command
reusing its gate is an implementation choice; §6 recommends the sibling and says
why.

---

## 3. ★ The backlog burst — quantified from prod

`househeld-prod-api` / `postgresql-aerodynamic-51288`, read-only `SELECT`s,
`2026-08-27`:

| Cohort | Rows | Profiles |
|---|---|---|
| Sentinel (`due_time='23:59'`) + owed (`upcoming`/`incomplete`) + `due_date < today` | **1,851** | **24** |
| …restricted to `due_date = yesterday` | **38** | **15** |
| Non-sentinel owed + past due (for scale) | 874 | — |
| All chore instances in prod | 4,341 | — |

Steady-state sentinel misses per day: **32–57** (last 10 days). So *yesterday
only* isn't a throttle — it's the natural daily volume.

Concentration (oldest → newest):

| Household | Rows | Kids | Oldest |
|---|---|---|---|
| The Johnson Family | 1,027 | 5 | 2026-05-19 |
| The Scales Family | 229 | 6 | 2026-07-13 |
| The FinalSmoke Family | 165 | 2 | 2026-07-06 |
| The Final Family | 126 | 1 | 2026-07-16 |
| The Simpson Family | 97 | 1 | 2026-05-22 |
| (6 more, ≤74 each) | 207 | — | — |

Two notes on why 1,851 exists at all:

- **`purge_old_data` never cleans these.** It purges only `APPROVED` and
  `REJECTED` instances (`purge_old_data.py:55-57`). Owed instances accumulate
  permanently. The backlog is monotonic, so it is strictly worse the longer the
  decision is deferred.
- **Grouping softens but does not remove the burst.** The sweep groups one
  push per profile per run, so history-wide would be ~24 pushes — but it also
  writes a `Notification` **row per instance** (the silent one-shot markers,
  `sweep_overdue_chores.py:99-110`). Johnson's five kids would get 1,027 rows
  dumped into their notification feeds at once. The push count is not the blast
  radius; the feed is.

**What a cutoff looks like:** you don't need a hardcoded ship-date constant.
`due_date == (local_today - 1 day)` is the cutoff — a morning pass structurally
can't see 2026-05-19. If Leke wants belt-and-braces (e.g. protection against a
backfill or a clock jump), a `due_date >= SENTINEL_OVERDUE_FROM` module constant
set to the deploy date is one line and one test.

---

## 4. XP engine interaction — none

- **Overdue is not a status** (§5), so nothing about firing this notification
  changes any `status` value. The sweep's only writes are `Notification` rows.
- `period_xp.py`: numerator = `APPROVED` + `AWAITING_APPROVAL`; excluded from
  both sides = `REJECTED` + `PENDING_REQUEST`. `INCOMPLETE` and `UPCOMING` sit
  in the **denominator**.
- Therefore a missed sentinel chore **already** costs the kid XP — it's in the
  denominator and not the numerator. The consequence exists; only the
  notification is absent. Worth saying to Bryson: this isn't "misses don't
  count," it's "misses count silently."
- `settle_xp_periods` is deliberately kept separate from this sweep (two
  different idempotency models — see its docstring, `:9-21`). A new
  morning pass must not disturb that; it writes only notifications, so it
  can't.

---

## 5. ★ Is "overdue" a real state? No

`ChoreInstance.Status` (`backend/apps/chores/models.py:220-226`):
`upcoming`, `incomplete`, `awaiting_approval`, `approved`, `rejected`,
`pending_request`. **No `overdue`.** Nothing in `chores/views.py` transitions to
one, and the serializer doesn't synthesise it.

Overdue is **client-side display only**:

```ts
// mobile/src/stores/choreStore.ts:22-28
export function getDisplayStatus(instance: ChoreInstance): DisplayStatus {
  if (instance.status !== 'incomplete') return instance.status;
  const dueDateTime = parseISO(`${instance.dueDate}T${instance.dueTime || '23:59'}:00`);
  if (new Date() > dueDateTime) return 'overdue';
  return 'incomplete';
}
```

→ `ChoreStatusBadge` renders `{ label: 'Overdue', color: Colors.error }`, plus
`OverdueGroupCard` / `groupOverdueByChore` collapse repeats of the same chore,
and the parent catch-up popup (`useParentCatchUpPrompt`) bulk-completes them.

**Two consequences for the conversation with Bryson:**

- His phrase "marked overdue" describes something he genuinely sees on the
  device. He isn't imagining a state that doesn't exist — the badge is real. So
  "working as designed" reads to him as the app contradicting itself, and from
  his seat it does.
- Nothing needs to be *added* to the data model. A notification-only change is
  sufficient and matches how overdue already works everywhere else. If anyone
  proposes an `OVERDUE` status to support this, that's scope creep — it would
  put a time-derived value in a stored column and immediately go stale.

---

## 6. Smallest change that satisfies his intent

**Shape:** a household-local **morning** pass over **yesterday's** owed
sentinel instances, one-shot per instance, grouped per profile.

| Piece | Detail |
|---|---|
| Where | New command `sweep_missed_yesterday` in `apps/notifications/management/commands/`, hourly on Heroku Scheduler; reuses `household_now` + the `now.hour >= household.daily_checkin_hour` gate. **Not** folded into `send_daily_checkin` — that command's dedupe is per-profile-per-day, this one's is per-instance-ever; the `settle_xp_periods` docstring already records why mixing two idempotency models in one command is the thing not to do. |
| Filter | `due_date == local_today - 1`, `due_time == time(23,59)`, `status in (UPCOMING, INCOMPLETE)`. Explicit-time chores stay with the existing same-day sweep — no overlap, no double-notify. |
| Dedupe | Reuse the existing `chore_overdue:{instance_id}` key so a chore can never be nagged by both sweeps. ★ This is the one line that must not be got wrong. |
| Grouping | Same per-profile grouping + silent pre-read markers as the current sweep. |
| Copy | **Must change.** "was due **today** at 11:59 PM" is wrong twice over for this path — it's yesterday, and "11:59 PM" is a sentinel, not a time a parent chose. Suggest omitting the time entirely: `"Dishes" was due yesterday and is now overdue.` / `3 chores were due yesterday and are now overdue.` Bryson owns the wording. |
| Tests | Fires the morning after; does **not** fire at midnight; does not fire for `due_date` older than yesterday; does not double-notify a chore the same-day sweep already claimed; drifted-tick self-heal later the same day. |
| Risk tier | **1** — existing authed/scheduled surface, no new sensitive data, no new dependency, no model change. Device gate: Leke confirms the push actually lands at the household morning hour. |
| Scheduler | ★ New Heroku Scheduler entry required, or nobody is ever notified. Same failure mode as `settle_xp_periods`. Dashboard step — Leke's, not CC's. |

### Decisions needed before build

1. **What hour?** Recommend reusing `Household.daily_checkin_hour` (default 8,
   already parent-settable) rather than a second setting. Consequence: at 8am a
   kid may get *two* pushes back to back — "You have N chores due today" and
   "N chores were due yesterday." **Bryson should decide** whether that's
   acceptable, whether the two should be merged into one message, or whether
   the overdue one should be offset (e.g. `checkin_hour + 1`).
2. **Once or repeating?** Current sweep is one-shot-per-instance-ever, so a
   chore missed on Monday is mentioned Tuesday morning and never again. That
   matches his ask literally ("notified if the day passes"). A repeating nag
   would need a different dedupe key and is a much bigger product question —
   recommend keeping one-shot unless he explicitly asks otherwise.
3. **Who gets it?** Current sweep notifies the **assignee only** (the kid). No
   parent is told. His message says "the user," which is ambiguous. Flagging
   rather than assuming — parent routing would be an extra `notify_admins`
   call, cheap, but it's his call.
4. **Backlog:** confirm yesterday-only is enough, or add the deploy-date
   constant. Recommend yesterday-only; the 1,851 historical rows are
   overwhelmingly test households and firing them helps nobody.

### Not recommended

- Removing `.exclude(due_time=SENTINEL_DUE_TIME)` from the existing sweep — a
  no-op (§2), and it would delete the one line documenting the distinction.
- Firing at the 00:00 local boundary — no quiet-hours guard exists to save it.
- Adding an `OVERDUE` status (§5).
- Changing the `23:59` model default or the 91-preset catalog. Worth noting:
  `ChoreTemplate` in `mobile/src/mocks/choreTemplates.ts` carries **no
  complete-by-time field at all**, so **91 of 91** presets land on the model
  default — not 85 of 91. Every preset-created chore is a sentinel chore unless
  the parent opens the time picker. That's the reach of this decision, and it's
  an argument *for* fixing the notification rather than nudging parents to set
  times.

---

## Files that would change (if approved)

| File | Change |
|---|---|
| `backend/apps/notifications/management/commands/sweep_missed_yesterday.py` | new command |
| `backend/apps/notifications/management/commands/sweep_overdue_chores.py` | docstring only — the sentinel rule stops being "excluded, full stop" and becomes "handled by the morning pass" |
| `backend/apps/notifications/tests/test_phase2_jobs.py` | new `TestMissedYesterdaySweep`; `test_sentinel_excluded` keeps its meaning (the *same-day* sweep still skips 23:59) |
| Heroku Scheduler | new hourly entry — dashboard, Leke |
| `docs/notification_inventory.md` | stale on this point (line 281 still says no overdue notification exists at all) |

No migration. No mobile change. Backend-only → deploys with the release PR;
nothing to OTA.
