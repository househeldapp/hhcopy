# HouseHeld Deploy Runbook

Production redeploy + ops reference. Companion to `backend/app.json` (the
Heroku manifest declaring buildpack, add-ons, and required env vars).

The default target is **the Benmore Heroku team** — Richard's original app
(`househeld-api` on his personal account, hash-suffixed domain
`househeld-api-1902d12fcaf8.herokuapp.com`) is being phased out in favour
of `househeld-api-benmore` for proper client-project ownership.

> **Who can run this:** Heroku-CLI authenticated user with team-member
> access to `benmore` on Heroku, and Stripe dashboard access for the
> Benmore Technologies test account.

---

## 1. Pre-deploy checklist

Before touching Heroku, confirm:

- [ ] `heroku auth:whoami` returns an account that's a member of the
      `benmore` Heroku team (`heroku teams` lists `benmore`).
- [ ] Stripe Test mode keys obtainable from the Benmore Technologies
      Stripe dashboard.
- [ ] Sentry DSNs in hand. Reuse the existing project DSNs from
      `backend/.env` (backend project) and `mobile/.env` (mobile project)
      — both on org `o4510534307282944`. No need to create new projects.
- [ ] Stripe Product/Price IDs known. The Benmore-test-account values
      are documented in `docs/SESSION_LOG_2026-04-16_to_17.md` —
      `prod_ULtTPpZ8hrurwK`, monthly `price_1TNBgjJjgMCUe5QOmLhKMlv7`,
      annual `price_1TNBgnJjgMCUe5QOBEZIK2FU`.
- [ ] Vercel project unchanged (still `househeld-web` on the Benmore
      team). Only its `EXPO_PUBLIC_API_URL` env var will change after
      the new Heroku app comes up.

---

## 2. Provisioning sequence

```bash
APP=househeld-api-benmore   # fallback: househeld-backend-prod if taken

# --- Create the app under the Benmore team, us region ---
heroku apps:create "$APP" --team benmore --region us --buildpack heroku/python

# --- Verify the buildpack actually attached ---
# The --buildpack flag on `apps:create` has been observed silently
# dropping during heroku-CLI buildpack-registry DNS hiccups (May 2026
# incident window). If `heroku buildpacks` returns empty, set it
# explicitly. Without this, the first deploy fails with "No default
# language could be detected for this app" because the monorepo root
# has no Python markers.
heroku buildpacks --app "$APP"
# If empty:
#   heroku buildpacks:set heroku/python --app "$APP"
# Or, if the buildpack-registry DNS is timing out, use the URL form:
#   heroku buildpacks:set https://github.com/heroku/heroku-buildpack-python --app "$APP"

# --- Add Postgres (essential-0 = $5/mo, fine for v1) ---
heroku addons:create heroku-postgresql:essential-0 --app "$APP"

# --- Add Scheduler for daily generate_chore_instances cron ---
heroku addons:create scheduler:standard --app "$APP"

# --- Pin Django settings module and a freshly-generated SECRET_KEY ---
heroku config:set DJANGO_SETTINGS_MODULE=config.settings.prod --app "$APP"
SECRET_KEY=$(python3 -c "import secrets; print(secrets.token_urlsafe(64))")
heroku config:set SECRET_KEY="$SECRET_KEY" --app "$APP"
```

---

## 3. Required env vars

Set in a single batch. The `backend/app.json` manifest is the canonical
source — any divergence between this list and the manifest means one of
them needs updating.

```bash
heroku config:set \
  STRIPE_SECRET_KEY="sk_test_..." \
  STRIPE_PUBLISHABLE_KEY="pk_test_..." \
  STRIPE_PRICE_ID_MONTHLY="price_1TNBgjJjgMCUe5QOmLhKMlv7" \
  STRIPE_PRICE_ID_ANNUAL="price_1TNBgnJjgMCUe5QOBEZIK2FU" \
  SENTRY_DSN="<from backend/.env>" \
  SENTRY_ENVIRONMENT="production" \
  CORS_ALLOWED_ORIGINS="https://househeld-web.vercel.app" \
  PAYMENT_WEBSITE_URL="https://househeld-web.vercel.app" \
  --app "$APP"
```

