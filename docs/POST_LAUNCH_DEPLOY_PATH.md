# POST-LAUNCH — deploy-path consolidation + the Vercel unknown

**Filed:** 2026-08-21 · **Status:** FILED, NOT BUILT · **Do not action before launch.**

Two related deploy-infrastructure items, both deliberately deferred. Recorded
here so the reasoning survives — both were expensive to work out and both are
easy to re-derive wrongly.

`DEFERRED.md` is the natural home for these. It was dirty with uncommitted
local edits when this was written and is a do-not-touch surface, so they live
here instead; fold them in whenever that file is next touched.

---

## 1 — Consolidate the two Heroku deploy paths

### The situation

`househeld-prod-api` is deployed by **two independent mechanisms** on every
release:

| Release author | Mechanism | Fires |
|---|---|---|
| `paul@benmore.tech` | Heroku **native** GitHub integration (`auto_deploy: true`, `branch: main`, `wait_for_ci: false`) | **every** push to `main` |
| `richard@benmore.tech` | `.github/workflows/deploy-backend.yml` via `HEROKU_API_KEY` | only when `backend/**` changed (path-filtered since #657) |

This is the explanation for the long-running "two Heroku releases per merge"
observation that was logged as benign-but-unexplained for ~10 releases.

**The release count is now a diagnostic:** two releases for one SHA = the
release contained `backend/**`; one release = it did not. Confirmed live on the
docs-only release `6eee3717` → exactly **one** release, `v369`, `paul@`.

### ★ Why it actually matters: a concurrent-migration race

**Both mechanisms run the release phase** (`backend/Procfile`:
`migrate --noinput && sync_subscription_plans`) — it is a property of the Heroku
app, not of the trigger. So a backend release runs `migrate` **twice, against
one database, seconds apart.** Whichever wins applies the migration:

```
dea2048c (XP engine, migration gamification.0003)
  v367  richard@  our workflow      Applying gamification.0003_… OK
  v368  paul@     native, +9s       No migrations to apply.
```

Nine seconds of spacing is the only thing that separated them. Two concurrent
`manage.py migrate` runs can deadlock on the migrations table or fail one
release outright. **This has existed for months and has never bitten us — but
the ordering is luck, not design.**

### The likely fix, in this order

1. Turn **`wait_for_ci: true`** on the native integration (Heroku dashboard →
   Deploy → Automatic deploys → "Wait for CI to pass before deploy").
2. **Then** retire `deploy-backend.yml`.

That yields strictly better properties than today in both directions: **one**
deploy, **no** migration race, and **CI actually gating production** — which it
currently does not, because `wait_for_ci: false` means the native path deploys
without waiting for anything.

★ Do it in that order. Retiring the workflow first, or turning off the native
integration instead, leaves `wait_for_ci: false` as the only deploy behaviour.

### What retiring the workflow costs

Checked rather than assumed — two things that would have justified keeping it
turned out not to:

- **Not needed for migrations.** `v366` was a native-only deploy (docs-only
  commit, our workflow filtered out) and its release output shows both
  `migrate` and `sync_subscription_plans` ran.
- **Not the only failure signal.** The native integration creates GitHub
  **Deployment records with statuses** — `cc07b81b` (native-only) carries
  `state=success`.

What it uniquely provides is narrow:

| Contribution | Assessment |
|---|---|
| A red ✗ in the **Actions tab** on deploy failure | Native failure lands as `state=failure` in the **Deployments** tab, which nobody routinely watches. A visibility difference, not signal-vs-none. Replaceable by a small job that polls the Deployment status instead of performing a second deploy. |
| `gh workflow run deploy-backend.yml --ref main` | Real, but the Heroku dashboard's "Deploy Branch" is the same capability. |
| Deploys a specific SHA (`git push heroku <sha> --force`) | On a normal merge this is the branch head the native path already deploys. |

Savings: **~18 Actions min/mo** (36 of 111 main commits in the 60 days to
2026-08-20 touched `backend/**`, ~1 billed minute each) plus one duplicate
Heroku build per backend release.

### ★ Why not now

It is a **production deploy-path change days before submission**, and the race
has existed for months without biting. The minutes are not the reason to do it —
the race and the CI gate are — and neither is urgent enough to justify touching
how production deploys during a submission window.

### Reproducing the evidence

```bash
# the native integration's config
curl -s -H "Authorization: Bearer $(heroku auth:token)" \
  https://kolkrabbi.heroku.com/apps/54b92064-ba4e-4ab2-8789-1be04165d04f/github

# the one-release case (our workflow skipped, native still deployed)
gh api "repos/Benmore-Studio/house-held/actions/runs?head_sha=$(git rev-parse cc07b81)" \
  --jq '.workflow_runs[].name'                 # -> Secrets Scan only
heroku releases --app househeld-prod-api --num 14   # -> v366 has no richard@ twin

# both mechanisms run the release phase
heroku releases:output v367 --app househeld-prod-api   # Applying …0003 OK
heroku releases:output v368 --app househeld-prod-api   # No migrations to apply

# native reports back to GitHub
gh api repos/Benmore-Studio/house-held/deployments --jq '.[0]'
```

---

## 2 — The Vercel unknown

### The question

`deploy-web.yml` may be redundant in exactly the same way as
`deploy-backend.yml` — **or it may be the only thing deploying the Stripe
payment-return bounce page.** Which one is unknown.

### Why it is not a guess worth making

`mobile/src/utils/externalCheckout.ts:18` sets

```
PAYMENT_RETURN_BOUNCE_BASE = 'https://househeld-web.vercel.app/payment-return'
```

That is Stripe's redirect target for Path A external checkout, rendered by
`mobile/app/payment-return.tsx`. **It is on the money path.** If the Vercel
project has no Git integration of its own, `deploy-web.yml` is the only thing
keeping that page current, and retiring it would mean a real payment can
complete at Stripe and land the user on a stale bounce page.

So: **do not reason by analogy from the Heroku finding in either direction.**
The Heroku result does not imply Vercel behaves the same way.

### What settles it

Needs **Benmore-team Vercel access** (`team_U3SlqsBe12b035gyoOM4VFrH`) — the
sandbox CLI is authenticated to a personal account that cannot see the project,
which is why this is unresolved rather than answered.

```bash
# with Benmore-team access:
vercel project inspect househeld-web --scope <benmore-team>
#   -> look for a connected Git repository / production branch

# or, evidentially: did Vercel deploy a commit that deploy-web.yml skipped?
#   cc07b81 (.github + docs only) is exactly such a commit.
vercel list --scope <benmore-team> --meta githubCommitSha=<cc07b81-full-sha>
```

If a deployment of `cc07b81` exists, Vercel has its own Git integration and
`deploy-web.yml` is redundant. If not, the workflow is load-bearing and stays.

### Also worth checking at the same time

Whether the Vercel project would deploy on **every** push to `main` (like
Heroku's) rather than only on `mobile/**`. If so, the #657 path filter on
`deploy-web.yml` saves Actions minutes but not Vercel build minutes — the same
correction that was needed for the Heroku note in `DEPLOY.md`.

---

**Neither item is actioned. Both are post-launch.**
