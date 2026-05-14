# Deferred Work

Tracks architectural debt and work items that have been intentionally deferred,
with the reasoning and resolution path for each.

## Dependabot vulnerability sweep — deferred (May 2026)

22 open Dependabot alerts, all in `mobile/package-lock.json`. Attempted via npm `overrides` block in May 2026 but the dev environment hit an unrelated `npm install` crash mid-attempt. None of the alerts represent active runtime risk to the deployed app.

Resolution path: when Expo SDK 55 lands and we do the corresponding upgrade, parent packages will pull patched transitives organically and most alerts will close without explicit action. At that point, re-evaluate any remaining alerts.

Known unresolved transitives: @xmldom/xmldom, lodash, picomatch, node-forge, yaml, brace-expansion, follow-redirects, uuid.

## kid_request profile context (PR α-1 A4 NOTE)

- Code: backend/apps/chores/views.py:200-204
- Current state: stopgap rejects admin-role spoofing; kid↔kid spoofing still possible
- Proper fix: per-profile PIN-context tokens (new /auth/verify-profile-pin/ endpoint,
  IsActiveKidProfile permission, separate frontend token storage)
- Risk if not fixed: low — chore requests pending parent approval before any state change

## QA_WEBHOOK_TOKEN configuration on Benmore Heroku deploy

- Status: Not configured on new app
- Impact: Feedback button silently rejects submissions (matches current prod behavior on Richard's app)
- Resolution: Retrieve from Benmore client portal admin (client.benmore.tech) when Leke has access, or ask Richard for the value from his Heroku config. Then run:
    `heroku config:set QA_WEBHOOK_TOKEN="..." --app <new-app>`
- Risk: Low — feedback button is a Benmore-internal QA tool, not a user-facing feature. Disabled state is acceptable for production.

## Audit gaps surfaced by Bryson's QA list (May 2026)

The audit-driven sweep (α/β/γ) didn't catch these three patterns. They are not bugs
in the strict sense — the code works as written — but they surface UX or
architectural issues the next-pass audit should enforce.

### 1. notify_admins() coverage on PENDING-status creation

- Surfaced by: Bryson #17 (reward redemption with requires_approval creates a
  PENDING redemption but never notifies any parent)
- Code: backend/apps/rewards/views.py:78-119 (RedemptionViewSet.create)
- Pattern violation: every backend mutation that creates a row in a PENDING /
  awaiting-approval state on a parent's behalf should call notify_admins().
  Compare to backend/apps/chores/views.py:381 which does this correctly for
  CHORE_PENDING.
- Audit checklist addition: when reviewing a new endpoint that introduces a
  PENDING-state row, verify a corresponding notify_admins() call exists in
  the same atomic block.
- Fix tracked in: PR δ-2 (Bryson cluster — notification + nav)

### 2. Tab-stack back-navigation semantics

- Surfaced by: Bryson #22 (chore detail back-nav always lands on home,
  regardless of which screen the user came from)
- Root cause: expo-router tab navigation — a route reached from a different
  tab's stack pops to the destination tab's stack root, not the source tab's
  stack. router.back() honours its own tab's history; cross-tab navigation
  doesn't survive.
- Pattern: any screen reachable from multiple entry points needs an explicit
  `?from=<path>` query param plus an onBack handler that prefers
  router.replace(from) over router.back() when from is set.
- Audit checklist addition: when a screen is referenced from two or more
  router.push call sites in different tab stacks, treat the back-nav as
  ambiguous and require explicit from-param handling.
- Fix tracked in: PR δ-2 (Bryson cluster — notification + nav)

### 3. Recurrence pattern model is over-specified

- Surfaced by: Bryson #10 (bi_weekly is redundant — Weekly + recurrence_interval=2
  expresses the same schedule)
- Code: backend/apps/chores/models.py Chore.RecurrencePattern enum +
  recurrence_interval field
