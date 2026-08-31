# RECON — where GitHub Actions minutes actually go (READ-ONLY, HOLD)

**Date:** 2026-08-20 · **Window:** 2026-06-21 → 2026-08-20 (60 days) · **Repo:** `Benmore-Studio/house-held` (PRIVATE) · **No changes made.**

**Method:** all 1518 workflow runs in the window pulled from the Actions API, then
per-**job** `started_at`/`completed_at` for all 2369 jobs. Billed minutes computed with
GitHub's actual formula — **each job rounded up to the nearest minute**, skipped jobs = 0.

> ⚠ `GET /actions/runs/{id}/timing` returns `total_ms: 0` on this repo's plan (only
> `run_duration_ms` is populated), so the billable numbers below are derived from job
> timestamps, not read from the billing endpoint. Job-level round-up is the dominant
> effect in this repo — see §2 — so wall-clock totals would understate spend badly.

## TL;DR

| Question | Answer |
|---|---|
| Any macOS runner? | **No.** All 2369 jobs ran `ubuntu-latest`. Zero macOS, zero Windows. The 10× multiplier is not in play. |
| Total spend | **3170 min / 60d ≈ 1585 min/mo.** |
| Biggest workflow | **Mobile CI Checks — 1445 min (45.6%).** |
| Biggest *structural* waste | **Triple-testing identical content** (feature PR → release PR → push:main): 1107 min/60d = **554 min/mo, 35%**. |
| Release-PR duplication real? | **Yes — verified byte-identical tree**, 6/6 sampled. |
| Concurrency gap costing us? | **No. Zero cancelled runs in 60 days.** Not worth touching. |
| Cheapest safe win | Drop `push: develop` from secrets-scan: **111 min/mo, ~zero safety loss.** |
| Already banked | Dependabot disable (`a1a419f`) removes **120 min/mo**. |

---

## 1. The seven workflows