| Var | Source | Notes |
|---|---|---|
| `DJANGO_SETTINGS_MODULE` | `config.settings.prod` | Always |
| `SECRET_KEY` | **Generated fresh** | Never reuse across environments |
| `STRIPE_SECRET_KEY` | Benmore Stripe dashboard → Developers → API keys | Test mode for staging/TestFlight, Live for prod |
| `STRIPE_PUBLISHABLE_KEY` | Same | |
| `STRIPE_WEBHOOK_SECRET` | **Generated fresh** | URL-bound; see step 6 |
| `STRIPE_PRICE_ID_MONTHLY` / `..._ANNUAL` | Session log line 113-115 | Same Stripe account = same IDs |
| `SENTRY_DSN` | Leke's `backend/.env` | Same project across all backends |
| `SENTRY_ENVIRONMENT` | `production` | |
| `CORS_ALLOWED_ORIGINS` | Vercel production URL | `https://househeld-web.vercel.app` |
| `PAYMENT_WEBSITE_URL` | Same as CORS origin | Stripe success/cancel + VPC return URL |

### Media storage — Bucketeer (S3) for chore-completion photos
- Provision: `heroku addons:create bucketeer:hobbyist --app <app>` (hobbyist
  is ~$5/mo cap, not free). Auto-sets `BUCKETEER_AWS_ACCESS_KEY_ID`,
  `BUCKETEER_AWS_SECRET_ACCESS_KEY`, `BUCKETEER_BUCKET_NAME`,
  `BUCKETEER_AWS_REGION` — no manual env work.
- `prod.py` `STORAGES["default"]` points at `S3Boto3Storage` keyed off those
  vars, with `default_acl=private` + `querystring_auth` (signed URLs,
  `AWS_QUERYSTRING_EXPIRE=3600`). Photos upload via
  `POST /api/chores/upload-photo/` (server-mediated, COPPA-safe); the DB
  stores S3 **keys**, and `ChoreInstanceSerializer` mints fresh signed URLs
  on read (no expiring URLs at rest). Dev/test use FileSystemStorage.
- Cloudinary is fully removed (was never functional). `CLOUDINARY_*` no
  longer read anywhere.

### Optional / deferred
- `EMAIL_HOST_USER` / `EMAIL_HOST_PASSWORD` — legacy SMTP knobs; Resend is now
  wired via `RESEND_API_KEY` (see `EMAIL_DEPLOYMENT.md`). master-PIN reset
  uses `fail_silently=True`.
- `QA_WEBHOOK_TOKEN` — Benmore-internal feedback button. See `DEFERRED.md`.

### Heroku-provided automatically
- `DATABASE_URL` — by the Postgres add-on
- `PORT` — by Heroku dyno runtime; gunicorn picks it up

---

## 4. Deploy

This is a monorepo with Django in `backend/`. The prod app
(`househeld-prod-api`) is configured with **two buildpacks** and a
`PROJECT_PATH` config var so the FULL repo is pushed and Heroku builds
the `backend/` subdirectory itself:

```
# heroku buildpacks (in order):
1. https://github.com/timanovsky/subdir-heroku-buildpack
2. heroku/python
# heroku config:
PROJECT_PATH=backend
```

The subdir buildpack `cd`s into `$PROJECT_PATH` before the Python
buildpack runs, so the deploy is a plain full-repo push from the
post-merge `main`:

```bash
git checkout main && git pull --ff-only origin main
git push heroku main          # `heroku` remote → git.heroku.com/househeld-prod-api.git
```

