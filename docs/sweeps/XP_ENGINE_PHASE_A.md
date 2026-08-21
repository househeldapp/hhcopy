# PHASE A — XP engine build plan (READ-ONLY, HOLD)

**Date:** 2026-08-20 · **Tier 2** · **No code written.**
**Predecessors:** `XP_EFFORT_DECOUPLE_RECON.md` (current state), `XP_NORMALISED_LEVELLING_DESIGN.md` (mechanism).
**Blocking on:** the rollover model (§R) — Leke's call before implementation.

Everything in the settled list is taken as given and not re-argued. Where the
settled spec **overrides** the design doc, that is called out rather than
silently reconciled.

---

## 0 — Where the settled spec overrides the design doc

| Topic | Design doc recommended | Settled spec | Effect |
|---|---|---|---|
| Parent denominator (§6) | **(ii)** mirror the kids' aggregate ratio | **(iii)** parent's own assigned chores, same formula | Simpler — one formula, no parent-specific branch |
| Zero denominator | design flagged (iii)'s weakness: parents assign themselves nothing → un-levelable | **"levels anyway"** | Resolves it; see §W for the consequence |
| Complete-everything bonus (§7) | re-scope to perfect-period streak | **scrapped** | No new streak state, no extra column. `ChoreProgress` untouched |
| §1.4 exploit (assign less, earn more) | flag as product decision, floor optional | **floor declined** | Accepted; §W records what it now costs |

The "levels anyway" ruling is load-bearing beyond parents: it also fixes what
would otherwise be a division-by-zero on any profile with no instances due in
the window, for any reason (new child mid-week, all chores paused, household
on holiday).

---

## 1 — Break the `xp = points` coupling · **3 sites, all verified**

| Site | Context | Current |
|---|---|---|
| `chores/views.py:157` | `_credit_completion` — no-approval direct credit, shared by `complete()` + `bulk_complete()` | `xp = points` |
| `chores/views.py:883` | `bulk_approve` inline credit | `xp = points` |
| `chores/views.py:1039` | `approve` inline credit | `xp = points` |

All three then do `total_xp=F("total_xp") + xp` and call
`award_for_chore_completion(profile, chore, xp, ...)`.

**`instance.xp_awarded` is NOT touched** — confirmed it is assigned `points`
(not `xp`) at `:160`, `:887`, `:1043`, and it is the user-facing "pts" number in
the approve notification (`:1077`) and the catch-up toast (`:707`, `:927`).
#654 relabelled the UI to match. The column keeps its misleading name.