- Architectural redundancy: bi_weekly carries no information that
  (weekly, interval=2) doesn't, but every instance generator, UI picker,
  and serialization step has to handle both. Daily / Weekly / Monthly /
  Custom + interval is the orthogonal axis Bryson proposed.
- Migration cost: collapsing bi_weekly into weekly + interval=2 is a
  data-only migration (no schema change beyond enum truncation). Touches
  the instance generator and frontend RecurrenceConfig component.
- Audit checklist addition: when reviewing enum-valued fields with a numeric
  interval companion, check whether any enum value duplicates
  (other_value, interval=N) semantics.
- Fix tracked in: PR δ-3 (Bryson cluster — scheduling overhaul)

## Post-sweep cleanup (May 2026)

Three follow-ups surfaced during the α-2 → β-1 → β-2 → γ → δ-1 ship
sequence on the new Heroku app `househeld-api-benmore`. Bundled here
so the next-pass author has the full context; each is a small
standalone PR.

### seed_demo should create HouseholdSubscription(status='active')

- Surfaced by: release 2 smoke test on `househeld-api-benmore` —
  every admin mutation by the demo user (bryson@demo.household) hits
  the β-2 entitlement gate and returns 402 subscription_lapsed
- Code: backend/apps/users/management/commands/seed_demo.py — after
  `Household.objects.create(...)`, append:
    `HouseholdSubscription.objects.create(
        household=household,
        status=HouseholdSubscription.Status.ACTIVE,
        current_period_end=timezone.now() + timedelta(days=365),
    )`
- Workaround until this lands: `heroku run python manage.py shell -c
  "from apps.subscriptions.models import HouseholdSubscription; from
  apps.users.models import Household; ..."` to manually flip the
  Johnson Family's subscription to ACTIVE
- Risk: only affects fresh seed_demo runs on production. Once the
  workaround flips the subscription, admin actions work normally
  until the next `seed_demo --reset`

### DEPLOY.md missing manual-push / buildpack notes

- Surfaced by: release 1 deploy failed with
  "No default language could be detected for this app" because
  `heroku apps:create --buildpack heroku/python` didn't actually
  attach the buildpack to the new app, and the monorepo's root has
  no Python markers
- DEPLOY.md should document, in the section after the apps:create
  command:
  1. `heroku buildpacks --app <app>` to confirm the buildpack is set;
     if empty, run `heroku buildpacks:set heroku/python --app <app>`
     (or the URL form `https://github.com/heroku/heroku-buildpack-python`
     if the heroku CLI's buildpack-registry DNS times out, which it
     did during the May 2026 incident window)
  2. Manual deploys from this monorepo use:
     `git subtree push --prefix=backend
       https://heroku:$(heroku auth:token)@git.heroku.com/<app>.git
       main`
  3. `app.json`'s `postdeploy` script only fires via the Deploy-button,
     Heroku Pipelines, or Review Apps — NOT on `git push`. To seed
     demo data on a manually-deployed app, run
     `heroku run python manage.py seed_demo` after the first deploy.
- Risk: deploy-time confusion for the next person on call. Three
  hour-long incidents already attributed to this gap.

### Optional: migrate to heroku-buildpack-monorepo

- Context: the subtree-push dance is necessary because the Python
  buildpack expects `requirements.txt` / `pyproject.toml` at repo
  root, and the monorepo has Django in `backend/`. Each manual
  deploy splits the backend subtree, computes a synthetic commit,
  and force-pushes it to Heroku — adds 30-60s and one extra command
  per deploy
- Alternative: add `heroku-buildpack-monorepo` ahead of
  heroku/python in the buildpack list, set `APP_BASE=backend` as a
  config var. Then `git push heroku main` deploys the normal way
  and `app.json` is read natively
- Risk if not done: more friction on every deploy, easy to forget
  the `--prefix=backend` and produce an empty-buildpack failure
  (we've now done this twice)
- Tracked for: a standalone tooling PR after the α-1 hotfix lands