> **Do NOT use `git subtree push --prefix=backend`.** That was an older
> setup and now **fails** against this app: the split is rejected
> non-fast-forward, and force-pushing the split breaks the subdir
> buildpack (`PROJECT_PATH is undefined / failed to compile Subdir
> buildpack app`) because it strips the `backend/` prefix the buildpack
> expects. A doc-following subtree deploy wastes a release cycle.

> **Note:** Heroku's `main` git ref can sit far behind the running slug
> (recent deploys didn't all go through it). `git push heroku main` is
> still a clean fast-forward — confirm with
> `git merge-base --is-ancestor $(git ls-remote heroku main | awk '{print $1}') main`
> before pushing.

The release phase (from `backend/Procfile`) automatically runs:
```
python manage.py migrate --noinput && python manage.py sync_subscription_plans
```

`sync_subscription_plans` will warn-but-succeed if Stripe keys aren't
set yet — first deploy can succeed without Stripe; a subsequent
restart picks up the plans after Stripe config lands.

Verify the deploy:
```bash
heroku releases --app "$APP"
heroku logs --tail --app "$APP"  # Ctrl-C when you see "started bound to port"
```

### "Deployed SHA == `main` HEAD" — still valid. Two mechanisms deploy.

**★ Correction (2026-08-21).** An earlier version of this section, written
during CI-2, claimed this check had *stopped* being valid because the deploy
workflows became path-filtered — so a mobile-only release would leave the
Heroku slug behind `main`. **That was wrong**, and it is recorded here rather
than deleted because the reasoning is seductive: it follows correctly from the
path filters, and anyone reading only `.github/workflows/` will re-derive it.

What the reasoning missed is that **our Actions workflow is not the only thing
that deploys.** Heroku's own GitHub integration is enabled on this app:

```
auto_deploy:  true
branch:       main
wait_for_ci:  false
repo:         Benmore-Studio/house-held
```

That integration fires on **every** push to `main`, unconditionally — it knows
nothing about `.github/workflows/` or its `paths:` filters. So the slug tracks
`main` HEAD regardless.

**Proof, from the CI-2 release itself:** `cc07b81` changed only `.github/**`,
`DEPLOY.md` and one doc, so the then-existing `deploy-backend.yml` correctly did
**not** run (the only workflow on that push was Secrets Scan) — and Heroku still
cut release **v366 deploying cc07b81b**. Something other than the workflow
deployed it.

★ That observation is why retiring `deploy-backend.yml` (2026-09-14) was safe:
it demonstrated the native integration deploys **every** `main` push on its own,
including pushes the workflow's `paths:` filter excluded. The native trigger is a
strict superset of what the workflow covered.

So verify the simple way:

```bash
heroku releases --app "$APP" --num 3   # top release should name the release SHA
heroku logs --tail --app "$APP"        # Ctrl-C at "started bound to port"
```

#### ★ ONE deploy mechanism (since 2026-09-14) — history below

**Current state: exactly one mechanism deploys the backend.**

| Release author | Mechanism | Fires |
|---|---|---|
| `paul@benmore.tech` | Heroku **native** GitHub auto-deploy | **every** push to `main` |

`deploy-backend.yml` was **retired**. It deployed the same commit a second time
as `richard@benmore.tech` via `HEROKU_API_KEY`, path-filtered to `backend/**`.

★ **Two consequences, both of which invalidate older notes in this file and in
`DEFERRED.md`:**

1. **The release-count signal is GONE.** "Two releases for one SHA → the release
   contained `backend/**`" was true only while both mechanisms existed. Every
   release now produces **one** Heroku release regardless of paths. Do not use
   release count to infer anything.
2. **The concurrent-migration race is gone**, which is why it was retired. The
   per-release manual-push workaround in `DEFERRED.md` is no longer needed: a
   migration-carrying release now has exactly one release phase to apply it.

★ **`HEROKU_API_KEY` is now unused** by any workflow. It is a live production
credential and should be revoked from the repo secrets (console step).

★ **Single-mechanism bus factor — read this before assuming deploys work.** The
surviving mechanism is a GitHub OAuth authorization held under **one** account.
If it is revoked (person leaves, token rotated, app disconnected), **auto-deploy
stops silently and there is no longer a second mechanism as backup.** Verify it
is connected before relying on it:
Heroku dashboard → `househeld-prod-api` → Deploy → GitHub → "Automatic deploys"
enabled on `main`.

<details>
<summary>History: why every backend release used to produce TWO Heroku releases</summary>

Logged as "benign but unexplained" for ~10 releases, then explained: two
independent mechanisms deployed the same commit — the native integration
(`paul@`, every push) and `deploy-backend.yml` (`richard@`, `backend/**` only).
Every SHA in `v355`–`v368` had both, *except* `cc07b81b` (v366), the docs-only
release where the workflow was correctly filtered out. ★ That exception is what
proved which author was which: the release that survives path-filtering is the
one that fires unconditionally, i.e. the native one.

They never deduped because they were independent paths — the workflow advanced
the Heroku git ref, the native one builds from a tarball — so both always
produced a build. Spacing was variable (measured 1–9s) and **the order was not
deterministic**; both mechanisms won races. That variance is what made the
concurrent-migration race unacceptable to keep.

</details>

**Unverified for Vercel.** Whether the `househeld-web` project also has its own
Git integration connected (which would make `deploy-web.yml` redundant the same
way) has **not** been checked — it needs Benmore-team Vercel access. Do not
assume symmetry with Heroku in either direction. To settle it:
`vercel project inspect househeld-web --scope <benmore-team>`, or look for a
deployment of a docs-only commit that `deploy-web.yml` skipped.

**The release phase is a property of the app, not the trigger** (`backend/Procfile`:
`migrate` + `sync_subscription_plans`), so it still runs on every release — there
is simply only one release now to run it.

⚠ **Historical:** while both mechanisms existed, each ran its own release phase,
so a migration-carrying release had two `manage.py migrate` runs racing on one
database, separated only by luck. From the XP-engine release (`dea2048c`):

```
v367 (richard@, our workflow) : Applying gamification.0003_… OK
v368 (paul@, native, +9s)     : No migrations to apply.
```

That race is what retiring the workflow removed. It never bit us; it was never a
property to rely on.

#### Forcing a deploy without a new commit

`deploy-web.yml` keeps `workflow_dispatch` for the Vercel side:

```bash
gh workflow run deploy-web.yml --ref main
```

★ For the **backend** there is no longer a workflow to dispatch. Two equivalent
ways to redeploy without a commit (env-var change needing a restart, or
re-running a failed deploy):

```bash
# from a local checkout of the exact tree you want live
git push heroku <ref>:refs/heads/main
```

or the Heroku dashboard's **Deploy Branch** button.

> ★ The `git push heroku` form is also the shape used to apply a migration
> deliberately ahead of a release. See `DEFERRED.md` — but note that with one
> mechanism this is now an option rather than a required workaround.

> Still true, and still the easiest trap here: a Heroku **`config:set` alone
> fires the release phase** (and therefore `sync_subscription_plans`) with no
> git push at all — so a config change advances the release *number* while the
> commit SHA stays put. A jump in `heroku releases` is not by itself evidence of
> a code deploy.

---

## 5. Seed demo data

`backend/app.json` declares a `postdeploy` script that runs
`seed_demo` automatically, but Heroku only fires that script on
Deploy-button installs, Heroku Pipelines, and Review Apps — **NOT on
`git push`**. Our deploy flow is the `git push heroku main` above, so the
demo data must be seeded manually after the first deploy:

```bash
heroku run --app "$APP" python manage.py seed_demo --reset
```

Creates: 1 household (Johnson Family), 5 profiles, 12 chores, ~90
instances, 10 rewards, 8 redemptions, allowance config, badges. Demo
creds:
- `bryson@demo.household` / `demoPassword123` / master PIN `1234`

`--reset` is destructive — only safe to run on a fresh deploy or when
you explicitly want to wipe + recreate the demo household.

---

## 6. Stripe webhook registration

The webhook secret is URL-bound, so this happens **after** the Heroku
URL exists.

1. Log into Stripe → Developers → Webhooks → **Add endpoint**
2. Endpoint URL: `https://<app>.herokuapp.com/api/subscriptions/webhook/`
   (e.g. `https://househeld-api-benmore.herokuapp.com/api/subscriptions/webhook/`)
3. Subscribe to events:
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_succeeded`
   - `invoice.payment_failed`
   - `customer.subscription.trial_will_end`
   - `charge.refunded`
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`
4. Copy the **Signing secret** (starts with `whsec_`).
5. Set on Heroku:
   ```bash
   heroku config:set STRIPE_WEBHOOK_SECRET="whsec_..." --app "$APP"
   ```
6. Heroku restarts the dyno automatically when env vars change; new
   webhook deliveries will verify against the secret immediately.

---

## 7. Frontend cutover

Vercel project doesn't move (still on Benmore team). Only the API URL
it points at changes.

1. Vercel dashboard → `househeld-web` → Settings → Environment Variables
2. Update `EXPO_PUBLIC_API_URL` for **each** environment (production,
   preview, development) to the new Heroku URL.
3. Set `EXPO_PUBLIC_ENV` per environment (`production`, `preview`,
   `development`) for the Sentry-environment tag wired in PR α-2.
4. Redeploy Vercel (Settings → Deployments → Redeploy latest, or push to
   `main` to trigger the CI deploy workflow).

Local dev: each developer updates their own `mobile/.env.local` —
gitignored, no commit needed. Sample value documented in
`mobile/.env.example`.

---

## 8. Daily cron via Heroku Scheduler

In the Heroku Scheduler dashboard for the app, add a job:
- **Command**: `python manage.py generate_chore_instances`
- **Frequency**: daily at `00:00 UTC`
- **Dyno size**: Standard-1X

Without this, daily chore-instance generation falls back to the
self-heal endpoint (`POST /chores/generate-instances/`), which is only
called when the frontend detects missing instances. Better to have the
cron.

### Phase-2 notification jobs (add four HOURLY jobs)

The time-based notifications (Daily Check-In / Chore Overdue / Missed Yesterday
/ Reward Due) run as separate management commands. Add each as a Heroku
Scheduler job at **hourly** frequency, **Basic** dyno (`househeld-prod-api` is on
the Basic tier; the dashboard only offers Basic, and Standard-1X is rejected):

- **Command**: `python manage.py send_daily_checkin` — **hourly**
- **Command**: `python manage.py sweep_overdue_chores` — **hourly**
- **Command**: `python manage.py sweep_missed_yesterday` — **hourly**
- **Command**: `python manage.py send_due_rewards` — **hourly**

Notes:
- All four are **idempotent** (per-recipient/event dedupe keys) — safe to
  re-run every hour; re-runs send nothing new.
- They read `Household.timezone` (reported by the client device) for
  local-today / local-now / the morning send-hour. `send_daily_checkin` and
  `sweep_missed_yesterday` fire for a household on the first hourly tick
  at-or-**after** its local send-hour (`Household.daily_checkin_hour`,
  parent-set, default 8; the `DAILY_CHECKIN_HOUR` Django setting is the
  fallback only). The gate is `>=`, not `==`, so a drifted tick still delivers
  that day. The other two act on any local time once the deadline / scheduled
  moment has passed.
- These do **not** touch `generate_chore_instances` (still daily 00:00 UTC).

### Allowance auto-payout (add one HOURLY job) — sweep D-2

- **Command**: `python manage.py run_allowance_payouts` — **hourly**, Basic dyno.
- Pays each auto-payout household's scheduled allowance (points only, through
  the same credit path as Pay Now) on the household-local scheduled day.