Five files in `.github/workflows/` plus two GitHub-generated Dependabot workflows (that's the 7).

| Workflow | Trigger | Path filter | Concurrency | `runs-on` | Jobs |
|---|---|---|---|---|---|
| **Mobile CI Checks** | `pull_request` → main/develop; `push` → main | ✅ `mobile/**` | ✅ cancel-in-progress | `ubuntu-latest` | `lint-and-typecheck`, `test` |
| **Backend CI Checks** | `pull_request` → main/develop; `push` → main | ✅ `backend/**` | ✅ cancel-in-progress | `ubuntu-latest` | `quality-checks`, `test` (+ postgres:16 service) |
| **Secrets Scan** | `pull_request` (all); `push` → main **and develop** | ❌ none (correct — secrets can be anywhere) | ❌ **none** | `ubuntu-latest` | `gitleaks` |
| **Deploy** | `push` → main; `workflow_dispatch` | ❌ **none** | ✅ (no cancel — correct for deploys) | `ubuntu-latest` | Heroku, Vercel |
| **Claude Code** | PR / comment / review / issue events | n/a | ❌ none | `ubuntu-latest` | `review` (`if: false`), `respond` (gated) |
| **Dependabot Updates** | dependabot | n/a | n/a | `ubuntu-latest` | dynamic |
| **Dependency Graph** | dependabot | n/a | n/a | `ubuntu-latest` | dynamic |

**★ No `macos-latest` anywhere.** That hypothesis is dead — checked the resolved `labels`
on every one of the 2369 jobs, not just the YAML.

---

## 2. Actual spend, ranked (the number that decides)

| Workflow | Runs | Billed jobs | **Minutes** | min/run | Share |
|---|---:|---:|---:|---:|---:|
| Mobile CI Checks | 315 | 630 | **1445** | 4.6 | **45.6%** |
| Secrets Scan | 599 | 564 | **564** | 0.9 | 17.8% |
| Deploy | 111 | 222 | **556** | 5.0 | 17.5% |
| Backend CI Checks | 121 | 242 | **364** | 3.0 | 11.5% |
| Dependabot / Dep-graph | 68 | 68 | **241** | 3.5 | 7.6% |
| **Claude Code** | 304 | **0** | **0** | 0.0 | **0.0%** |
| **TOTAL** | **1518** | **1726** | **3170** | | **≈1585/mo** |

**Claude Code is free.** All 304 runs / 608 jobs were `skipped` (the `review` job is
`if: false`, `respond` only fires on `@claude`). Skipped jobs bill nothing. It generates
20% of the run *count* and 0% of the cost — do not touch it to save money.

### Per-job detail, and the round-up tax

| Job | Runs | Billed | Avg actual | **Lost to round-up** |
|---|---:|---:|---:|---:|
| Mobile :: test | 315 | 787 | 125s | 131 min |
| Mobile :: lint-and-typecheck | 315 | 658 | 86s | 207 min |
| **Secrets :: gitleaks** | 564 | **564** | **10s** | **470 min** |
| Deploy :: Vercel | 111 | 441 | 209s | 55 min |
| Backend :: test | 121 | 242 | 77s | 86 min |
| Backend :: quality-checks | 121 | 122 | 33s | 56 min |
| Deploy :: Heroku | 111 | 115 | 41s | 40 min |

**★ The gitleaks finding is the shape of the problem.** It is a *real* gate — logs confirm
it scans and reports (`1 commits scanned … scanned ~830 bytes in 153ms … no leaks found`).
But 153 ms of scanning inside a 10-second job that bills **a full minute**, fired **4× per
feature**, is 564 minutes — 17.8% of the budget. **Its cost is entirely trigger count ×
1-minute floor, not compute.** Optimising the scan itself would save literally nothing;
only firing it fewer times helps.

---

## 3. ★ Release-PR duplication — confirmed, and it's a *triple*, not a double

**The content-identity claim is verified.** Release PRs (`develop`→`main`) are **squash**
merges (1 parent), and:

- `release-PR head SHA` == `feature-PR merge commit on develop` — **5/5** checkable pairs
- `merged tree on main` == `develop head tree` — **6/6** sampled (#600, #610, #614, #629, #639, #643), byte-identical

So the same tree is tested **three times**: feature PR → release PR → `push: main`.

> Method note: a first pass using `<merge>^2` reported "DIFFERS" — that was a tooling
> artifact. These are squash merges with no second parent, so `rev-parse` failed and the
> comparison was against an unresolved string. Corrected above using `headRefOid`.

The 1:1 discipline is total: **112 PRs → develop, 110 PRs → main** in the window.

### Cost of each firing

| Occasion | Mobile CI | Backend CI | Secrets | Total |
|---|---|---|---|---|
| PR: feature → develop | 127 runs / 555m | 49 / 147m | 156 / 121m | 823m |
| **PR: release → main** | **94 / 469m** | **36 / 109m** | **110 / 110m** | **688m** |
| **push: main** | **94 / 421m** | **36 / 108m** | 111 / 111m | 640m (+556m Deploy) |
| push: develop | — | — | **222 / 222m** | 222m |

**Release-PR CI = 688 min/60d = 344 min/mo (21.7%).**
**push:main CI (excl. Deploy) = 640 min/60d = 320 min/mo (20.2%).**

### ★ Which of the three can go — and the thing that changes the answer

**`push: main` CI gates nothing.** `deploy.yml` triggers on `push: main` with **no
`needs:`** — Heroku and Vercel deploy *in parallel* with the checks. By the time
mobile-checks goes red on main, Heroku has already released. It is a post-hoc notification,
not a gate.

That inverts the intuitive cut. The **release-PR** check is the last thing a human reads
before clicking merge; the **push:main** check is the one with no consumer.

**One caveat found in the data:** exactly **1** of 111 main commits in the window bypassed
a PR — `a1a419f` ("chore: disable Dependabot version updates (CI cost)"), pushed directly
to both main and develop. For that commit the `push` trigger was the *only* CI it ever got.
So `push: main` isn't purely redundant — it's the backstop for direct pushes, which happen
about 1% of the time and are always Leke's own doing.

---

## 4. Path filtering

- **mobile-checks / backend-checks** — already correctly filtered. Working: backend ran only 121× vs mobile's 315×, tracking the real change mix (68 of 111 main commits were mobile-only).
- **secrets-scan** — unfiltered, and **should stay that way**. A secret can land in any file; scoping it to `mobile/**`/`backend/**` would recreate the exact `eas.json` blind spot the workflow header says it was widened to close. **Do not filter this one.**
- **★ deploy.yml — unfiltered, and this is a genuine gap.** Classifying all 111 main commits by touched area:

| Main commit touches | Count | Heroku needed? | Vercel needed? |
|---|---:|---|---|
| mobile only | 71 | ❌ | ✅ |
| backend + mobile | 23 | ✅ | ✅ |
| backend only (no mobile) | 13 | ✅ | ❌ |
| docs / `.github` only | 4 | ❌ | ❌ |

Filtering saves `(71+4) × 1m` Heroku + `(13+4) × 4m` Vercel = **143 min/60d ≈ 71 min/mo**.

- **claude.yml** — unfiltered but costs 0. Ignore.

---

## 5. Concurrency — measured, and there is nothing here

`backend-checks`, `mobile-checks` and `deploy` all set `concurrency` with
`cancel-in-progress: true` (deploy correctly uses `false`). `secrets-scan` and `claude.yml`
set none.

**Conclusion distribution across all 1518 runs: 1119 success, 339 skipped, 60 failure, and
`cancelled` = 0.**

**Zero minutes were lost to superseded runs in 60 days.** The "three pushes in a minute"
scenario does not occur here — the CLAUDE.md "one PR in flight" rule already prevents it.
Adding `concurrency` to secrets-scan is *correct hygiene* and costs nothing to add, but the
honest projected saving is **0 min/mo**. Don't count it as a saving.

---

## 6. Other waste — mostly not there

| Checked | Verdict |
|---|---|
| Missing dependency caching (mobile) | ✅ Already cached and working — `npm install` 16–23s. |
| Missing dependency caching (backend) | ⚠ No uv cache, but `uv` doesn't need one: install 1s, `uv sync --extra dev` 3–5s. Adding a cache saves ~0. |
| Matrix over-expansion | ✅ No matrix jobs anywhere. |
| push + pull_request on same commit | ⚠ **Yes** — secrets-scan (both), and mobile/backend on `push: main`. This is §3, the main finding. Already partly fixed: the in-file comments show `push: develop` was removed from mobile/backend checks for exactly this reason — **secrets-scan was missed in that cleanup.** |
| Redundant checkout/setup | ⚠ Mobile's two jobs each pay checkout + setup-node + install (~30s). Merging them saves ~1 min/run. See §7. |
| `fetch-depth: 0` on secrets-scan | Fetches all ~200 branches (~3s of the 10s job). Irrelevant — the job bills 1 min either way. |
| gitleaks SARIF artifacts | 564 artifacts uploaded in 60 days. Storage cost, not minutes. Minor. |
| Dependabot | 241 min/60d. **Already disabled** by `a1a419f` — 120 min/mo banked, don't double-count. |

---

## 7. ★ Ranked savings vs safety cost

Ordered by *saving per unit of safety given up*. Numbers are 60-day actuals halved to /mo.

| # | Change | Saves/mo | Safety cost | Verdict |
|---|---|---:|---|---|
| **1** | **secrets-scan: drop `push: develop`** (keep `pull_request` + `push: main`) | **111** | **None.** The 222 runs are feature squash-merges and main→develop back-merges — both carry content already scanned at PR time *and* at `push: main`. | **Do it.** Finishes the cleanup that mobile/backend-checks already got. |
| **2** | **deploy.yml: path-filter the two jobs** (Heroku ← `backend/**`, Vercel ← `mobile/**`) | **71** | Low. Heroku slug SHA will lag main on mobile-only releases — cosmetic, but it breaks "deployed SHA == main HEAD" as a verification shortcut. Note it in DEPLOY.md. | **Do it**, with that caveat written down. |
| **3** | **Skip mobile+backend CI on the release PR** (`develop`→`main`) | **289** | Medium — and **this is the one I'd argue against**. It's the last green a human sees before merging to main, and main auto-deploys. Content-identical today, but it's only identical *because* the 1:1 discipline holds; the day a release PR batches two features or main carries a hotfix, this silently stops being a duplicate. | ~~**Not worth it.** Biggest number on the list, wrong thing to spend.~~ **★ REVERSED — landed as CI-3, see §9 below.** |
| **4** | **Skip mobile+backend CI on `push: main`** | **265** | Low-medium. Gates nothing (deploy runs in parallel), so nothing that currently blocks a bad release stops blocking. But it is the only CI a direct push to main gets — 1 commit in 111. | **Do it if you need the minutes.** Keep secrets-scan on `push: main` as the direct-push backstop. |
| **5** | secrets-scan: skip on release PRs (`head_ref == 'develop'`) | 55 | Very low — 3rd scan of identical content; `push: main` still scans. | Do it with #1. |
| **6** | Merge mobile's two jobs into one | 166 standalone → **66** if #4 lands first | Real: lose independent lint-vs-test red/green, and one flaky test hides lint results. Wall clock roughly unchanged (~190s vs ~160s). | **Skip.** Savings collapse once #4 lands, and it degrades the signal permanently. |
| — | Add `concurrency` to secrets-scan | **0** | None | Hygiene only. Do it for correctness, not for budget. |
| — | Disable Claude Code workflow | **0** | Loses `@claude` on-demand | Pointless — already free. |
| — | Filter secrets-scan by path | (would save ~0 beyond #1) | **High** — reopens the mobile blind spot | **Don't.** |

### Two packages

**Conservative — no gate lost (#1 + #2 + #5):**
**237 min/mo saved (15%)**, taking 1585 → ~1348 min/mo. Plus the 120 already banked from
Dependabot: **~1228 min/mo**. Nothing that currently blocks a bad merge stops blocking.

**If that isn't enough, add #4:**
**502 min/mo saved (32%)**, taking spend to **~963 min/mo** — a 39% cut against today
including Dependabot. The only thing given up is CI on direct-to-main pushes (~1%
of commits, always deliberate), and secrets-scan still covers those.

**Deliberately left on the table:** #3 (289/mo) and #6 (66/mo). #3 is the single biggest
line item and I'd keep paying it — it's the last human-read gate before a branch that
auto-deploys to production, and its redundancy is a property of current discipline rather
than of the pipeline. #6 saves little once #4 lands and permanently coarsens the signal.

> **★ #3 was subsequently reversed and landed as CI-3 (2026-08-31). See §9.**
> #6 stands as written — still skipped.

**One thing that is not a saving:** `Deploy` at 278 min/mo (17.5%) looks like a fat target,
and the Vercel "mobile web" job is 441 of its 556 minutes. It is **load-bearing** —
`mobile/src/utils/externalCheckout.ts:18` sets
`PAYMENT_RETURN_BOUNCE_BASE = 'https://househeld-web.vercel.app/payment-return'`, the Stripe
redirect target for Path A external checkout, and `mobile/app/payment-return.tsx` is that
bounce page. Killing or deferring that deploy breaks the money path. Path-filter it (#2);
don't cut it.

---

## 8. What this says about the Actions limit

At ~1585 min/mo the repo was consuming roughly 8× a 2000-minute monthly private-repo
allowance every quarter — the limit was reached on volume of *releases* (110 in 60 days,
each firing CI three times plus a deploy), not on any single expensive job. Dependabot
(120/mo) was a visible but minor contributor; disabling it two days early bought ~7%.

The structural driver is that **the release ritual costs ~13 billed minutes per feature**
(feature-PR 7.4 + release-PR 6.3 + push:main 5.8 + deploy 5.0, mobile-only case) for a tree
that was fully validated in the first 7.4. Cutting the third firing (#4) and the two
free-ish items (#1, #2, #5) gets the per-release cost to ~8 minutes without removing a
single gate a human currently relies on.

**No changes made. Held for scope lock.**

---

## 9. ★ CI-3 (2026-08-31) — #3 reversed and landed

§7 recommended **against** #3 and §8 called it the gate worth keeping. That is now
reversed, on evidence that arrived after this recon was written.

### Why the earlier reasoning no longer holds

1. **The budget ran out twice in one week**, both times mid-submission-cycle, and both
   times the release PR was merged **ungated anyway**. The protection was already
   notional under exactly the conditions where it mattered most. A gate that gets
   bypassed under pressure is not a gate the repo was really paying for.
2. **The full local suite runs on every PR regardless** — `tsc`, lint, `format:check`,
   jest on the mobile side; ruff, ruff-format, mypy, pytest on the backend. The content
   is gated; it just isn't GitHub doing the gating.

The §7 counter-argument that survives is the batching one: the release-PR run stops
being a duplicate the day a release batches two features. That is a real loss and is
accepted, not answered.

### How it was done

**Not** by dropping `main` from the trigger list — that would also strip coverage from a
feature or hotfix PR opened directly against `main`. Instead a **job-level `if:`** on all
four jobs (`mobile-checks`: `lint-and-typecheck`, `test`; `backend-checks`:
`quality-checks`, `test`), the same shape as the CI-2 secrets-scan skip:

```yaml
if: |
  !(github.head_ref == 'develop' && github.base_ref == 'main')
```

Matched on head **and** base, so it can only ever match the develop→main release PR.
The feature-PR run — the one that actually gates content — is untouched.

Behaviour to expect: on the release PR these jobs report **skipped**, not green, and the
workflow run still appears (0 billed minutes, the same way `claude.yml` bills nothing
across 304 runs). Skipped checks on a release PR are now correct, not a budget outage.

### ★ Consequence and the one hole

The release PR merges to an auto-deploying branch with **no CI of its own**. The
**feature PR's green is the gate of record** — written into `DEPLOY.md` steps 1 and 2 and
into the header of both workflow files.

The hole: **content that reaches `develop` without a feature PR** — a direct push, or a
commit added to `develop` after its feature PR went green — now gets **no CI anywhere**,
and the release PR carries it to `main` untested. Nothing in the pipeline catches it.
Sharper on the backend side, where the skipped jobs are the ones running pytest (the 75%
coverage gate), mypy and the migration step, against a `main` that auto-applies
`migrate --noinput` in the Heroku release phase.

### Projected spend

| | min/mo |
|---|---:|
| Original measured baseline (2026-06-21→08-20) | 1585 |
| After CI-2 (#1, #2, #4, #5) — the ~1,083 figure | **1083** |
| − CI-3 (#3) | −289 |
| **After CI-3** | **~794** |

~50 % below the original baseline, and ~1200 min/mo of headroom against a
2000-minute private-repo allowance. No overlap with CI-2: #4 removed the `push: main`
firing, #3 removes the release-PR firing — different events.

### ★ What this does NOT tell us

Every number in this document is **house-held only** — `/repos/.../actions/runs` is all
that was readable without `admin:org`. Whether this repo is the org's main Actions
consumer or merely its most visible one is **unmeasured**. Cutting further here may not
fix an org-level problem. What a per-repo org breakdown needs:

- **Scope:** `admin:org` (a PAT or GitHub App with org-owner rights). Read-only billing
  scope is not enough for the per-repo split.
- **Endpoints:** `GET /orgs/{org}/settings/billing/actions` for the org total and
  included-minutes balance, then `GET /orgs/{org}/settings/billing/usage` (the enhanced
  billing platform report) which breaks usage down **per repository** and per SKU —
  that's the one that answers "is house-held the problem". The legacy
  `/orgs/{org}/settings/billing/shared-storage` covers artifact/package storage, which
  this recon flagged separately (564 gitleaks SARIF artifacts).
- **Who:** Richard, as org owner. Until that runs, treat the ranking in §7 as a
  within-repo ranking only.
