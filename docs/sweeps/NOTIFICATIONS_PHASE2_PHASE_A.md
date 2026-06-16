# Notifications Phase 2 — Phase A (recon)

**Scope:** time-based "Notifications to everyone" set Bryson added — Daily Check-In
(morning), Chore Overdue (1 / many), Reward Due. All three need scheduled jobs.
**Status:** recon only. No code, no PR. Findings + recommended plan below; hold for
Leke to lock scope before any build.

Generated 2026-06-16 against `develop` (= `main` post-release `f82817e`, #369).

---

## TL;DR

- **Due-time exists** (`ChoreInstance.due_time`, `Chore.complete_by_time`) → "due by /
  overdue at [time]" can render. **But** the default is `23:59`, so most chores read
  "11:59 PM" unless a parent set a complete-by time. Cosmetic flag, not a blocker.
- **🚩 LANDMINE — no timezone is stored anywhere.** `TIME_ZONE="UTC"`, `USE_TZ=True`,
  and there is **no tz field** on Household/Profile/User/DeviceToken, nor any
  client-supplied tz. "Morning", "due today", and "overdue at [time]" cannot be
  computed correctly for non-UTC users without **adding `Household.timezone`** (the one
  model change Phase 2 forces) — or accepting UTC-for-everyone and documenting it.
- **Scheduler is Heroku Scheduler** (add-on installed), one daily job today. We can add
  3 more the same way — **but Heroku Scheduler only offers every-10-min / hourly /
  daily-at-time** (no arbitrary cron). "Fire at each chore's exact due-time" is not
  expressible → use an hourly sweep with per-instance dedupe.
- **Idempotency is already solved** by `Notification.dedupe_key` + the partial unique
  `(profile, dedupe_key)` constraint. Cron re-runs collapse to one row/push. No new
  sent-marker table needed.
- **Reward-due detection** needs no new field: `status=APPROVED AND scheduled_date NOT
  NULL AND delivered_at IS NULL AND (scheduled_date, scheduled_time) <= now`, deduped by
  `redemption:{id}:due`.

---

## Repo questions

### 1. Due-TIME model — ✅ exists (field present)

| Field | Where | Type / default |
|---|---|---|
| `Chore.complete_by_time` | `apps/chores/models.py:73` | `TimeField(default="23:59")` |
| `ChoreInstance.due_time` | `apps/chores/models.py:234` | `TimeField(default="23:59")` |
| `ChoreInstance.due_date` | `apps/chores/models.py:233` | `DateField()` (required) |

At generation, `due_time` is copied from `chore.complete_by_time`
(`generate_chore_instances.py` handle() + `services.generate_instances_for_chore`).
So `"[chore due by time] (#:## AM/PM)"` **can render** from `instance.due_time` — the
`_format_due_time()` helper added in Phase 1 (`apps/chores/services.py`) already
produces `#:## AM/PM`.

**Flag (cosmetic):** the default is `23:59`. Unless a parent explicitly sets a
complete-by time, overdue/assignment copy reads **"due by 11:59 PM"** for most chores.
Functional, but Bryson should know the time is an end-of-day sentinel by default, not a
meaningful per-chore time. **No model change required.**

### 2. Timezone — 🚩 nothing stored; UTC-only today

- `config/settings/base.py:128` → `TIME_ZONE = "UTC"`; `:130` → `USE_TZ = True`.
- **No timezone field** on `Household`, `Profile`, `User`, or `DeviceToken` (grepped all
  `apps/*/models.py`). No tz is captured at onboarding or sent by the client.
- The existing `generate_chore_instances` job runs **00:00 UTC** and uses
  `date.today()` (server-local = UTC) → **"today" already means the UTC day** across the
  app.

**What breaks if we assume UTC** (example: a US-Pacific household, UTC−7/8):
- "Morning" check-in fired at 08:00 UTC arrives ~00:00–01:00 **local** (middle of the night).
- "Due today" rolls over at 17:00 local (UTC midnight), not local midnight.
- "Overdue at 11:59 PM" is 23:59 **UTC** = ~16:59 local.

**This is the headline blocker.** Two options:
- **(A, recommended)** Add `Household.timezone` (IANA string, e.g. `"America/New_York"`),
  captured at onboarding, default `UTC` (or a sensible US default). All Phase 2 time math
  uses `zoneinfo.ZoneInfo(household.timezone)`. Cost: 1 field + migration + onboarding
  capture + (optional) settings toggle.
- **(B)** Ship Phase 2 UTC-only and document the limitation. Cheapest, but the copy
  ("morning", "today", "overdue at [time]") will be wrong for anyone outside UTC.

### 3. Existing scheduler — Heroku Scheduler add-on

- Add-on installed on prod: `scheduler-dimensional-87815` (standard) on
  `househeld-prod-api`. **Jobs live in the Heroku dashboard**, not in the repo (this CLI
  version can't list them; confirm entries in dashboard).
- Per `DEPLOY.md §8`: one job — `python manage.py generate_chore_instances`, **daily at
  00:00 UTC**, Standard-1X. Fallback if cron misses: the self-heal endpoint
  `POST /chores/generate-instances/`.
- **Management-command pattern:** `apps/<app>/management/commands/<name>.py`, subclass
  `BaseCommand`, idempotent, invoked as `python manage.py <name>`. Existing examples:
  `generate_chore_instances`, `purge_old_data`, `expire_anonymous_sessions`,
  `reconcile_stripe_subscriptions`, `sync_subscription_plans`.
- **Yes — we can add 3 more jobs the same way.**
- **⚠️ Constraint:** Heroku Scheduler supports only **every 10 minutes / hourly /
  daily-at-a-time**. No arbitrary cron expressions. "Fire at each chore's exact due-time"
  must become an hourly (or 10-min) **sweep**.

### 4. Reward scheduled model — fields exist; no "scheduled" status

`apps/rewards/models.py` (`Redemption`):

| Field | Line | Type |
|---|---|---|
| `status` | 79 | `PENDING / APPROVED / DENIED / FULFILLED` (no "scheduled") |
| `scheduled_date` | 81 | `DateField(null=True)` |
| `scheduled_time` | 82 | `TimeField(null=True)` |
| `delivered_at` | 102 | `DateTimeField(null=True)` — set by `/fulfill/` (status → FULFILLED) |

A "Scheduled" reward = **status `APPROVED`** + `scheduled_date`/`scheduled_time` set +
`delivered_at` NULL. Marking delivered sets `delivered_at` and flips status to
`FULFILLED`.

**"Scheduled time reached", detected exactly once:**
```
APPROVED  AND  scheduled_date IS NOT NULL  AND  delivered_at IS NULL
AND  combine(scheduled_date, scheduled_time or 00:00) <= now(local)
AND  no notification with dedupe_key = "redemption:{id}:due" yet
```
Exactly-once = the `dedupe_key` collapse (see Q6). **No model change required.** (Note:
the "Reward Due" push is a *reminder that the scheduled time arrived* — it does not
fulfill or move points; fulfillment stays the manual Mark-Delivered action.)

### 5. Recipient set — all active profiles, parents + kids

- `Profile.Role` = `ADMIN` ("Admin (Parent)") / `MEMBER` ("Member (Child)")
  (`apps/users/models.py:149`). `Profile.is_active` (`:212`). `notifications_enabled`
  (`:203`).
- "Everyone in the household" = `household.profiles.filter(is_active=True)` —
  **includes both parents and kids**.
- Fan-out: no "everyone" helper exists yet. `notify_admins()`
  (`apps/notifications/services.py:58`) filters `role=ADMIN`; the new jobs want the same
  loop **without** the role filter. **Recommend adding `notify_household(household, …)`**
  mirroring `notify_admins`. `notify()` already (a) drops recipients with
  `notifications_enabled=False` and (b) only pushes to profiles with device tokens — so
  no extra gating needed.

### 6. Idempotency (the landmine) — ✅ already solved by `dedupe_key`

- `Notification.dedupe_key` (`CharField(max_length=64)`) + partial unique constraint
  `uniq_profile_dedupe_key_nonempty` on `(profile, dedupe_key)` where `dedupe_key != ""`
  (`apps/notifications/models.py:70`).
- `notify(..., dedupe_key=...)` does `get_or_create` on `(profile, dedupe_key)` and
  **only sends the push on first insert** (`services.py:33-55`). Retried webhooks /
  re-fired crons collapse to one row + one push.
- Already used everywhere: `chore_instance:{id}:approved`, `redemption:{id}:pending`,
  `allowance_payment:{id}:paid`, etc.

**Phase 2 keys (one per recipient × event × period):**
| Job | dedupe_key | Semantics |
|---|---|---|
| Daily Check-In | `daily_checkin:{profile_id}:{local_date}` | once/user/day |
| Chore Overdue | `chore_overdue:{instance_id}` | once/instance ever (one-shot) |
| Reward Due | `redemption:{id}:due` | once/redemption |

**No new sent-marker table needed.** ⚠️ Watch the **64-char limit**: a UUID is 36 chars,
so `daily_checkin:{uuid}:2026-06-16` ≈ 61 chars (fits, tight). If keys risk overflow,
hash the suffix.

### 7. Due-today count + overdue grouping — both derivable from `ChoreInstance`

There is **no `OVERDUE` status** — overdue is derived from `due_date`/`due_time` vs now.
"Still owed" statuses = `UPCOMING` + `INCOMPLETE` (exclude `APPROVED`,
`AWAITING_APPROVAL`, `REJECTED`, `PENDING_REQUEST`).

**Due-today count (0 / 1 / many split), per user:**
```python
ChoreInstance.objects.filter(
    assigned_to=profile,
    due_date=local_today,
    status__in=[UPCOMING, INCOMPLETE],
).count()
```

**Overdue set (1 / many split), per user:** instances past their due moment, still owed:
```python
qs = ChoreInstance.objects.filter(
    assigned_to=profile,
    status__in=[UPCOMING, INCOMPLETE],
).filter(
    Q(due_date__lt=local_today)
    | Q(due_date=local_today, due_time__lt=local_now_time)
)
```
Group by `assigned_to` for the 1/many copy; `count = qs.count()`.

**Decision for Bryson:** does `AWAITING_APPROVAL` count as "due today"/"overdue"? Default
**no** (the kid already did it; nagging would be wrong).

---

## Recommended job / cadence / tz plan

### 3 new management commands (+ 1 helper)
| Command | Cadence (Heroku Scheduler) | Logic | Dedupe |
|---|---|---|---|
| `send_daily_checkin` | daily (or hourly-gated if multi-tz) | per household → per active profile, count due-today, send 0/1/many copy | `daily_checkin:{profile}:{local_date}` |
| `sweep_overdue_chores` | hourly | per profile, find instances that crossed their due moment & still owed, send 1/many copy | `chore_overdue:{instance}` |
| `send_due_rewards` | hourly | APPROVED scheduled redemptions past scheduled time, not delivered | `redemption:{id}:due` |

Plus `notify_household(household, *, type, title, body, dedupe_key)` in
`apps/notifications/services.py` (mirrors `notify_admins`, no role filter).

### Cadence rationale
- **Daily Check-In:** a daily Scheduler job. Single-tz → fire at the UTC time that equals
  the chosen local morning. Multi-tz (after `Household.timezone`) → run **hourly** and
  inside the command only send to households whose local clock just hit the send hour.
- **Overdue + Reward Due:** need sub-daily granularity. Heroku Scheduler max resolution
  for "soon" is hourly (or every-10-min). **Recommend hourly** — the dedupe keys make
  re-runs safe; push lands within ≤1h of the due/scheduled moment. ⚠️ **Latency flag:**
  "at the exact due-time" is *not* achievable with Heroku Scheduler; on-the-minute
  delivery would require Celery beat / a different scheduler (out of scope for Phase 2 as
  framed).

### Timezone plan
Add **`Household.timezone`** (IANA string; default `UTC` or a US default), captured at
onboarding. All Phase 2 time math uses `zoneinfo.ZoneInfo(household.timezone)` for
local-today, local-now, and the morning send-hour gate. This is the single model change
Phase 2 requires. If deferred, Phase 2 ships UTC-only with the wrong-for-non-UTC caveat
documented.

---

## 🚩 Anything that forces a model change

1. **`Household.timezone` (NEW field) — REQUIRED** for correct "morning" / "due today" /
   "overdue at [time]" unless UTC-for-everyone is accepted. Migration + onboarding
   capture + optional settings UI. **This is the headline blocker.**
2. *(Nothing else.)* Due-time exists (Q1), reward scheduled fields exist (Q4), overdue is
   derived (no status needed, Q7), and idempotency uses the existing `dedupe_key` (Q6).

---

## Design defaults (confirm with Bryson in passing — not blocking)

- **Morning send time:** default **8:00 AM household-local**.
- **Overdue cadence:** **hourly sweep** (push within ≤1h of due-time), per-instance
  dedupe. (Exact due-time would need a heavier scheduler.)
- **Overdue re-nag:** **one push per instance, ever** (`chore_overdue:{instance}`), not a
  daily re-nag. Confirm if Bryson wants daily re-nag instead (→ add `:{local_date}` to the
  key).
- **"Due today" status semantics:** count `UPCOMING` + `INCOMPLETE` only; exclude
  `AWAITING_APPROVAL`.
- **Default due-time cosmetics:** chores with no explicit complete-by time render "due by
  11:59 PM". Confirm acceptable, or suppress the time clause when `due_time == 23:59`.

---

## Open questions for Leke before build

1. **Timezone:** add `Household.timezone` (option A) or ship UTC-only (option B)?
2. **Scheduler resolution:** hourly sweeps OK (≤1h latency), or is on-the-minute required
   (→ scope a real task queue)?
3. Confirm the 5 design defaults above.