- **Idempotent** at the database: one payout per kid per scheduled date
  (`unique_scheduled_allowance_payment_per_profile_date`). Re-runs and missed
  ticks are safe; the next tick catches up (bounded to 31 dates).
- Never pays a date before auto-payout was switched on (`auto_payout_since`)
  or before the kid's profile existed.
- **Confirm it runs:** the newest `AllowancePayoutRun` row (`finished_at`,
  `households_checked`, `payments_created`, `households_failed`):
  `heroku run --no-tty "python manage.py shell -c \"from apps.allowance.models import AllowancePayoutRun as R; print(R.objects.values().first())\""`.
  Optional heartbeat: `HEALTHCHECK_URL_ALLOWANCE_PAYOUTS`.
- Add it **before** the client release that drops the "aren't sent
  automatically yet" banner, or that banner's replacement is untrue.

#### ★ `sweep_missed_yesterday` — required, or 23:59 chores go unreported

Added 2026-08-27. Without this entry the overdue notice for chores left at the
default complete-by time (**91 of 91 catalog presets**, and any chore where the
parent never opened the time picker) is **never sent** — and nothing errors,
because the command simply never runs. Same silent failure mode as
`settle_xp_periods`. Verify it is present after deploy.

- Fires at the household's local `daily_checkin_hour`, reporting **yesterday's**
  misses only. That window is also the backlog cutoff: it structurally cannot
  reach the ~1,851 historical owed sentinel instances (oldest 2026-05-19), so
  no deploy-date constant is needed and day one is quiet.
