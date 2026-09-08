# Blocking Expo push calls inside `@transaction.atomic` — DIAGNOSIS → BUILT

**Status:** diagnosed, then **BUILT IN FULL** across two PRs. §1 and §3 are the
diagnosis as written. §2's BUILT box = `on_commit` + the three timeouts. §4 =
`bulk_approve` batching + the client re-sync, with the before/after a kid
receives per notification type. Nothing from this recon is left open.
**Origin:** `APPROVALS_REFRESH_RECON` §2, the leading explanation for the
approve that committed server-side while the client saw a failure.
**Risk tier if built:** 2 (money/entitlement paths touched: chore credit,
reward refund, allowance payout).

---

## 1. Confirmed — and it is wider than `approve()`

**Confirmed.** The `notify()` calls are inside the decorated function body, and
`@transaction.atomic` as a decorator wraps the *whole* method — so the pushes
sit inside the outermost transaction even though they are outside the inner
`with transaction.atomic():` savepoint. The savepoint only scopes the credit
block; it does not end the transaction.

`notify()` sends **synchronously**: `services.py:80` calls `send_expo_push`,
which reaches `PushClient().publish_multiple(messages)` at `push.py:169` — a
blocking `requests` POST to Expo. One HTTP round-trip **per notification**, not
per batch. `notify_admins()` loops admins and calls `notify()` per admin
(`services.py:107-118`), so a two-parent household doubles the calls.

Every `@transaction.atomic` request path in the codebase with a push inside
(enumerated mechanically, not by eye):

| Path | Pushes inside the transaction | Money? |
|---|---|---|
| `chores/views.py:1070 approve` | up to **3** (approved, badge, level-up) | ✅ credits points |
| `chores/views.py:898 bulk_approve` | **per kid**: 1 summary + 1 per tier crossed + 1 level-up — unbounded | ✅ credits points |
| `chores/views.py:690 bulk_complete` | 2 sites (`notify_admins` fan-out + `notify`) | ✅ direct-credit path |
| `chores/views.py:787 bulk_submit` | 2 × `notify_admins` fan-out | ✅ kid direct-credit |
| `chores/views.py:625 complete` | 1 × `notify_admins` fan-out | ✅ auto-approve credits |
| `chores/views.py:416 kid_request` | 1 × `notify_admins` fan-out | — |
| `rewards/views.py:394 approve` | 1 | ✅ |
| `rewards/views.py:433 deny` | 1 | ✅ **refunds points** |
| `rewards/views.py:306 create` | 1 × `notify_admins` fan-out | ✅ debits at purchase |
| `allowance/views.py:357 create` | 1 | ✅ **payout** |
| `allowance/views.py:180 decline` | 1 | ✅ |

So Leke's instinct was right: `complete`/`bulk_approve` share the shape — and so
do the reward and allowance money paths, which weren't in the original guess.

★ **`bulk_approve` is the worst of them**, and worse than `approve()`. It takes
`select_for_update(of=("self",))` locks over the **entire batch**
(`views.py:925-928`) and then makes its push calls in a per-kid loop *while
still holding them*. Three kids with badges crossing is ~15 sequential Expo
round-trips with the batch's rows locked. Any concurrent write to those rows
blocks for the duration.

### The two multipliers that make this reachable

1. **★ `PushClient` has NO timeout.** The SDK reads it from kwargs —
   `self.timeout = kwargs['timeout'] if 'timeout' in kwargs else None`
   (`exponent_server_sdk/__init__.py:306`) — and is constructed bare as
   `PushClient()` (`push.py:169`, `push.py:258`). `None` propagates to
   `session.post(..., timeout=None)` (line 470): **an unresponsive Expo blocks
   forever**, holding the transaction and its row locks.
2. **Our client timeout is longer than Heroku's router.** axios is 60 s
   (`api.ts:305`); the router hard-kills at 30 s (H12). The router always wins,
   and H12 does not stop the dyno — the worker finishes and **commits**. The
   client gets a 503 HTML page, so `extractApiErrorMessage` finds no `detail`
   and falls back to "Something went wrong. Please try again. (HTTP 503)".

That is exactly the committed-but-reported-failed shape Leke hit. Unprovable
retrospectively — telemetry is off in prod, so there is no capture for that
request — but it is the only candidate that needs no coincidence.

## 2. Fix options, and the recommendation