**What replaces the coupling:** per-completion XP goes to **zero**.
`award_for_chore_completion` still runs — it owns `ChoreProgress`,
streaks and badge tiers, all keyed to `completion_count`, none of which
should change — but with `xp_amount=0` it must **not** write a
zero-amount `XPTransaction` row (that would pollute the ledger and the
leaderboard's row counts). That needs a guard inside the function, not at
the three call sites, so the three paths can't drift.

---

## 2 — The proportional award

```
weight(instance)   = EFFORT_WEIGHT[chore.effort_level]        # §5
denominator(p, wk) = Σ weight over instances where
                       assigned_to = p
                       AND due_date in [period_start, period_end]   # household-local
                       AND status NOT IN (REJECTED, PENDING_REQUEST)
numerator(p, wk)   = Σ weight over that same set where
                       status IN (APPROVED, AWAITING_APPROVAL)
award              = W  if denominator == 0                    # "levels anyway"
                     else round(W × numerator / denominator)
```

**Verified against the enum** (`chores/models.py:221-227`):
`UPCOMING`, `INCOMPLETE`, `AWAITING_APPROVAL`, `APPROVED`, `REJECTED`,
`PENDING_REQUEST`. `AWAITING_APPROVAL` counts into the numerator so parent
latency never costs a child. `REJECTED` excluded — otherwise rejection is free.
`PENDING_REQUEST` excluded from **both** sides — it isn't assigned work yet.
`UPCOMING`/`INCOMPLETE` sit in the denominator only.

`effort_level` is `IntegerChoices` LOW=1 / MEDIUM=2 / HIGH=3, on **`Chore`**,
not `ChoreInstance` — so the weight is read through
`instance.chore.effort_level` and a mid-period effort edit retroactively
reweights the period. Freezing weight per instance would need a new column;
recommend **not** doing that (an effort correction should apply), but it is a
real behaviour to state.

### ★ The timezone/boundary seam, now with a second half

The design flagged that `generate_chore_instances` uses server-local
`date.today()` (`:99`) while every notification sweep uses
`household_now(household)`. Confirmed. **The leaderboard has the same bug and
it matters more here:** `leaderboard_for_household` also uses `date.today()`
(`gamification/services.py:110`) for its `daily`/`weekly` windows.

So if the award boundary is household-local (as it must be, matching every
sweep) and the leaderboard window stays server-local, **a Sunday-night award in
a UTC-negative household lands in the wrong leaderboard week.** Fixing the
period boundary without fixing the leaderboard window creates a visible
disagreement between the XP a kid was awarded and the XP their weekly
leaderboard shows.

**Week start must be Monday** — `leaderboard_for_household` already uses
`today - timedelta(days=today.weekday())` (Python, Monday=0), and
`AllowanceConfig.day_of_week` is documented `0=Mon..6=Sun`. Using the JS
Sunday=0 convention here would put the XP week out of step with both. (Per
CLAUDE.md, the chore *evaluator*'s Sunday=0 is a separate landmine and must not
be conflated.)

---

## 3 — The hourly command

`send_daily_checkin` is the right precedent and its docstring records why:
*"a strict `== send_hour` gate dropped it entirely"* when a tick drifted.
Confirmed shape to copy:

- runs hourly, `scheduled_job(self, heartbeat_env="HEALTHCHECK_URL_...")`
- iterates `Household.objects.prefetch_related("profiles")`
- `now = household_now(household)`, `continue` if the local boundary hasn't passed
- fires on the **first** run at-or-after the boundary; dedupe makes later runs no-ops
- batches the dedupe lookup to one query per household (the PERF #4 pattern at `:56-62`) rather than one per profile per hour

Explicitly **not** an extension of `sweep_overdue_chores`: that is one-shot
per-instance-ever via `_overdue_key`, same-day-only, and skips the `23:59`
sentinel. Two unrelated idempotency models in one command is how this breaks.

---

## R — ★ THE ROLLOVER MODEL (blocking — this is the report-back)

The requirement: *"if they forgot a chore on Sunday and do it Monday, they
should still receive the level up once it's completed."* A closed period must
stay correctable. This is genuinely harder than idempotency, because the two
requirements pull opposite ways: idempotency says *write once*, rollover says
*write again, differently*.

### R.1 The property that makes this tractable

A late completion moves `numerator` **up** and leaves `denominator` alone — so
the corrected award is always **≥** the original. Rollover is **monotonic**, and
therefore the negative-award case that killed the hybrid drip design (design
§3) does **not** return. Levels never decrease (`if new_level > old_level`,
`services.py:91`), so this stays consistent.

**But that property is only true if the denominator is frozen.** It is not
frozen today: `generate_chore_instances --date` can backfill a past date, and an
on-request chore can be created with a past `due_date`. If instances land in a
closed window *after* close, the denominator grows, the ratio drops, and the
correction goes **negative** — reintroducing exactly the failure the design
chose this architecture to avoid.

### R.2 ★ Recommendation: freeze the denominator on the award row

Store `denominator` (and `numerator`) **as-of close** on the period award. Then:

- rollover is provably additive — no negative case, no clamp needed
- a past week's award never silently changes because a parent backfilled a chore
- the row is self-explaining in the ledger and in support ("awarded 71 = 100 × 5/7")
- item 5's live progress value has something to be checked against

This is the single most important structural choice in the whole engine and it
costs two integer columns.

### R.3 Three ways to model the correction

| | Shape | Ledger | Multiple late completions | Verdict |
|---|---|---|---|---|
| **A** | UPDATE the award row's `amount`, adjust `total_xp` by the delta | one row/period | ✅ | ❌ **Reject.** Mutates an append-only ledger. `created_at` is `auto_now_add`, so the row would claim the close moment while carrying a later value; a past week's leaderboard sum changes retroactively. |
| **B1** | New row, `source="period_rollover"`, unique on `(profile, source, period_start)` | 2 rows max | ❌ **only one correction ever** | ❌ Reject. Two chores forgotten on different days is ordinary, and the second is silently dropped. |
| **B2** | New row per triggering instance, `source="period_rollover"`, unique on `reference_id` | 1 + N rows | ✅ | ✅ **Recommend.** |

**B2 in detail.** Two partial unique constraints, both copying shapes already
proven in this codebase:

```
# the close-out award: one per profile per period
UniqueConstraint(fields=["profile", "source", "period_start"],
                 condition=Q(source="period", period_start__isnull=False),
                 name="uniq_period_xp_award")          # Notification.dedupe_key shape

# the corrections: one per triggering instance, ever
UniqueConstraint(fields=["reference_id"],
                 condition=Q(source="period_rollover", reference_id__isnull=False),
                 name="uniq_period_rollover_per_instance")   # exact shape of the
                                                             # existing chore constraint
```

The correction amount is `W × new_ratio − (already awarded for this period)`,
where "already awarded" is the sum of the period row plus prior corrections.
That is read-then-write, but the write is guarded by the per-instance
constraint, so a double-fire cannot double-credit — the same
declarative-backstop reasoning `_credit_completion`'s docstring already states.

**Why the existing constraint doesn't cover any of this:** it is
`fields=["reference_id"], condition=Q(source="chore", ...)`. A period award with
`source="period"` is *outside* the condition — permitted, and completely
unprotected. With an hourly job, double-awards are a matter of time. Confirmed
`reference_id` is a `UUIDField`, so `(profile, period_start)` cannot be encoded
into it without a contrived `uuid5`; the new column is the honest fix.

### R.4 Two open questions inside the recommendation — yours

**(a) How far back can a period be corrected?** Unbounded means every
completion must check whether its `due_date` lands in a closed period, past
weeks never stabilise, and a level-up can fire for a period months gone with
copy that makes no sense. Bounding it to the **immediately preceding period**
covers Bryson's stated case (Sunday → Monday) exactly. Anything longer is a
number, and numbers are yours — but bounded-vs-unbounded is structural, so I
want it decided before the migration.

**(b) Where does the correction fire — hot path or hourly job?**

- *Synchronously in complete/approve*: level-up lands instantly, matching "once it's completed" most literally. Costs a recompute on a hot path, and needs the close-out row to already exist (it may not, if the boundary hasn't been swept yet — so it needs the same fallback logic anyway).
- *In the hourly job*: off the hot path, self-healing, one idempotency model, no ordering problem. Costs up to an hour of latency on the level-up.

**I lean hourly**, because item 5 already gives the kid live feedback — the bar
moves the instant they complete, and the XP/level settles behind it. That is
the same feedback-≠-award separation the design chose, applied to rollover. If
the hour reads badly on device, a synchronous fast-path can be added later
without changing the data model. But it is a felt-experience call for a
child-facing app, so I'd rather you make it than assume it.

---

## 5 — In-period progress (item 5)

**Correction to the brief:** the seam is still `getLevelInfo(totalXp, level?)`
but it is no longer in the store — #651 moved it to `mobile/src/utils/levels.ts:56`,
and `app/(app)/profile/index.tsx:182` is the only caller.

`LevelProgress` already takes `progress: number` (0..1) independent of the XP
figures — confirmed at `src/components/gamification/LevelProgress.tsx:4-10`.

**★ But there is a conflict the design didn't surface.** That component renders
`progress` *and* the label `{totalXp} / {…} XP to Level {level + 1}`, both
derived from XP-within-level. If `progress` is repointed at the in-period
completion ratio, the bar and the text beside it measure **different things** —
a kid at 50% of their week but 90% of their level sees a half-full bar labelled
"90 / 100 XP". Feeding the ratio in without touching the label ships a
contradiction.

So item 5 is two changes, not one: a new server-supplied
`period_progress` (numerator + denominator for the current period, on the
profile serializer), **and** a decision about what `LevelProgress` displays.
Cleanest is a distinct in-period indicator with its own copy ("3 of 7 chores
this week"), leaving the XP bar honest about XP. Flagging rather than choosing —
it's UI, so it's a device-gate judgement.

---

## 6 — `current_level` is a lagging cache (item 6) — confirmed, and worse than stated

`level_for_xp` runs **only** inside `award_for_chore_completion`
(`gamification/services.py:87-94`), which is only called for the **assignee**.
Both approver-bonus sites bump `total_xp` with no recompute:

- `chores/views.py:911-917` (`bulk_approve`)
- `chores/views.py:1051-1057` (`approve`)

So today a parent's `current_level` lags their `total_xp` **indefinitely** —
approver XP has never produced a level-up, for anyone, ever. That is not a
latency bug, it is a level-up that structurally cannot fire.

**The engine must own the recompute:** any path that moves `total_xp` recomputes
`current_level` and fires the level-up notification, or the period award is a
level-up that never happens. The `if new_level > old_level` guard means it is
safe to recompute anywhere — it can only ratchet up.

---

## 7 — Animation constraint (item 7) — checked before designing, per the brief

Verified against `mobile/ios/Podfile.lock`, not `package.json`:

| Library | In binary | In package.json | Usable now |
|---|---|---|---|
| `react-native-reanimated` 4.1.1 | ✅ `RNReanimated` | ✅ | **Yes** |
| `react-native-worklets` | ✅ (2 pods — Reanimated 4 needs it) | ✅ | **Yes** |
| `react-native-gesture-handler` | ✅ | ✅ | Yes |
| `expo-linear-gradient` | ✅ `ExpoLinearGradient` | ✅ | Yes |
| **`lottie-react-native`** | ❌ | ❌ **not even declared** | **No — binary build required** |
| **`react-native-svg`** | ❌ | ❌ **not even declared** | **No — binary build required** |

**Conclusion: the level-up popup must be built with Reanimated + RN primitives.**
No Lottie, no SVG, no vector confetti. Adding either is a native module —
it cannot ship OTA, and mobile is held until Apple approves, so it would block
this work behind a binary cut.

What that leaves is genuinely enough: `withSpring`/`withSequence`/`withDelay`
scale-in on the card, an opacity/translate stagger on the copy, and a burst of
plain `<View>` particles on transforms. Existing Reanimated precedent to copy:
`src/components/setup/WelcomeHero.tsx` and `app/(setup)/welcome.tsx`.

**There is no existing level-up UI on the client at all** — `grep -i "level.?up"`
across `src/` and `app/` returns nothing. The backend already sends a
`LEVEL_UP` push (`chores/views.py:952-956`, `:1097-1101`), but nothing renders a
popup. Item 7 is greenfield.

Also greenfield: **"coupon token"** — no `coupon` or `battle.?pass` symbol
exists anywhere in backend or mobile. So Bryson's copy would announce something
the app cannot yet grant. Recommend the popup say a token was unlocked only if
a redemption surface is landing alongside; otherwise this is copy promising a
feature, and that is worse than no copy. **Flagging, not deciding.**

Honour `prefers-reduced-motion` (CLAUDE.md a11y rule) — a static level-up card
when reduced-motion is on.

---

## 8 — Retiring `APPROVER_XP_BONUS`

`APPROVER_XP_BONUS = 5` (`chores/views.py:188`). Client mirror confirmed at
`app/(admin)/approvals/index.tsx:52` (the duplicated constant) with
`updateXp(...)` at `:326` and `:361`.

**Recommendation: remove it entirely, don't demote it to recognition.**

Reasoning: under a proportional model the parent's own award already comes from
their own assigned chores, so approver XP is a *second* levelling channel that
scales with household volume — precisely what normalisation exists to delete. As
long as it still writes XP, a 15-chore parent out-levels a 3-chore parent for
identical diligence, and §6's recompute fix would newly make those bonuses
*actually* fire level-ups — turning a dormant inconsistency into a live one. The
design (§6) reaches the same conclusion from the farming angle: per-period
awards can't be farmed by approval frequency, and the bulk-vs-single 10:1
asymmetry vanishes with the constant.

Recognition survives as a **toast**, with no XP behind it and no
`updateXp` call — the client optimistic mirror must be deleted, not re-worded.
Keeping a "+5 XP" string over a no-op is the version I'd argue hardest against.

---

## W — Consequences of the settled rulings, recorded not re-argued

**The no-floor decision now costs slightly more than when it was taken.**
Combined with "no chores assigned levels anyway", the cheapest exploit is no
longer "assign one easy chore" — it is **assign nothing at all**, which yields a
full level for zero work, every period, with no chore rows to notice. Bryson
declined the floor on the grounds that the battle pass is paid up front at a
fixed rate per redemption, so this costs neither us nor the vendor anything —
that reasoning holds and this is not a re-open. Recording it because the
zero-denominator branch makes it reachable without any parent intent, e.g. a
household that stops using the app still levels every week forever.

**Same-household siblings with different loads level identically** — intended
under normalisation; may want pre-empting in copy.

---

## L — The leaderboard question (report, don't decide)

#653 made `daily`/`weekly` report real windowed XP. With one transaction per
week, `daily` is **all zeros on six days of seven**, and `weekly` is one number
that appears at close and doesn't move.

On top of that, the boundary mismatch from §2: the leaderboard windows on
server-local `date.today()` while the award fires household-local, so the two
can disagree about which week a Sunday-night award belongs to.

Three options:

1. **Repoint `daily`/`weekly` at the in-period ratio** (the same value item 5 computes) instead of an XP sum. Consistent with "feedback is display", makes the leaderboard move daily again, and sidesteps the boundary mismatch because the ratio is computed household-local by construction. Most work.
2. **Drop `daily`, keep `weekly`/`monthly`/`yearly`/`all`.** Honest and cheap — a weekly award simply has no daily story. Removes a chip the client already ships (`PERIOD_TO_API` in `gamificationStore`), so it is a visible product change.
3. **Leave it.** Six days of zeros is truthful. Cheapest, and the worst to look at.

I'd take **1** for `weekly` and **2** for `daily` — but this needs its own PR
either way, and it is a product call. Whichever wins, the leaderboard's
`date.today()` → household-local fix should ride along, because that one is a
plain defect.

---

## 5b — Proposed effort weights (propose only — Bryson reviews all 91 presets)

**The thing that makes this low-risk: weights have no effect on levelling
rate.** Only ratios within a period matter, so no weight choice can make anyone
level faster — it only changes which chores are worth doing first. Bryson can
retune freely later without re-balancing progression.

Enum is LOW=1 / MEDIUM=2 / HIGH=3.

| Proposal | High : Low | Reasoning |
|---|---|---|
| **1 : 2 : 3** (use `effort_level` directly) | 3:1 | **Recommended.** Zero mapping code, self-documenting, and legible to a parent: "one High is worth three Lows." Worked example — 1 High + 3 Lows (total 6): doing only the High = 50%, doing all three Lows = 50%. That equivalence reads as fair. |
| 1 : 2 : 4 | 4:1 | Sharper anti-avoidance signal; skipping the hard chore costs most of the week. Risks feeling punitive for a kid who genuinely can't do it. |
| 2 : 3 : 4 | 2:1 | Flatter — keeps chore *count* dominant, effort a tiebreaker. The safe choice if 3:1 tests as too harsh on younger kids. |

**Also a number, and structurally implied:** `W`, the award at 100%. Propose
`W = XP_PER_LEVEL = 100` (`gamification/services.py:28`) so a perfect period is
exactly one level — the cleanest reading of "levels ~weekly". Any other value
decouples "period" from "level" and needs its own explanation.

---

## Build order, once §R is decided

1. Migration: `XPTransaction.period_start`, `numerator`, `denominator`, two `Source` values, two partial constraints. **Nothing else can land first.**
2. `EFFORT_WEIGHT` + the ratio computation, as a pure function with its own tests.
3. Guard `award_for_chore_completion` against zero-amount rows; break the 3 `xp = points` sites.
4. `current_level` recompute wherever `total_xp` moves (§6).
5. Hourly command + `scheduled_job` + Heroku Scheduler entry.
6. Rollover per §R.
7. Serializer `period_progress` (§5).
8. Retire `APPROVER_XP_BONUS` + client mirror (§8).
9. Mobile: in-period indicator, level-up popup (Reanimated only).

Money/COPPA paths untouched. Tier 2 for the new endpoint surface + the
migration on a levelling path; backend tests required, and the ratio function
plus both constraints need explicit coverage (double-fire, late completion,
zero denominator, `AWAITING_APPROVAL` inclusion, `REJECTED` exclusion).

**HOLD — nothing built. Blocking on §R.3 (B2 confirmation), §R.4(a) rollover
bound, §R.4(b) hot-path vs hourly.**