- Shares the `chore_overdue:{instance_id}` dedupe key with
  `sweep_overdue_chores`, so a chore can never be notified by both.
- **Fires in the same hour as `send_daily_checkin` by design** (Bryson approved
  it as "a second notification at the daily check-in time"). Heroku Scheduler
  gives no ordering guarantee between two jobs, and measured skew between the
  existing pair is ±16s with the sign flipping about one day in three — so
  which of the two lands first is **incidental, not deterministic**. Both
  arrive inside the same ~20s window either way. If a fixed order is ever
  wanted, the lever is here (change this job's frequency/hour), not in code.

### ★ XP engine job (add ONE more hourly job)

- **Command**: `python manage.py settle_xp_periods` — **hourly**, Standard-1X

**This job is how anyone levels up.** XP is no longer credited per chore
completion; it is a proportional, effort-weighted award settled once per
household-local week. If this job is not registered, **no profile ever levels
again** — completions still credit points normally, so the failure is silent
from the points side. Verify it is present after deploy.

- **Hourly, not weekly, on purpose.** It settles the week that has just closed
  for each household in that household's own timezone, so the boundary lands
  at each household's local Monday rather than one global instant. Hourly is
  also the self-heal: a drifted or skipped tick is picked up by the next run
  instead of dropping a whole week of levelling.
- **Idempotent at the database level**, not by check-then-act — two partial
  unique constraints (`uniq_period_xp_award_per_profile_period`,
  `uniq_period_rollover_per_instance`) mean a double tick cannot double-award.
  Safe to run as often as you like.
- It also applies **rollover**: a chore completed after its period closed still
  triggers the missed level-up, bounded to the immediately preceding period.
- `--dry-run` reports what would settle without writing anything — use it to
  sanity-check the first deploy:
  `heroku run --app "$APP" python manage.py settle_xp_periods --dry-run`
- Optional heartbeat: set `HEALTHCHECK_URL_SETTLE_XP_PERIODS` to a
  dead-man's-switch URL. Given a missing tick is invisible from the points
  side, this is the job most worth wiring a monitor to.

---

## 9. Post-deploy verification checklist

Smoke test on the new app:

- [ ] `GET https://<app>.herokuapp.com/` — returns the landing page HTML (200).
- [ ] `GET https://<app>.herokuapp.com/api/auth/me/` — returns 401 (auth required, not 500).
- [ ] **Login**: `POST /api/auth/login/` with `bryson@demo.household` / `demoPassword123` — returns access + refresh tokens.
- [ ] **Master PIN**: `POST /api/household/verify-master-pin/` with `1234` — returns `{ valid: true, admin_token, admin_token_expires_at }`.
- [ ] **Admin gate**: with the admin token in `X-Admin-Token`, `POST /api/chores/` succeeds. Without it, returns 403 with `code: admin_token_required`.
- [ ] **Rate limit**: hit `POST /api/auth/login/` with bad credentials 11 times in a minute — 11th returns 429.
- [ ] **Stripe webhook**: trigger a `customer.subscription.created` event in Stripe → confirm `SubscriptionEvent` row appears in DB (`heroku run --app "$APP" python manage.py shell -c "from apps.subscriptions.models import SubscriptionEvent; print(SubscriptionEvent.objects.count())"`).
- [ ] **Sentry**: visit Sentry dashboard, confirm `environment: production` events flowing (force one if needed by triggering an unhandled exception via Django admin debug page).
- [ ] **Mobile web**: load `https://househeld-web.vercel.app`, sign in, approve a chore. Admin PIN prompt appears, action succeeds, no console errors.
- [ ] **Lock Now** (PR α-2): tap the lock icon on any admin screen → routes to profile-select. Re-entering admin and tapping an action triggers the AdminPinPrompt overlay.

---

## 10. Rollback procedure

Heroku rollback is one command:
```bash
heroku releases --app "$APP"           # find the previous successful release
heroku rollback v<N> --app "$APP"      # e.g. v42
```

Database migrations are NOT rolled back automatically. If a release
included a destructive migration, restore from a Postgres backup:
```bash
heroku pg:backups:capture --app "$APP"       # capture pre-rollback
heroku pg:backups:restore <backup-id> --app "$APP"
```

> **This restore only works if a recent-enough backup exists.** The release
> phase runs `migrate --noinput` with no automatic pre-migrate snapshot, so a
> destructive migration that lands mid-deploy is recoverable only back to the
> last scheduled backup (hours stale on `essential-0`). That's why the
> **backup-before-migrate gate** in §11 step 2 is mandatory, not optional —
> it's what guarantees the `<backup-id>` above is from immediately before the
> migration.

---

## 11. Release cycle — canonical flow

Every change ships through the same five steps regardless of size. Even
a one-line CSS fix follows this; the saved 30 seconds from "OTA from
`develop` just this once" are not worth the operational drift between
what `git log main` shows and what's running on phones.

```
1. Feature/hotfix PR → develop          (Claude opens, Leke merges)
2. Release PR develop → main            (Claude opens, Leke merges)
3. git push heroku main                 (only if backend changed)
4. eas update --branch production       (Node 22+; from main's code)
5. Verify + tell tester to force-quit
```

**Why `main` is the only deploy source:** Heroku builds the `backend/`
subdir of `main` (subdir buildpack + `PROJECT_PATH`, see §4), and the
TestFlight build (#155 onward) compiles from `main`. Publishing an
EAS update from `develop` while the TestFlight build came from `main`
leaves the running JS bundle on phones with no matching commit on any
shipped branch — bisecting a production bug, blaming a regression, or
reverting to a known-good state all break.

**Step-by-step:**

1. **Feature/hotfix PR → develop.** Branch off `develop` (`feature/<name>`,
   `fix/<name>`, `hotfix/<name>`). PR uses `docs/PR_TEMPLATE.md`. CI must
   pass (lint, type-check, format). Leke merges via squash.

   > **★ This PR's green is the GATE OF RECORD (CI-3, 2026-08-31).** The
   > release PR in step 2 no longer runs `mobile-checks` or `backend-checks` —
   > this run is the only CI the content ever gets before it reaches a branch
   > that auto-deploys to production. Do not merge this PR on a red or a
   > skipped check expecting step 2 to catch it. There is no step 2 check.

2. **Release PR develop → main.** Open immediately after step 1 — don't
   batch unless there are multiple PRs ready. Body lists every bundled
   PR with a one-line summary. Note any backend migrations that will
   auto-apply via `Procfile`. Leke merges via squash.

   > **★ The release PR runs NO CI (CI-3, 2026-08-31).** `mobile-checks` and
   > `backend-checks` both carry a job-level
   > `if: !(head_ref == 'develop' && base_ref == 'main')`, so on this PR their
   > jobs report **skipped**, not green. That is expected — it is not a
   > budget outage and not a failure. Removed 289 min/mo, the largest line in
   > `docs/sweeps/ACTIONS_MINUTES_RECON.md`; the reasoning that originally
   > kept it is reversed there under "CI-3".
   >
   > **★ The one hole this creates.** Content that reaches `develop` *without*
   > a feature PR — a direct push to develop, or a commit added to develop
   > after its feature PR went green — gets no CI anywhere, and this PR will
   > carry it to `main` **untested**. Nothing in the pipeline catches it. If
   > that has happened, run the suites locally before merging:
   > ```bash
   > cd mobile  && npm run lint && npm run type-check && npm run format:check && npm test
   > cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy . && uv run pytest
   > ```
   > `secrets-scan` still runs on this PR's `push: main`, but it scans for
   > secrets only — it is not a substitute for lint/type/test.

   > **🔒 Backup-before-migrate gate (mandatory — not optional).** If the
   > release PR carries ANY schema or data migration (a new file under
   > `backend/apps/*/migrations/`), capture a fresh Postgres backup **before
   > merging** and confirm it completed:
   > ```bash
   > heroku pg:backups:capture --app househeld-prod-api
   > heroku pg:backups --app househeld-prod-api   # confirm the new backup shows "Completed"
   > ```
   > The release phase applies the migration automatically on merge (step 3)
   > with no pre-migrate snapshot of its own, so this capture is the only
   > guaranteed clean restore point if the migration corrupts data. It is the
   > backup the §10 `pg:backups:restore` recovery relies on. Releases with no
   > migration may skip this.

3. **Heroku deploy (backend only).** From the post-merge `main` — plain
   full-repo push; the subdir buildpack builds `backend/` (see §4). **Not**
   `git subtree push` (that now fails against this app):

   ```bash
   git checkout main && git pull --ff-only origin main
   git push heroku main          # `heroku` remote → househeld-prod-api
   ```

   The `Procfile` release phase runs `python manage.py migrate --noinput`
   then `sync_subscription_plans` automatically — no separate
   `heroku run migrate` call needed unless the release phase fails. Verify
   with `heroku releases -a househeld-prod-api`. (`sync_subscription_plans`
   logs a 404 for a stale test-mode price id but still succeeds — a known
   item folded into the live-flip checklist, S1 audit #13.)

4. **EAS Update (frontend OTA).** Node 22+ required (default shell may
   resolve to Node 19, which fails the export with
   `configs.toReversed is not a function`):

   ```bash
   source ~/.nvm/nvm.sh && nvm use 22.22.2
   cd mobile
   eas update --branch production \
     --message "<short description of what shipped>" \
     --non-interactive
   ```

   `production` is the EAS Update channel for TestFlight builds (per
   `eas.json::build.production.channel`). Not `preview` — that's for
   internal-distribution dev builds.

5. **Verify + notify.** Confirm the EAS update group ID, Heroku
   release version, then ping the tester to **force-quit and reopen**
   the TestFlight app. First reopen usually downloads the update;
   sometimes a second reopen is needed to apply it.

**Rollback model:** `git revert <sha>` on `main` → re-deploy via steps
3 + 4. Both Heroku and OTA roll back together. Section 10 covers the
Heroku-only rollback variant when the bug is purely backend.

---

## 12. Reference

- `backend/app.json` — Heroku manifest (canonical env-var list).
- `backend/Procfile` — release phase + web dyno command.
- `docs/SESSION_LOG_2026-04-16_to_17.md` — initial deploy session log
  with Stripe IDs and historical context.
- `DEFERRED.md` — open follow-ups including QA_WEBHOOK_TOKEN.