> ## ✅ BUILT (2026-09-08) — option C, both halves
>
> Leke authorised both and accepted the ordering consequence. Shipped:
>
> - `transaction.on_commit` at the `notify()` choke point — all 11 paths inherit it.
> - `PUSH_TIMEOUT = (3.05, 10)` at **three** construction sites. ★ The recon said
>   two; `poll_push_receipts.py` is a third bare `PushClient()` — an hourly
>   Scheduler job with no router in front, and itself the APNs-key tripwire.
> - ★ **The retry contract is preserved exactly.** Four sweeps branch on
>   `notify()` returning `None` when the push failed. Django runs `on_commit`
>   callbacks **inline under autocommit**, which is how the commands run, so the
>   send has already happened by the time `notify()` returns and the signal is
>   unchanged. Inside a transaction the outcome is unknowable there by
>   construction, so the row is returned; no request-path caller inspects it.
>   ★ Corollary now in the code: never wrap one of those commands in
>   `transaction.atomic` — it would silently strand marker rows.
> - **Test churn was 2 failures, not the sweep expected.** `test_admin_send`
>   needed `django_capture_on_commit_callbacks`; the missed-yesterday retry test
>   needed `django_db(transaction=True)` — ★ load-bearing, because pytest-django
>   wraps every test in a transaction that never commits, so the autocommit path
>   production actually takes was invisible. Both new tests were **ablated**
>   (they fail against the old ordering) and the deferred test carries a positive
>   control so "no push" can't pass for the wrong reason.
> - New guarantee locked in: **no push goes out for work that rolled back.**
>   Previously a rolled-back approve could still have told the kid "Chore
>   Approved" before the `IntegrityError`.
>
> ### ★ Does `bulk_approve` still need the `send_expo_push_bulk` follow-up? **YES — it stayed open, and is now ✅ BUILT (2026-09-08).**
>
> Answered below as it stood after the first PR; the analysis held and the work
> shipped. **See §4 for what a kid receives before vs after, per notification
> type, and the accepted trade.**
>
> The timeout does **not** bound it acceptably. It bounds each *call*, not the
> aggregate, and the calls are sequential and in-request:
>
> | Expo behaviour | `bulk_approve`, 3 kids × (1 summary + 3 badges + 1 level-up) = 15 calls |
> |---|---|
> | Healthy (~200–500 ms) | 3–8 s — fine |
> | Degraded (each hits the 10 s read timeout) | **~150 s** → H12 at 30 s |
>
> `on_commit` removes the serious harm — no transaction, no `select_for_update`
> locks held across Expo — but the callbacks still run inside the request, so a
> degraded Expo still loses the response on a committed batch. That is the same
> symptom class #700 just fixed on the single path, and ★ `handleApproveAll`
> refetches only when it gets a response with `result.failed > 0`, so a 503 there
> leaves the same stale rows with no re-sync.
>
> The follow-up is well-trodden, not speculative: `defer_push=True` already
> exists for this and has two callers (`chores/services.py:129`,
> `chores/views.py:402`), and `send_expo_push_bulk` collapses N sends into ONE
> `publish_multiple` — bounded by a single ~13 s worst case, inside the router
> limit. `bulk_approve`'s notifies carry no `dedupe_key`, so the retry-gating
> caveat in that helper's docstring doesn't apply. Not folded in here: it changes
> which pushes a kid receives (one batched fan-out vs per-kid sends) on a
> money-crediting path, and deserves its own diff.

### ★ Recommended: **both — `on_commit` first, timeout in the same PR**

They fix different failure modes and neither subsumes the other. `on_commit`
stops a push from holding a transaction; the timeout stops a hung push from
holding the *request* (and, on the scheduled jobs, from holding the job — where
there is no `on_commit` to help, see §3).

| Option | Fixes | Leaves open |
|---|---|---|
| **A. `transaction.on_commit`** | Transaction + row locks released before any HTTP. Commit no longer waits on Expo. | Request can still exceed 30 s → H12 *after* commit. Response lost, but nothing is holding the DB. |
| **B. Explicit `PushClient(timeout=…)`** | Unbounded hang. Bounds worst-case request time to `n × timeout`. | Pushes still hold the transaction for up to that long. |
| **C. Both** | Both of the above. | Genuinely slow batches (see the `bulk_approve` caveat below). |

Concretely: `transaction.on_commit(lambda: send_expo_push(notification))` inside
`notify()` — one choke point, all 11 paths inherit it — and
`PushClient(timeout=(3.05, 10))` (connect, read) at every construction site
(three, not two — see the BUILT box).
The 3.05 s connect figure is the `requests` convention (just over the TCP retry
window).

### ★ What `on_commit` costs — and the one thing that does depend on ordering

**`notify()`'s retry guard genuinely depends on the send result inside the
transaction** (`services.py:78-93`): if the push fails **and** a `dedupe_key`
was supplied, it **deletes the row it just created**, so the next scheduled run
recreates it and retries rather than the dedupe row permanently suppressing
delivery. That is the one real coupling, and it is load-bearing for the sweeps.

Under `on_commit` it does not break, but it changes shape: the row is committed
and visible **before** the send is attempted, so the rollback becomes a
compensating `DELETE` in a separate transaction. Consequences to accept
deliberately:

- A client polling in that window sees a notification that then disappears.
  Today the row never exists. Small, but real, and it is a **user-visible**
  difference on the in-app notifications list.
- `on_commit` callbacks **do not run at all** if the transaction rolls back —
  which is correct (no push for an approval that didn't happen) and is
  arguably a *fix*: today a rolled-back approve can still have pushed
  "Chore Approved" to the kid before the `IntegrityError`.
- `on_commit` callbacks run **outside** any exception handling the view has;
  they must not raise. `notify()` already swallows everything into Sentry
  (`services.py:79-82`), so this is satisfied — but it needs a test.
- In tests, `on_commit` does not fire under `TestCase` (wrapped in a
  transaction) unless `captureOnCommitCallbacks` is used. **Expect existing
  notification tests to need that wrapper** — that is the bulk of the PR's
  effort, not the change itself.

Nothing else depends on the push preceding commit. `send_expo_push`'s own DB
writes — `PushTicketRecord.bulk_create` (`push.py:104`) and the
`DeviceToken.is_active=False` ejections (`push.py:151, 184`) — are
send-side bookkeeping with no reader inside the transaction; they simply land in
their own autocommit transaction afterwards.

**Residual after both:** `bulk_approve` can still exceed 30 s legitimately on a
very large catch-up batch, because the push count scales with kids × badges.
`on_commit` means it no longer does so *holding locks*, and the timeout bounds
each call — but if it matters, the follow-up is batching those per-kid sends
through the existing `send_expo_push_bulk` (already used by
`request_assignments`, `chores/views.py:406`). Out of scope here; noted so it
isn't rediscovered.

## 3. Scheduled jobs — different exposure, one shared risk

**The H12 exposure is request-paths only.** Confirmed: none of the five
push-sending commands opens a transaction at all —
`settle_xp_periods`, `sweep_overdue_chores`, `sweep_missed_yesterday`,
`send_daily_checkin`, `send_due_rewards` all run in autocommit and call
`notify()` per row, with no `transaction.atomic` anywhere in them. There is no
router in front of a Scheduler dyno, so nothing kills them at 30 s and nothing
can commit-then-report-failure. **`on_commit` would be a no-op for them** (with
no transaction, the callback fires immediately) — which is fine, but it means
the jobs are not the reason to do it.

★ **They do share the missing timeout, and for them it is worse.** With
`timeout=None` and no router, one unresponsive Expo connection hangs the job
**indefinitely**: `settle_xp_periods` is hourly and self-healing by design, so a
stuck run means the next tick overlaps a process that never exits, and nobody
levels until it is noticed. Same for the overdue/missed sweeps, which are the
only signal for those notifications. So option **B is the part that protects the
jobs**, and it is the stronger argument for doing both rather than `on_commit`
alone.

`settle_xp_periods` also notifies *outside* the settle call
(`settle_xp_periods.py:86, 98` → `_notify_level_up`), so its XP writes are
already committed before any push — the correct ordering, arrived at by
accident.

## 4. `bulk_approve` batching — what a kid receives, before vs after

★ **BUILT.** Reported before building, per instruction, because this is the one
change that could alter *which* pushes a child gets on a money-crediting path.

Worked example: a parent taps "Approve all" on a batch spanning 2 kids, where
Sam crosses 2 badge tiers and levels up. On Sam's device:

| Notification type | Rows | Banners BEFORE | Banners AFTER | Content |
|---|---|---|---|---|
| `CHORE_APPROVED` | 1 per kid | 1 | 1 | identical — `3 "Bed, Dishes" have been approved. You earned 30 pts.` |
| `BADGE_EARNED` | 1 per tier crossed | 2 | 2 | identical, one per chore |
| `LEVEL_UP` | 1 per kid (highest level only) | 1 | 1 | identical |
| **Total** | 4 | **4 banners / 4 Expo calls** | **4 banners / 1 Expo call** | |

★ **Nothing is lost and nothing is merged.** `send_expo_push_bulk` emits one
`PushMessage` per (notification × active token), so the device receives the same
number of distinct banners with the same titles, bodies and `data` payloads, in
the same order (`publish_multiple` preserves request order). Verified equivalent
line by line, not assumed:

| Property | Single path | Bulk path |
|---|---|---|
| Token filter | `is_active=True`, `platform__in=_PUSH_PLATFORMS` | identical |
| Adult-only gating | `_is_adult_only` | applied — and moot here: none of the three types is in `_ADULT_ONLY_CANDIDATE_TYPES` |
| Malformed token | deactivate, skip | identical |
| `DeviceNotRegistered` | deactivate by token STRING | identical |
| Multi-device | one message per token | identical |
| Ticket persistence | `_persist_tickets` | `_persist_tickets` — so `poll_push_receipts` keeps its trail |

### ★ The one real difference — accepted

**Failure granularity gets coarser.** Before, each send failed independently: if
call 2 of 4 died, the other 3 still went. Now one `publish_multiple` either
reaches Expo or does not, so a transport failure loses all 4 for that kid rather
than some.

Accepted (Leke, 2026-09-08) because **these notifications carry no `dedupe_key`,
so there is no retry channel either way** — keyless rows are kept regardless of
delivery, which means a mid-batch failure already lost those pushes silently.
The contract is the same best-effort/no-retry; only the blast radius of a single
transport failure changes. The in-app `Notification` rows — the source of truth
for the notifications list — are unaffected in every case.

### ★ The landmine this had to avoid

`defer_push=True` returns from `notify()` **before** `notify()`'s own
`on_commit` block, so delivery for deferred rows is entirely the caller's
responsibility. Calling `send_expo_push_bulk` inline would have put a blocking
HTTPS call straight back inside `@transaction.atomic` — **with this batch's
`select_for_update` locks held** — undoing §2 on the single worst path in the
codebase. `bulk_approve` therefore wraps its own send:
`transaction.on_commit(lambda: send_expo_push_bulk(pending_pushes))`.
`request_assignments` needs no wrapper because it is not atomic.

Also required: the `if notification is not None` filter, since `notify()`
returns `None` for a recipient with notifications off and those rows do not
exist.

### The client half (item 7)

`handleApproveAll` read `result.failed` to decide whether to refetch — which
needs a *response*, so it never refetched in the case that most needs it: the
server committed the batch and the reply was lost (H12 → 503 with the approvals
already durable). Those rows sat in the list still marked awaiting, and the next
tap hit the server's stale-entry guard — the same shape #700 fixed one handler
over. It now re-syncs on a thrown error too. Harmless when the batch genuinely
failed: the refetch restores the same awaiting rows.

★ Ablation caught a **vacuous assertion** while testing this: the "no per-row
send" check patched `apps.notifications.push.send_expo_push`, but `notify()`
does `from .push import send_expo_push`, so the live reference is the one bound
in *services* — and the autouse `_no_push` fixture already stubs it. The test
passed with `defer_push` removed. Patching
`apps.notifications.services.send_expo_push` makes it bite. Both halves are now
ablated.

## 5. Also logged, not chased

- ~~**`reject()` carries the same un-swept internal string**~~ — ✅ **FOLDED IN**
  (Leke, same PR). `reject()` refuses on the *same* condition as `approve()` from
  the *same* popup, so it now carries the same staleness sentence with the noun
  following the action ("no longer awaiting **review**" — "awaiting approval"
  reads wrong under a Reject button). Its finality guidance is kept: it is the
  only copy that tells a parent what to do instead.
- **`AdminPinPrompt` behind the native modal window** — UNVERIFIED, from the
  approvals recon. Root-mounted (`app/_layout.tsx:157`) on the shared
  `ui/Modal`; `approve` is admin-gated, so an admin token expiring while the
  chore popup is open may leave the prompt undrawable and the approve promise
  pending. Logged, not investigated, per instruction.
