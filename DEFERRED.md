# Deferred Work

Tracks architectural debt and work items that have been intentionally deferred,
with the reasoning and resolution path for each.

## ★ Build and OTA read DIFFERENT env sources — two sources of truth, one decision needed (2026-09-09)

**The finding.** `mobile/eas.json`'s `build.production` profile has an inline
`env` block but **no `"environment"` key**. So:

| Path | Env source | Gets |
|---|---|---|
| `eas build --profile production` | the profile's **inline `env`** only | `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_ENV` |
| `eas update --environment production` | the **EAS environment store** | those two **plus** `EXPO_PUBLIC_TELEMETRY_ENABLED=false` and `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_…` |

`eas update --help` is explicit: `--environment` selects "the server-side
defined EAS environment variables during command execution."

**Proven at the artifact level**, not inferred. In the 1.0.14 / vc5 AAB's
`base/assets/index.android.bundle`: `househeld-prod-api` ×1 (inline, present)
while `EXPO_PUBLIC_TELEMETRY_ENABLED` ×0 and `pk_test` ×0 — despite both being
set in the EAS `production` environment.

★ **Which builds this affected: all of them.** Every iOS binary from 1.0.5
through **1.0.14** was cut with `--profile production`, so none received the EAS
store. The two `simulator`-profile builds (6.9" screenshots) *did* — that
profile is the only one carrying `"environment": "production"`, and it also
re-declares `EXPO_PUBLIC_TELEMETRY_ENABLED` inline, which reads like someone hit
this once and patched it locally without generalising.

★ **What was wrongly inferred from the store.** Any pre-flight of the form
"telemetry is off, verified via `eas env:list`" was reading a store that the
build profile does not consume. **The conclusion still holds, for two better
reasons**: `telemetryEnabled()` in `src/services/telemetry.ts` ends
`return flagged && hasRealDsn && false` — a deliberate hardcoded `&& false` with
no SDK linked — and the artifact contains zero `ingest.sentry.io`, zero
`o4511433964191744`, and no Sentry native library. The method was wrong; the
answer was right. Same correction applies to the note in
`project_android_fcm_readiness` that the client-side Sentry tripwire is
"disarmed because `EXPO_PUBLIC_TELEMETRY_ENABLED=false`" — it is disarmed
because the flag is *absent* and the function returns `false` unconditionally.

★ **The Stripe key inverts the risk of the obvious fix.** The store holds
`EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_…`. Today that is inert twice over:
it never reaches a binary, and the client never reads it (Path A has the backend
create the Checkout session — `grep` of `mobile/src` + `mobile/app` is empty).
**Adding `"environment": "production"` would start injecting a test-mode Stripe
key into every production binary.** Still functionally inert, but it is exactly
the "silent test-mode trap for the next payment sheet" already on record.

**★ Decision: add `"environment": "production"` AND delete the inline `env`
block, so the EAS store is the single source for both paths — but NOT before the
store's Stripe key is resolved.**

Why not the other direction: dropping the store's variables would leave
`eas update` with **no env source at all**, so the next OTA would ship a bundle
with no `EXPO_PUBLIC_API_URL` and break the app for everyone on the production
channel. The store is load-bearing for OTA; the inline block is load-bearing for
builds; only converging on the store satisfies both.

Preconditions before flipping, in order:
1. Resolve `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` in the EAS `production`
   environment — correct it to the live key or delete it (it is unread today).
2. Confirm the store defines everything the build needs — it already carries
   `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_ENV` with the same values as inline.
3. Flip `production` (and `preview`, same shape); drop `simulator`'s now-redundant
   inline `EXPO_PUBLIC_TELEMETRY_ENABLED`.
4. Cut a build and **verify the bundle**, since this changes build inputs — do not
   assume. `eas env:list` is not the check; the artifact is.

★ **And the reverse footgun, live right now:** because builds ignore the store,
`EXPO_PUBLIC_API_URL` there looks unused. Deleting it would silently break the
next OTA and nothing in the repo would catch it.

## ★ `fastlane supply` is configured to upload store-listing content, and only an absent directory stops it (2026-09-09)

From the first Play submission's log, the args EAS passes to `fastlane supply`:

```
skip_upload_metadata     false
skip_upload_images       false
skip_upload_screenshots  false
skip_upload_changelogs   false
sync_image_upload        false
```

All four `skip_*` flags are **false**, i.e. "do upload these". Nothing was
uploaded on the 1.0.14 submission only because **no `fastlane/metadata`
directory exists** in the repo. The moment anyone adds one — for a screenshot
pipeline, a changelog automation, or by copying a fastlane example — every
`eas submit` will start silently pushing store-listing content, screenshots and
changelogs to the live Play listing.

Not deferred work so much as a tripwire: if a `fastlane/` directory ever appears
under `mobile/`, set the `skip_upload_*` flags explicitly in
`eas.json`'s `submit.production.android` before the next submit. Also worth
knowing from the same log: `track_promote_release_status: completed` and
`deactivate_on_promote: true` apply when promoting off the internal track.

## ★ Android `blockedPermissions` — the full note, moved out of app.json (2026-09-09)

Moved here from `app.json`'s `expo.android.//blockedPermissions`, which was
**1307 characters and shipped verbatim** inside `base/assets/app.config` in
every binary on both platforms (Expo embeds the resolved config; verified in the
1.0.14 AAB). `app.json` keeps a 90-character pointer.

> Trims the merged manifest from 30 permissions to 11. Every entry below arrives
> from a transitive Maven AAR, not from our code, and has no feature behind it.
> READ_APP_BADGE + the 15 OEM launcher permissions come from ShortcutBadger (via
> expo-notifications); BIND_GET_INSTALL_REFERRER_SERVICE from installreferrer (via
> expo-application, itself a dependency of expo-notifications); USE_BIOMETRIC and
> USE_FINGERPRINT from androidx.biometric (via expo-secure-store).
>
> **★ LATENT TRAP — READ BEFORE ENABLING BADGE COUNTS.**
> Blocking the badge permissions is safe ONLY because nothing sets a badge today:
> `app/_layout.tsx` sets `shouldSetBadge: false`, `setBadgeCountAsync` has no callers,
> and the backend never puts a badge field in a PushMessage. If you enable badge
> counts, expo-notifications calls `ShortcutBadger.applyCountOrThrow`, and
> BadgeHelper only catches `ShortcutBadgeException` — a missing OEM permission may
> surface as an uncaught `SecurityException` instead. So enabling badges means
> UNBLOCKING these first, or the crash will look unrelated to this list.
>
> There is no wildcard — each permission must be listed individually. Verify any
> change by dumping the manifest from a fresh AAB, not from prebuild output.

Confirmed still true on the 1.0.14 / vc5 AAB: exactly 11 `uses-permission`
entries, `SYSTEM_ALERT_WINDOW` and `RECORD_AUDIO` both absent.

## ★ `mobile/eas.json` cannot carry comments in ANY form, and nothing validates it in CI (2026-09-08)

Not deferred work — a constraint that cost a broken `develop` and is invisible
until you trip it. Recorded because the obvious next attempt is the one that
already failed.

**Both commenting styles are blocked, by different validators:**

| Style | Blocked by | Message |
|---|---|---|
| `"//": "…"` object **keys** | the EAS schema, at `eas build` | `eas.json is not valid. - "submit.production.android.//" is not allowed` |
| `// …` **line** comments | `check-json` in pre-commit (strict JSON) | commit aborted |

The eas-cli parser itself *does* accept JSONC — line comments got past
`eas config` **and** a real queued build — so it is `check-json` alone that
rejects them. The two are mutually exclusive, so **eas.json stays
comment-free** and its reasoning lives here instead.

★ **`app.json` is different, and the difference is not "Expo is more relaxed".**
`"//"` keys are legal there because Expo ignores unknown config keys — but Expo
also **embeds the RESOLVED config into the app**. Verified with
`eas config --platform android --profile production`, which shows a `"//version"`
key present in the output that ships. Short marker comments are fine; a
paragraph of reasoning is 600 bytes inside the artifact's manifest, so keep
prose out of `app.json` too.

★ **CI does not catch either problem.** `mobile-checks.yml` runs
lint-and-typecheck and jest; nothing parses `eas.json` against the EAS schema.
PR #711 merged green and left `develop` unable to run `eas build` at all — the
failure only surfaced when a build was attempted. **Cheap fix available, not yet
done:** add `npx eas-cli config --platform android --profile production` (or
`eas build --dry-run` if that ever exists) as a step to the existing mobile CI
job — it exits non-zero on an invalid `eas.json` and needs no credentials for
the config read. A step, not a job, for the same Actions-budget reason as the
serial-pytest step.

**Why this mattered here:** the current `submit.production.android` block
(`track: internal`, `releaseStatus: draft`) is exactly the sort of value that
wants an explanatory comment — it is a deliberate safety setting on a store
upload — and there is nowhere legal to put one. If you change it, come here.

## ★ Android link-out — built, merged, and NEVER RUN ON A DEVICE (2026-09-20)

`#751` merged the Android client: `src/services/playLinkOut.ts`,
`PlayLinkOutFallbackDialog`, the fallback copy, and the platform branch in
`externalCheckout.ts`. 1261 tests, all green. **None of it has executed on an
Android device, not one line.**

★ **CORRECTION — there is NO approval step, and it IS testable today.** An
earlier draft of this entry claimed the enrolment was awaiting Google approval
and the happy path was therefore untestable. That was an inference and it was
wrong. Google's own text: enrolment can be changed "through your Play Console
settings. Any updates will be effective immediately." The approval/review that
IS documented — "up to 7 days or longer" — applies to **registering external
APPS for app-download links**, which we do not use. Two things misled the
inference, and both are worth recognising next time: the panel's "**Once**
external content links are enabled" is conditional phrasing about the steps
that follow, not a pending state; and the "this app **isn't yet approved**"
banner sits in the adjacent **external offers (EEA)** section, a different
programme with its own approval concept. Enrolment is DONE: US is saved under
Countries / regions.

★ **How to actually device-gate it — no production binary required.** License
testers can test on apps that are not yet published, provided the app has been
uploaded to a test track at least once, and our **internal testing track has
been live since 1.0.14**. `eas.json` is already `track: "internal"`. So:
build → upload to internal testing → install via Play on a license-tester
device (US account; the programme is US-only) → call
`isBillingProgramAvailableAndroid('external-content-link')`. That single call is
both the device gate AND the most direct read of our enrolment state — the
Console shows the saved row but no live status, and `androidpublisher` v3
exposes no billing-program status endpoint.

★ Interpreting the result: `isAvailable: true` means the whole chain is live and
the happy path can be walked. `isAvailable: false` means something is genuinely
wrong (not "pending") — check the tester account's country, that the app was
installed **from Play** rather than sideloaded, and Play Billing ≥ 8.2.1 in the
build. ★ Do not read "the fallback dialog appeared" as a passing gate — that is
the failure branch working correctly, which is a different test.

★ **THE ONE UNVERIFIED CALL SHAPE — check this first when device-gating.**
`launchExternalLinkAndroid` is called **without** `externalTransactionToken`.
Reasoning: openiap 3.5.1 documents that field as "for a developer-rendered
**Billing Choice** external-link flow", and under external content links the
token's destination is our own backend (`POST /subscriptions/android-link-token/`),
which reports it to Play's `externaltransactions` API server-side. The field is
optional and the native wrapper passes it through as nullable, so including it
would also "work" silently. **This is reasoning, not observation.** If
attribution turns out to be missing after a real Android purchase, this is the
first thing to suspect — not the backend gate, which is probe-verified.

★ **Held until the device gate passes — NOT until "approval":** the `eas.json`
switch from `track: "internal"` to `"production"`, and the production release
notes (`whatsnew/whatsnew-en-US`, required for production but not for internal
testing). Neither is needed to device-gate, since that runs on the internal
track we already have. The reason to hold them is simply that a production
release triggers the app's **first full Google review**, covering the app name —
the internal-testing track has never had one — and there is no sense spending
that review on a binary whose main new path has not been walked once.

Other device-gate items, all untested: Play renders its own **Family Link**
screen for supervised accounts on `launch-in-external-browser-or-app` and we are
child-directed; and the **web-pay return loop** (setup draft is device-local,
`docs/sweeps/ANDROID_CONSUMPTION_ONLY_SCOPE.md`) becomes the mainline Android
path — traced in code, never reproduced.

Not blocking Android: the **branded domain**. `app.househeld.app` is registered
on the Vercel project but its GoDaddy CNAME is not in place, so the fallback
copy still names `househeld-web.vercel.app`. The copy derives its host from
`WEB_APP_SUBSCRIPTION_URL`, so the swap stays two constants plus an OTA, then
`PAYMENT_WEBSITE_URL` on Heroku — **in that order; env first breaks payments.**

## ★ Play `externaltransactions` reporting — what is left after the HTTP client (2026-09-18)

Phase 1 (models, endpoint, gate, routing, outbox, tests) and phase 2 (the HTTP
client) are both built. What remains is one build item and two operational ones.

**1. ★ CORRECTED — `report_external_transactions` IS scheduled.** This entry
previously said "needs a Heroku Scheduler entry — but NOT yet". That is stale
and was wrong as of 2026-09-14, when all ten jobs were verified against the
expected-cadence table; this command runs daily. Heroku Scheduler has no API
(probed three ways), so that verification note is the only record the entry
exists — **check the dashboard before "re-adding" it.** The reason it matters is
unchanged: without it the outbox never drains and **no transaction is ever
reported to Google**, the same failure mode as `settle_xp_periods` (nobody
levels), `poll_push_receipts`, and `sweep_missed_yesterday`. Heartbeat env var
`HEALTHCHECK_URL_REPORT_EXTERNAL_TRANSACTIONS` is wired but, like all eight
`HEALTHCHECK_URL_*` vars, still unset on prod — so the heartbeat is inert and
nothing catches a job that stops running.

**2. ★ DONE — the Play API client.** `apps/subscriptions/play_client.py`:
service-account token minting via `google-auth`, an access-token cache (one
`Credentials` object, lock-guarded), explicit connect/read/write/pool timeouts,
and the HTTP-status → `retryable` taxonomy. The seam held — wiring it changed
`reporting.py` by two lines and touched neither the outbox, the gate, nor their
tests. Three classification decisions worth not re-deriving: **409 ALREADY_EXISTS
is success** (our ids are uuid4, so a 409 on our own id means an earlier attempt
landed and we missed the response — the timeout-then-retry case); **403 splits on
the error `reason`**, because Google returns 403 for BOTH a missing Play Console
grant (terminal) and quota exhaustion (retryable), distinguishable only in the
body; and **unknown 4xx is terminal** while the unknown tail is retryable.

**★ Still owed on it: the credential itself.** `PLAY_REPORTING_SERVICE_ACCOUNT_JSON`
is unset everywhere, so the client reports itself unconfigured and rows stay
`pending` without burning attempts. The key belongs on **Heroku only, never
EAS** — the three Play service accounts are separate precisely so that an Expo
compromise (which necessarily holds the FCM and `eas submit` keys) cannot file
financial reports against our listing.

★ **The Play Console grant IS in place — verified 2026-09-18.** The account is
`househeld-play-reporting@househeld-fedf6.iam.gserviceaccount.com`, and it holds
exactly four **app-level** permissions on `com.benmore.househeld`, with no
account-level permissions at all: *View app information*, *View app quality
information*, **View financial data**, and **Manage orders and subscriptions**.
That is the correct least-privilege shape — no Admin, no release rights, no
store presence. ★ But "plausible" is not "proven": Google does not document
which Console permission maps to `externaltransactions`, so the grant being
right is an inference. The probe is still the only empirical proof.

★ Note for the three-key separation: the reporting SA lives in the SAME GCP
project as FCM (`househeld-fedf6`). The separation that matters is per-KEY and
holds — the reporting key never goes to EAS — but a project-level compromise
would reach both, so the projects are not an additional boundary.

What is actually missing is the key. Mint one for that SA, set
`PLAY_REPORTING_SERVICE_ACCOUNT_JSON` on Heroku, then run
`heroku run python manage.py probe_play_reporting --app househeld-prod-api` —
read-only, calls `get` and never `create`, and the status code is the whole
diagnostic: **404 = credential and grant both good**, 403 = grant wrong after
all, 401 = bad key or clock skew.

**3. ★ The refund path — the mapping, not the columns.** `stripe_charge_id` and
`refunded_micros` exist and `Kind.REFUND` is reserved; nothing populates them.
What is needed before writing it:

- a **real `charge.refunded` payload from our own account**, to settle whether
  `charge.invoice` is populated on our API versions (code pinned
  `2026-01-28.clover`, live endpoint `2026-04-22.dahlia`) or whether it takes a
  `payment_intent` → invoice hop. This is the single highest-risk unknown in the
  whole piece;
- note that `_resolve_household` resolves a charge via the `stripe_customer_id`
  fallback (charges carry no `household_id` metadata) and `_log_event` at the
  `charge.refunded` branch records **neither** invoice nor charge id — so there
  is nothing to join on today;
- `amount_refunded` is **cumulative**, so a second partial refund must be diffed
  against `refunded_micros` or it double-counts;
- Play wants the refund against the **specific recurrence's**
  `externalTransactionId`, so the mapping must land on one report row, not a
  household.

**Also settled and worth not re-litigating: cancellations are NOT reportable.**
The `externaltransactions` API has no cancel method — only create, get, and
refund — `TRANSACTION_CANCELED` is output-only, and a cancellation moves no
money. A cancelled subscription simply stops generating renewal reports. Do not
build a cancellation report.

## ★ `--reuse-db` silently serves a stale schema — it cost a false diagnosis, and xdist separately hides real binding bugs (2026-09-08)

★ **This entry supersedes and CORRECTS the version of it that shipped in #707,
which claimed "the backend test suite has 58 pre-existing serial-only failures
and xdist is concealing them." That claim was wrong.** Both halves of the
correction are worth keeping, because one is a footgun and the other is a real
gap.

### The false diagnosis, and what actually caused it

`pytest -q` passed 1315/1315 while `pytest -n0` failed **58**, in a stable,
reproducible set. That looked exactly like xdist masking order-dependent
failures. It was not. Two checks settled it:

1. **Every one of the 58 also failed in ISOLATION at `-n0`** (one file at a
   time). Order-dependence cannot survive that — a test that fails alone is not
   being polluted by a neighbour.
2. The actual error was a **schema** error, not an assertion:
   `psycopg2.errors.UndefinedColumn: column xp_transactions.period_start does
   not exist`. `period_start` was added by the XP engine (#659).

**Root cause: `--reuse-db` in `addopts`, plus how xdist names databases.**
xdist runs each worker against `test_<db>_gw0…gwN`; `-n0` runs against
`test_<db>`. The `_gw*` databases were recreated after #659; the plain
`test_<db>` was created before it and then never used again, because the default
`addopts` always fans out. It froze in time.

★ **And the specific reason it froze half-updated is worth knowing.** With
`--reuse-db` + `--nomigrations`, Django's `create_test_db(keepdb=True)` runs
`run_syncdb`, which **creates missing tables but never ALTERS existing ones.**
So a stale reused DB silently picks up whole new models (the two Play reporting
tables appeared fine, which is why the new tests passed) while **any new column
on an existing table stays missing forever.** That asymmetry is what made the
failure look selective and behavioural rather than structural.

`pytest -n0 --create-db` → **1315 passed**. There were never 58 broken tests.

**CI was never exposed.** `backend-checks.yml` provisions a `postgres:16`
service container per run, so the test database never pre-exists and
`--reuse-db` always falls through to a create. This was one developer machine.

**★ Resolution path — remove `--reuse-db` from `addopts`.** Measured cost of
always creating: parallel 14.1s → 18.6s, serial 9.5s → 11.7s. Two to five
seconds, against a footgun that produced a confident, plausible, entirely wrong
diagnosis and put it in this file. If the speed is wanted, the alternative is a
documented rule — **run `--create-db` after any model change** — but a rule that
must be remembered is weaker than a default that cannot bite. Until it is
removed: a schema-shaped test failure (`UndefinedColumn`, `UndefinedTable`) means
**run `--create-db` before believing anything else.**

### The separate, REAL gap: xdist does hide order-dependent binding bugs

This part of the original entry stands, and was re-proved on a clean database so
it cannot be confused with the stale-DB artefact.

The drain command originally imported the Play-client seam by name
(`from apps.subscriptions.reporting import get_play_reporting_client`), giving it
a second binding that `patch.object(reporting, …)` could not reach. But
`call_command` imports a command module **lazily**, so whether the patch appeared
to work depended on whether that first import happened inside a patched block.

Re-introducing that exact shape on a freshly created database:

| Mode | Result |
|---|---|
| `pytest <file>` (parallel — the CI gate) | **2 failed**, 14 passed |
| `pytest <file> -n0` (serial) | **6 failed**, 10 passed |

**xdist conceals 4 of the 6 real failures**, including
`test_drains_pending_rows_when_configured` — which passes parallel and fails
serially. So parallelism genuinely hides most of a real bug's signal, just not
all of it.

Two things follow:

- **A structural guard beats a behavioural one for this class.**
  `test_seam_has_exactly_one_binding` asserts
  `not hasattr(cmd, "get_play_reporting_client")` and fails in **both** modes,
  which is why it was written that way. Behavioural tests of a patched seam are
  mode-sensitive by construction.
- **Add a serial step, not a serial job.** The Actions budget is exhausted
  (`project_actions_minutes_cut`), and a second job is not needed: the serial
  run is *faster* than the parallel one on this suite (~10s vs ~14s, no worker
  startup). A second `uv run pytest -n0 --no-cov` step inside the existing
  backend test job costs ~10s of an already-running runner and closes the gap.

**Verified state as of 2026-09-08:** on a freshly created DB, both
`pytest -q` and `pytest -q -n0` pass **1315/1315**. No test in the suite depends
on parallelism — including every money-path and Play-reporting test.
Related: `project_test_timezone_robustness` (a genuinely separate issue — 14
tests that fail in timezones west of UTC).

## ★ The two-Heroku-release gap has narrowed from 9s to 1s — flag the next release carrying a migration (2026-09-08)

`househeld-prod-api` has two independent deploy mechanisms and **both run the
release phase** (`backend/Procfile`: `migrate` + `sync_subscription_plans`) —
it is a property of the app, not of the trigger:

| Release author | Mechanism | Fires |
|---|---|---|
| `paul@benmore.tech` | Heroku **native** GitHub integration | every push to `main` |
| `richard@benmore.tech` | our `deploy-backend.yml` | only when `backend/**` changed |

So two releases for one SHA still reliably means "this release contained
`backend/**`". That signal is intact.

> ★ **SUPERSEDED 2026-09-14** — `deploy-backend.yml` is retired, so the
> `richard@` row no longer exists and **the release-count signal is dead**: every
> release now produces exactly one Heroku release regardless of paths. See the
> ✅ RESOLVED section at the end of this entry. Kept for the historical reading
> of releases v355–v401.

**What changed is the spacing**, measured across today's two releases:

| SHA | Releases | Gap | First |
|---|---|---|---|
| `dea2048c` (earlier, on record) | v367 / v368 | **9 s** | — |
| `8d88dc04` (#701) | v393 / v394 | **1 s** | `richard@` |
| `8a0485a4` (#703) | v395 / v396 | **1 s** | `paul@` |

★ **Two things to carry forward.** The concurrent-migration window is now
~1 second, not ~9. And **the order is not deterministic** — `richard@` won the
first race today, `paul@` the second — so "whichever release applies the
migration" is genuinely a coin flip, not a stable behaviour to reason about.

Both phases were no-ops on these two releases (`No migrations to apply.`, then
`2 plan(s) synced.` on each), so nothing was at risk. On `dea2048c` the 9-second
gap was enough for v367 to apply `gamification.0003` and v368 to find nothing —
that separation was luck, and there is now less of it.

Two mechanisms entering `migrate` within a second of each other can both see an
unapplied migration; Django takes no lock across the whole `migrate` run, so the
protection is per-statement, not per-plan.

### ★ CORRECTION (2026-09-08, #707): the prescribed mitigation was a guaranteed false pass

This entry previously said the safe shape was
`heroku run python manage.py migrate` **before** merging the release PR. **That
does not work, and it fails in the worst possible way — by printing a success
message.**

`heroku run` starts a one-off dyno from the **current release's slug**. Before
the release PR merges, that slug predates the migration, so the migration file
is not in it. Verified on v398 (`932543d3`) while releasing #706:

```
$ heroku run "python manage.py showmigrations subscriptions" --app househeld-prod-api
 [X] 0001_initial
 [X] 0002_unique_stripe_ids
 [X] 0003_scheduled_plan_change        ← 0004 absent from the slug
```

So the command reports `No migrations to apply.`, reads exactly like the intended
outcome, and leaves **both** release phases to race on the migration anyway.
Same family as every other vacuous pass in this repo: the check ran, the check
passed, the check was measuring nothing.

### ★ The shape that DOES work — used successfully on #707

Deploy the release tree to Heroku manually **first**. That is one release, so its
release phase applies the migration with no competing mechanism. Then merge, and
both auto-deploy phases find nothing.

```bash
# 1. Feature PR is merged to develop; release PR is open but NOT merged.
git fetch origin
git push heroku origin/develop:main          # → ONE release, applies the migration

# 2. Confirm from the release output, then INDEPENDENTLY:
heroku releases:output vNNN --app househeld-prod-api   # "Applying …0004… OK"
heroku run "python manage.py showmigrations subscriptions" --app househeld-prod-api
#   → [X] 0004_…    ← verify here, not from the deploy log alone

# 3. Merge the release PR. Both phases must log "No migrations to apply."
heroku releases:output vNNN+1 --app househeld-prod-api
heroku releases:output vNNN+2 --app househeld-prod-api
```

Measured on #707: v399 (manual push, `Applying subscriptions.0004… OK`), then
**v400 `richard@` 18:33:20Z** and **v401 `paul@` 18:33:21Z** — a **1-second** gap,
`richard@` winning — and **both** logged `No migrations to apply.` Confirmed.

Costs of this shape, both acceptable but worth stating: it makes **three**
releases for one change instead of two (so the "two releases = `backend/**`
changed" signal reads as three on a migration release), and prod runs the new
code for the few minutes between the manual push and the merge. The tree is
identical, and this is the manual-deploy fallback DEPLOY.md already documents.

★ Note when grepping the deploy log for confirmation: the line is
`Applying subscriptions.0004_play_external_transaction_reporting... OK`, which
contains **no** substring `migrat`. A `grep -i migrat` over the push output
silently drops it — hit that during #707. Grep for `Applying` or read
`heroku releases:output` whole.

### ✅ RESOLVED (2026-09-14) — `deploy-backend.yml` retired; one mechanism now

Everything above this heading is **history**. The manual-push workaround was a
per-release workaround, not a fix; the fix was to have only one deploy mechanism.

`deploy-backend.yml` is **deleted**. `househeld-prod-api` now deploys solely via
Heroku's **native** GitHub auto-deploy (`paul@`, every push to `main`). Done as
its own PR, deliberately *before* the next migration-carrying release (the Apple
IAP `provider` column), because changing deploy topology on the same release that
carries a migration is two changes at once.

**Why it was safe:** the native trigger is a strict **superset** — it fires on
every `main` push, while the workflow was path-filtered to `backend/**`. Proven by
`cc07b81b`/v366, the docs-only release the workflow correctly skipped and Heroku
deployed anyway. The release phase (`migrate` + `sync_subscription_plans`) is a
property of the app's `Procfile`, not of the trigger, so it still runs.

**What this changes for migrations:** a migration-carrying release now has exactly
**one** release phase to apply it. The `git push heroku origin/develop:main`
shape above is still available and still useful if you want the migration applied
and verified *before* the release PR merges — but it is now an **option**, not a
required workaround.

★ **What it cost — three things, recorded so nobody re-derives them:**

1. **The release-count signal is dead.** "Two releases = the release contained
   `backend/**`" held only while both mechanisms existed. Every release is now
   one release. Any check or doc reading release count is invalid.
2. **Deploy-failure visibility dropped a tier** — from a red ✗ in the Actions tab
   to a GitHub **Deployments**-tab status that nobody watches. Not fixed here. If
   it matters, the cheap fix is a Heroku app webhook on `api:release` → email or
   Slack.
3. **Single-mechanism bus factor.** The survivor is a GitHub OAuth authorization
   under one account. If it is revoked, **auto-deploy stops silently** with no
   backup mechanism. `HEROKU_API_KEY` is now unused by any workflow and should be
   revoked from repo secrets (console step).

★ **`wait_for_ci` was considered and deliberately left at `false`.** It would
replace nothing — `deploy-backend.yml` had no `needs:` on any CI job, so it never
gated either. Worse, `backend-checks.yml` and `mobile-checks.yml` have **no
`push:` trigger at all**; the only workflow running on a `main` push is Secrets
Scan. So `wait_for_ci: true` would gate production on the **secrets scan alone**
while reading like full CI coverage, and would stall the deploy outright on any
commit reporting no status. The real gate is CI on the PR, before the merge.

## ★ Chore double-credit now has ONE database backstop, not two — the documented model is wrong (2026-09-08)

Not a defect and nothing to build. A **recorded invariant change**, because the
model written down in several places no longer matches the code, and the next
person to touch the reward economy will otherwise rely on the old one.

**What the docs say.** Two partial-unique constraints protect a chore
instance from being credited twice:

| Constraint | Where | Guards |
|---|---|---|
| `unique_chore_reward_credit_per_instance` | `apps/allowance/models.py:153-158` — `PointTransaction`, partial unique on `reference_id` where `type="chore_reward"` | spendable **POINTS** |
| `unique_chore_xp_credit_per_instance` | `apps/gamification/models.py:136-140` — `XPTransaction`, partial unique on `reference_id` where `source="chore"` | **XP** |

Stated as a pair in `apps/gamification/models.py:114-125` ("mirrors
PointTransaction's…"), in `_credit_completion`'s docstring
(`apps/chores/views.py:147-157`, "the PR-INTEGRITY unique **constraints**"),
and twice in `docs/sweeps/DATA_INTEGRITY_SWEEP.md` (lines 151, 255 — historical
recon, correct when written, left as-is).

**What is actually true since the XP engine (#659).** Per-completion XP is
**always 0** — XP is awarded proportionally at period close by
`gamification.period_award.settle_period`. And `award_for_chore_completion`
skips the ledger row entirely for a zero award
(`apps/gamification/services.py:55-71`, the `if xp_amount:` guard at line 64), for good independent
reasons (0-amount rows would pollute the leaderboard's windowed aggregate).

★ **No XPTransaction row is written on any chore-credit path, so the XP
constraint can never fire for chore credit.** It is not gone and not wrong —
it still guards the `source="chore"` shape if anything ever writes one again —
it simply no longer participates. `unique_chore_reward_credit_per_instance` is
now the **sole** database backstop for chore double-credit.

**Why it matters.** It is *sufficient*: points are the only value moving on
that path, and the layering above it is intact — status guard
(`views.py:1076-1088`), `select_for_update` row lock (`views.py:1075`), and the
`F()` balance bump sharing a savepoint with the `PointTransaction` insert so a
constraint hit rolls the balance back with it. But there is **no second layer
behind it any more**. Concretely:

- Removing, renaming, or narrowing `unique_chore_reward_credit_per_instance`
  drops chore credit to **code guards only**. Previously the XP constraint
  would have caught the same double-insert; today nothing does.
- The same applies to the `reference_id`/`type` values feeding it — a path that
  credits chore points under a *different* `PointTransaction.type`, or with
  `reference_id` unset, silently sits outside the constraint's `condition`.
- Anything relying on "two constraints" for defence-in-depth (e.g. the
  `redo`-reopen residue in DATA_INTEGRITY_SWEEP Issue #7, whose blast-radius
  note cites both) has one.

**No action required.** Re-read this before touching `PointTransaction`
constraints, `_credit_completion`, or `award_for_chore_completion`'s zero-award
guard. If XP ever becomes per-completion again, the pair is restored
automatically — no migration needed.

## ★ The web app is now a money surface, but its auth storage is documented dev-only (2026-09-07)

The Apple 3.1.1 fix removed the in-app plan-change controls and points parents at
the Expo **web build** to manage a subscription
(`WEB_APP_SUBSCRIPTION_URL` in `mobile/src/utils/externalCheckout.ts`). That was
the right compliance call — the browser hits the same tested `switch-plan` /
`resume` endpoints, so there is zero money-path behaviour change — but it turns a
path that was incidental into one we actively drive traffic to.

**The exposure.** On web, `expo-secure-store` has no implementation, so both
`mobile/src/services/api.ts` (lines 26-52) and
`mobile/src/services/adminToken.ts` (lines 4-40) fall back to `localStorage`.
Their own comments say it plainly: *"web storage is NOT secure at rest — this is
a dev-convenience only, production web clients should use httpOnly cookies via a
reverse proxy."* What is stored there is the JWT **access + refresh pair** and
the **master-PIN-derived admin token** (30-min TTL). An XSS on that origin
yields both, on a COPPA app, for an account that can read every child profile.

This is not a new defect — the $1 signup already runs on the web build — but we
are now creating the traffic, which changes the risk from latent to operational.

**Resolution path:** httpOnly, `Secure`, `SameSite=Lax` cookies issued by the
backend for the web client, with the Expo web build reading no token from JS at
all. That needs a same-site origin (or a reverse proxy) for the cookie to be
sent, which is why it pairs with the item below.

**★ Do these two together.** The branded-subdomain work
(`project_branded_bounce_domain`) has to touch the same URL constants and the
same origin, and doing the cookie migration on `househeld-web.vercel.app` and
then moving the origin would mean redoing the cookie/CORS/CSRF configuration
twice. Sequence: pick the subdomain → move the web build there → then migrate
web auth to httpOnly cookies on that origin.

Related: the manage-subscription link currently ships pointing at
`househeld-web.vercel.app`, which is also the Path A bounce host. Accepted for
this resubmission (a fourth Apple rejection costs more than a scruffy hostname);
swapping it is one line in `externalCheckout.ts` plus an OTA.

## Two COPPA parent rights exist only by email — Export Data and Consent History have no UI (2026-09-03)

`/parent-rights/` used to tell parents to use **Settings → Child Profiles → Export
Data** and **… → Consent History**. Neither screen exists. #693 corrected the page to
route both rights to `privacy@househeld.app`, which is honest but is not where this
should end: a COPPA right a parent can only exercise by writing an email is a right
with a support ticket in front of it.

**Everything except the screens is already built.** This is UI-only work:

| Layer | Export Data | Consent History |
|---|---|---|
| Endpoint | `compliance/profiles/<id>/data-export/` (`ProfileDataExportView`) | `compliance/audit-log/` (`ConsentAuditEntryViewSet`) |
| Service wrapper | `exportProfileData()` | `listAuditEntries()` |
| Types | `DataExportResponse` | `AuditEntry` |
| Screen | **missing** | **missing** |

Both wrappers are in `mobile/src/services/compliance.ts` and both are **dead code today**
— nothing in `mobile/app/` calls either. That is also why they are easy to miss: a grep
for the function names finds them and looks like proof the feature exists.

**Why it was not built alongside #693:** that PR's scope was the Play Data safety page
plus the accuracy fixes it exposed. Adding two screens would have turned a
backend-only, no-migration release into a mobile release with its own device gate.

**Resolution path:**
- Export Data — a row on the child's profile screen that calls `exportProfileData` and
  hands the JSON to the OS share sheet. Note `DataExportRequest.payload` is cleared and
  the row marked `EXPIRED` once `expires_at` passes (`purge_old_data`), so the UI must
  handle an expired request rather than assume the payload is there.
- Consent History — a read-only list of `AuditEntry` for one child. The log is
  append-only and immutable, so this is display-only, no mutations.
- ★ When either ships, update `landing/parent_rights.html` **in the same PR** to add the
  "In the app:" line back. `apps/landing/tests/test_legal_pages.py` has a per-section
  test asserting these two sections claim no in-app step — it will fail until the page
  is updated, which is the intended coupling, not an obstacle.
- Tier 2 (reads existing authed endpoints, no new sensitive surface), but it is COPPA
  parent-rights UI, so Leke device-verifies.

## `SubscriptionTrialCancel.test.tsx` is flaky under full-suite parallelism (2026-09-03)

`__tests__/screens/SubscriptionTrialCancel.test.tsx` → "criterion 1: a trialing
subscriber sees Cancel and it routes through the existing cancel service" fails
intermittently — roughly **2 of 5 full-suite runs**, and **0 of 10 runs in isolation**.
So it is not a bad assertion in the test itself; it is a cross-suite interaction under
jest's parallel workers. The same runs print *"A worker process has failed to exit
gracefully… tests leaking due to improper teardown"*, which points at a leaked timer or
un-awaited promise in a sibling suite rather than in this file.

Found while releasing #692; **not caused by it** — that branch touched six unrelated
files and this test file was byte-identical to `develop`.

**How to triage a failure here** (the same discipline as the forced-PIN flake): run the
file alone first. Green in isolation + red in the full suite means the flake, not your
change. `gh run rerun --failed` is the CI equivalent — but do not make that reflexive,
because it also hides a real regression.

**Resolution path:** run the suite with `--detectOpenHandles` to find the leaking
sibling, and fix the teardown there rather than adding retries or `--runInBand` to CI,
which would mask the class instead of removing it.

## All 10 KeyboardAvoidingView sites are no-ops on Android — permanently (2026-09-03)

Every `KeyboardAvoidingView` in the app passes the identical
`behavior={Platform.OS === 'ios' ? 'padding' : undefined}`. With `behavior`
undefined the component is a plain `View`, so there is **zero JS-side keyboard
avoidance on Android app-wide**:

`app/(auth)/login.tsx:94` · `app/(auth)/create-profile.tsx:120` ·
`app/(setup)/account.tsx:174` · `app/(setup)/allowance.tsx:213` ·
`app/(app)/profile/edit.tsx:241` · `app/(admin)/approvals/index.tsx:678,947` ·
`src/components/ui/Modal.tsx:62` ·
`src/components/setup/SetupChoreEditor.tsx:489` ·
`src/components/setup/SetupRewardEditor.tsx:313`

That was survivable while `adjustResize` shrank the window. It no longer does.

**★ This is permanent, which is the whole reason the entry exists.** Edge-to-edge
is not something we chose and not something we can unmake:

- `@expo/prebuild-config/.../withEdgeToEdge.js:56` —
  `const edgeToEdgeEnabled = raw_edgeToEdgeEnabled !== false`. On by default; we
  never set `android.edgeToEdgeEnabled`.
- Expo's own warning string in that same file: *"`edgeToEdgeEnabled` field is
  explicitly set to false in the project app config. In Android 16+
  (targetSdkVersion 36) it is no longer be possible to disable edge-to-edge."*
  We target 36 (`expo-modules-core/android/ExpoModulesCorePlugin.gradle:69`),
  and the merged manifest of shipped APK `019e9ebb` confirms
  `targetSdk: 36`, `windowSoftInputMode: 0x10 (adjustResize)`.

So under edge-to-edge the window is laid out ignoring system insets, the IME
simply overlaps content, and every site above stays a no-op **indefinitely**.
This is not a bug that ages out with an OS release — it is the new baseline.

**Already fixed, deliberately narrowly:** `app/(auth)/login.tsx` only, via
`src/hooks/useKeyboardHeight.ts` + an Android-only bottom inset. Login was the
one *barrier* case: its `scrollContent` is `{ flexGrow: 1, justifyContent:
'center' }`, so with content shorter than the viewport the container is sized to
exactly the viewport and the ScrollView cannot scroll at all — no escape hatch.
The other nine sites have long, top-anchored, genuinely scrollable content, so
they are polish.

**Do NOT reach for `KeyboardAvoidingView behavior="padding"` on Android as the
general repair.** Its math is `frame.y + frame.height - endCoordinates.screenY`
(`react-native/Libraries/Components/Keyboard/KeyboardAvoidingView.js:99-110`),
and on Android `screenY` comes from `getWindowVisibleDisplayFrame()`
(`ReactRootView.java:910-913`). Whether that frame still shrinks under
edge-to-edge could not be settled from source; a mechanism that may silently
compute ~0 is worse than one that cannot. `endCoordinates.height` has no such
doubt — RN derives it from `WindowInsets.Type.ime()` on API >= 30
(`ReactRootView.java:890-904`).

**Resolution path — tier 3, `react-native-keyboard-controller`.** Gives
synchronised, per-frame IME tracking across all ten sites instead of
per-screen insets driven by discrete `keyboardDidShow`/`Hide` events.

- ★ **Native module — cannot ship OTA.** Adding it forces a binary cut, so it
  must ride along with an already-planned Android build, never on its own.
- Interim: `useKeyboardHeight` extends to `account.tsx` and
  `(setup)/members.tsx` in about three lines each, and needs no `flex-start`
  companion there (neither screen centres its content). Extend deliberately,
  screen by screen, rather than sweeping — each one needs its own device check.

## TabHeader renders an unguarded activeProfile fallback — latent, not live (2026-09-02)

`src/components/ui/TabHeader.tsx:26` does
`const greetingName = activeProfile?.name ?? 'there'` and passes it straight to
`<Avatar name={greetingName}>` with `backgroundColor={activeProfile?.avatarColor
?? undefined}`. If `activeProfile` is ever null while a TabHeader-bearing screen
is mounted and visible, the header renders a **"T" on a hash-derived colour**
next to "Hi, there" — the same class of defect as the Profile-hero flash fixed
in #686, where a null profile produced `'?'` on `getColorFromName('?')` =
`hsl(63, 55%, 50%)` (a yellow-green circle).

**Why it is NOT live today**, and therefore deferred rather than fixed:

- TabHeader is only rendered by Home, Rewards and Chores
  (`app/(app)/index.tsx`, `app/(app)/rewards/index.tsx`,
  `app/(app)/chores/index.tsx`). The Profile screen does not render it.
- The only code path that clears `activeProfile` while the app group is mounted
  is "Switch Profile" on the Profile tab
  (`app/(app)/profile/index.tsx` → `clearActiveProfile()` then
  `router.replace('/profile-select')`). The Profile tab has no TabHeader, and
  the sibling tabs are not the visible screen at that moment.
- TabHeader's own avatar is itself a switch-profile affordance, but it uses
  `router.push('/profile-select')` **without** clearing `activeProfile`, so it
  cannot trigger the null render either.

So it needs a new caller — a fourth tab, or any new flow that clears the active
profile while a tab screen is visible — to become user-visible.

**Already guarded, for contrast (do not "fix" these):**
`app/(app)/_layout.tsx:77` uses `activeProfile ? <Avatar> : <Ionicons
name="person">`, and `app/(app)/notification-settings.tsx:42` early-returns on
`if (!activeProfile)`.

**Resolution path:** mirror the #686 guard — hold the last non-null profile in a
ref (`const heroProfile = activeProfile ?? lastProfileRef.current`) rather than
rendering a string fallback, so the header keeps showing the real user until the
screen goes away. A ref, not state: the guard has to apply in the same render as
the clear or the bad frame still paints. Platform-neutral — the path has no
`Platform` branches, so iOS renders the identical frame and merely spends fewer
frames in it.

**Related, same file family, also deferred:** `levelSubtitle` (line 190) and
`totalXp` (line 178) in the Profile hero still derive from `activeProfile` and
briefly show their zero-state during the same transition. Left out of #686
because `totalXp` also feeds the stats card below the hero, so fixing it reaches
past the hero block.

## Android notification badge counts — blocked permissions must be restored first (2026-09-01)

We do not set an Android badge count anywhere: `app/_layout.tsx` sets
`shouldSetBadge: false`, `setBadgeCountAsync` has no callers, and the backend
never puts a `badge` field in a `PushMessage`. Because nothing uses them, the
17 badge-related permissions that `expo-notifications` pulls in via
ShortcutBadger (`android.permission.READ_APP_BADGE` plus 15 OEM launcher
permissions for Samsung, HTC, Huawei, Oppo, Sony, everything.me and anddoes)
are blocked in `mobile/app.json` `android.blockedPermissions`, which cut the
merged manifest from 30 permissions to 11 for the Play listing.

**★ Read this before enabling badge counts.** Blocking those permissions turns
a silent no-op into a possible crash. `BadgeHelper.setBadgeCount` calls
`ShortcutBadger.applyCountOrThrow` and catches only `ShortcutBadgeException` —
a *missing permission* may surface as an uncaught `SecurityException` instead,
and the stack trace will point at expo-notifications with nothing to connect it
back to `app.json`. There is no wildcard, so each permission has to be
un-blocked individually.

**Resolution path, if badges are ever wanted:** remove the badge entries from
`blockedPermissions` (keep `SYSTEM_ALERT_WINDOW`,
`BIND_GET_INSTALL_REFERRER_SERVICE`, `USE_BIOMETRIC`, `USE_FINGERPRINT`
blocked — those are unrelated), set `shouldSetBadge: true`, add a `badge` field
server-side, then verify by dumping the manifest from a **fresh AAB**
(`bundletool dump manifest`) — never from prebuild output, because the full
permission set only becomes visible in the built artifact. Related open item:
explicit notification channels (everything currently lands under
"Miscellaneous").

## User-facing error abstraction — raw 400s surface to end users (2026-06-11)

Catch-up smoke (Leke): API error responses reach users as raw DRF payloads /
status codes (e.g. a bulk-complete 400 surfaces as "Could not catch up" at best,
serializer-field JSON at worst). Fine for dev/TestFlight; **not launch-week
user-facing quality.** Resolution path: a single client-side error mapper
(api interceptor layer, `mobile/src/services/api.ts`) translating known error
shapes (validation 400s, 403 entitlement, 429 throttle/lockout — the PIN
lockout already has bespoke handling from S1b-mobile, use it as the pattern)
into friendly copy, with raw detail kept in dev logs only. Deliberately
post-launch hygiene, not a launch gate (Leke, 2026-06-11).

## Legacy chore detail screen — approval-toggle clobber edge (2026-06-11)

`(admin)/chores/detail/[id].tsx` (legacy, only reachable via the admin
Gantt-chart bar tap; already "tracked for removal" per the admin chore list
comment) exposes the one real requires-approval toggle, letting a parent set
approval ON for a 0-point chore — which the canonical edit screen then
silently clobbers back to False on its next save (`edit/[id].tsx` recomputes
`requiresApproval = rewardPoints > 0` unconditionally). ~Zero impact today;
fold into the legacy-screen-removal cleanup rather than fixing either side
(Leke, 2026-06-11).

## PR-INTEGRITY (queued, ⚠ LIVE DOUBLE-CREDIT): unmark-of-approved has no clawback (2026-06-09)

`mark_incomplete`/`unmark` (`apps/chores/views.py`) has no status check and
performs **no clawback**: unmarking an APPROVED (already-credited) instance
resets `xp_awarded`/`completed_at` but leaves `points_balance`/`total_xp` and
the Point/XP transactions in place — the subsequent legitimate re-complete →
approve **credits a second time**. PR-GUARD closed the complete()-re-entry
double-credit path; this is the second, independent path and it remains open.
**Blocked on a Bryson product call:** unmark-of-approved should either
(a) claw back the credited points/XP (negative transactions + balance
decrement), or (b) be blocked entirely (forcing reject/redo semantics).
Not folded into PR-GUARD because it changes admin-visible behavior and
PR-FIX-2's photo-resubmit flow leans on unmark semantics (that flow unmarks
AWAITING_APPROVAL instances — never credited — so it is unaffected by either
answer). Design note: the chosen answer also decides the shape of the
idempotency backstop (see catch-up audit, 2026-06-09) — (b) permits a
DB-level once-per-instance unique constraint; (a) requires net-sum/row-lock
semantics instead. Should not sit indefinitely (Leke, 2026-06-09).

## PR-FIX-6 (BUILT 2026-06-09, in review): Admin → Allowance → Settings broken Done bar

`app/(admin)/allowance/settings.tsx` has the **identical defect** PR-FIX-5 fixed
on the setup allowance screen: its per-kid amount inputs share one
`inputAccessoryViewID` (`PER_USER_ACCESSORY_ID`, ~lines 395/444), which hits the
RN ≥0.76 shared-ID regression (facebook/react-native#47865) — the native Done
bar disappears when focus moves between inputs sharing an ID. **Resolution:**
same keyboard-listener in-tree Done bar pattern (PR #198 SetupRewardEditor →
PR-FIX-5 setup allowance). Deliberately NOT folded into PR-FIX-5 to keep its
blast radius allowance-setup-only (Leke, 2026-06-09). **Built** as its own PR
(keyboard-height-positioned variant — this screen has no KAV); remove this
entry once it ships.

## Scheduler-driven features — two unwired commands on a proven scheduler (2026-06-08)

**Architecture decision is settled.** The auto-trigger mechanism question (Heroku
Scheduler vs cron vs Celery beat — historically "Richard's call") is effectively
answered: **Heroku Scheduler is the mechanism and is already running** — the addon
`scheduler-dimensional-87815` runs `python manage.py generate_chore_instances`
daily at 00:00 UTC (verified in 3 days of prod logs + live data: 61 instances
created in 48h). So the items below are **no longer architecturally blocked** —
they're just two unwired management commands to add to that same running scheduler.

**1. On-request reminders — DEFERRED post-launch (conscious choice).**
`apps/notifications/services.py::create_on_request_reminders()` is fully defined
but **never invoked** (no command wraps it, no scheduled job). Per-chore
`reminder_interval` values (incl. the 1.0.x catalog cadences) are stored but never
fire. **Low-stakes:** on-request chores still work — a parent triggers them
manually via the request-assignment flow; the reminder is only an optional nudge.
Resolution: a small management command wrapping `create_on_request_reminders()`,
added to Heroku Scheduler. Ruled post-launch (Leke, 2026-06-08).

**2. Allowance auto-payout — DORMANT, never built; pending Bryson + Richard.**
There is **no payout command, no payout service function, and no scheduled reader**
of `AllowanceConfig.auto_payout`. The flag is dormant data; the only thing that
creates a payout is the **manual admin `pay` action** (`allowance/views.py:83`).
Live ground truth: 10 configs (2 with `auto_payout=ON`), 12 `AllowancePayment`
rows **all stamped 2026-05-18, none since** — confirming no automatic payouts ever
fire. **Higher-stakes than reminders:** 2 live households opted into automatic
payout and silently aren't getting it (manual payout still works).
- **Default note:** backend model defaults `auto_payout=False`, but the mobile
  store/setup default ON (`allowanceStore.ts:66`, `(setup)/allowance.tsx:116`) —
  that's the source of the 2 ON configs. Flipping a default to OFF affects only
  NEW configs; it does NOT rewrite existing rows (the 2 ON households keep ON).
  Turning those 2 OFF needs an explicit, messaged data update — never silent.
- **Resolution:** a payout management command (read `auto_payout` configs; cadence
  via the shared `apps.scheduling.recurrence` evaluator) added to Heroku Scheduler.
  **HELD pending Bryson** (is auto-payout a launch feature?) **+ Richard** (go).
- **⚠ Implementation trap:** allowance cadence mixes conventions —
  `AllowanceConfig.day_of_week` is **Python Mon=0** (its own Monday-first picker),
  while `custom_rules` are **JS Sun=0** (through `matches_custom_rules`). The payout
  command must NOT route `day_of_week` through `js_weekday()`.

## Next-binary scope → see `RELEASE_1.0.6.md`

The next native-binary cut (SDK 54→56, Lottie native module, `expo-image`
resize, integer build numbers, the flagship cartoon welcome + its art-asset
dependency) is the **committed next-binary scope**, tracked in its own manifest:
**`RELEASE_1.0.6.md`**. This file (`DEFERRED.md`) keeps the genuine
someday-parks below; `RELEASE_1.0.6.md` is the shopping list for 1.0.6.

Two of the parks below are referenced from that manifest because they're
candidates to ride (or coordinate with) the cut: the **dependency sweep**
(SDK 54→56 closes most of it) and the **Photo Approvals cache stability**
(`expo-image` resize). The **compliance failure-audit** P1 is listed there as a
coordination candidate — though it's backend/OTA-able and need not wait for the
binary.

## Stripe live-mode keys (deferred until production launch)

Test-mode keys were configured on 2026-05-22 across all three runtime surfaces in preparation for the Phase 3 setup-first onboarding sprint:

| Surface | Variable | Key prefix |
|---|---|---|
| Heroku (`househeld-api-benmore`) | `STRIPE_SECRET_KEY` | `sk_test_51TXMhw` |
| EAS (`@househeld-ben-147/househeld`, all envs) | `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `pk_test_51TXMhw` |
| Vercel (`benmore-technologies/househeld-web`, all envs) | `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `pk_test_51TXMhw` |

Verified via `heroku run python -c "from django.conf import settings; print(settings.STRIPE_SECRET_KEY[:15])"` against Heroku release v22.

Live-mode keys (`sk_live_*`, `pk_live_*`) are intentionally deferred until production launch. When the time comes, the same three commands replay against the same three variables — no code change needed.
## Heroku GitHub auto-deploy hook broken (May 2026)

- Symptom: PRs #159, #162, #164, #166 merged to `main`; none triggered an automatic Heroku deploy. The Heroku release counter only moves when a human runs `git subtree push --prefix=backend` from a local checkout.
- Workaround in place: step 3 of `DEPLOY.md § 11` (the canonical 5-step release flow) explicitly calls for the manual subtree push for every backend-touching release. The runbook treats auto-deploy as not available.
- Likely cause: Heroku GitHub Connect was disconnected or its OAuth token expired during the migration from Richard's personal Heroku app (`househeld-api`) to the Benmore team app (`househeld-api-benmore`) in early May. The repository connection was never re-established on the new app.
- Resolution path:
  1. Heroku dashboard → `househeld-api-benmore` → **Deploy** tab → confirm GitHub repo connection status. Reconnect if disconnected.
  2. Enable automatic deploys on `main` and (optionally) require CI to pass on the GitHub side first.
  3. Verify with a trivial backend no-op PR: confirm the Heroku release counter increments without a manual subtree push.
- Risk if not fixed: low operational — every release shipped correctly so far via the manual fallback. Cost is the ~30-60s subtree-push step on every backend release. The bigger risk is **forgetting** to run the manual push on a future release that contains a critical migration. The fail-safe is the canonical-flow runbook itself; a future-Leke-or-Claude session that follows `DEPLOY.md § 11` will not miss the deploy step.
- Out of scope while crunch-mode work is active. Revisit when the QA Wave 3 cycle closes.

## Dependency vulnerability sweep — triaged in S1 security audit (2026-06-04)

**Count correction:** the old "22 open Dependabot alerts" was a stale point-in-time count. Fresh audits during the S1 security audit:
- **Mobile** (`npm audit`): 32 findings — 1 low / 24 moderate / 7 high.
- **Backend** (`pip-audit`): 11 findings across 4 packages.

**Fixed in S1c (2026-06-04):**
- `axios` 1.15.0 → **1.17.0** (mobile) — closes the direct, runtime, high-sev advisories (prototype pollution / SSRF / CRLF / NO_PROXY bypass) and the `follow-redirects` moderate that rode with it. Pure-JS, shipped via EAS OTA.
- `Django` 5.2.13 → **5.2.15** (backend) — closes PYSEC-2026-50/54/55 (latest 5.2.x patch, supersedes the audit's 5.2.14 target; same minor, non-breaking). Shipped via Heroku release.

**Still deferred — mobile Expo-tree transitives (the bulk of the 24 moderate + remaining high):** `@xmldom/xmldom`, `node-forge`, `lodash`, `flatted`, `fast-uri`, `picomatch`, `ws`, `yaml`, `brace-expansion`, `postcss`, `uuid`. All are **build-time / dev-tooling / test-only — none ship in the runtime JS bundle**, so they are not active runtime risk to the deployed app. Their `fixAvailable` is the **Expo SDK 54 → 56** major upgrade, which requires a new native binary build (cannot ship via OTA — see CLAUDE.md SDK policy). Resolution path: close them organically at the next SDK upgrade, then re-evaluate any remainder.

**Still open — backend P2, deliberately out of S1c scope (audit #19):** `pyjwt` 2.12.0 → 2.13.0, `urllib3` 2.6.3 → 2.7.0, `idna` 3.11 → 3.15. All pure-Python bumps; transitive / partially-reachable (pyjwt risk is reduced by the explicit `algorithms=["HS256"]` pin in `admin_token.py`). S1c was scoped to axios + Django only; these are queued as a cheap backend follow-up bump.

## kid_request profile context (PR α-1 A4 NOTE)

- Code: backend/apps/chores/views.py:200-204
- Current state: stopgap rejects admin-role spoofing; kid↔kid spoofing still possible
- Proper fix: per-profile PIN-context tokens (new /auth/verify-profile-pin/ endpoint,
  IsActiveKidProfile permission, separate frontend token storage)
- Risk if not fixed: low — chore requests pending parent approval before any state change

## ✅ RESOLVED — Compliance failure-audit writes roll back with their transaction (T-1 P1)

**Resolved 2026-06-08 — PR #308, shipped to prod in Heroku release v63 (no migration).** The two services dropped their function-level `@transaction.atomic`; the failure record (`VPC_FAILED` audit / `FAILED`-status `DataExportRequest`) is now written **outside any atomic block (autocommit)**, so it survives the business-transaction rollback, while the success-path mutations keep all-or-nothing via a narrow `with transaction.atomic()`. Chosen over `transaction.on_commit` (doesn't fire on rollback — exactly the case we must record), a second DB connection (needs a `DATABASES` alias), and view-layer logging (would make audit durability call-path-dependent). The two flagged regression tests were inverted to assert the failure record **persists**. Verified: `ATOMIC_REQUESTS` is off and the views catch `VPCError`/return a Response, so the service `atomic()` is the only transaction. Backend/Heroku — did **not** need the 1.0.6 binary.

<details><summary>Original finding (for history)</summary>

- **Symptom:** `confirm_stripe_vpc` and `export_profile_data` are both wrapped in
  `@transaction.atomic`. On the failure paths they attempt to write a failure
  record — a `VPC_FAILED` audit entry / a `FAILED`-status `DataExportRequest` —
  and then re-raise. Because the write happens *inside* the same atomic block
  that the exception unwinds, the failure record **rolls back with the
  transaction**. The result: a failed VPC charge or a failed data export leaves
  **no persisted record** — the audit trail shows the attempt never happened.
- **Code:** `backend/apps/compliance/services.py` — `confirm_stripe_vpc`
  (the `VPC_FAILED` `log_audit` before `raise VPCError(...)`) and
  `export_profile_data` (the `status = FAILED; request.save()` in the `except`).
- **Surfaced by:** T-1 Phase B Backend P0 coverage (`test_vpc.py` /
  `test_data_export.py`, PR #293). The tests assert the **current** rolled-back
  behavior (`assert not _audit(VPC_FAILED, ...).exists()` etc.) and flag it in
  comments, so the gap is pinned but not masked.
- **Why P1, not someday:** this is a **COPPA audit-trail gap** — FTC
  defensibility depends on the immutable log capturing consent/charge/erasure
  *failures*, not just successes. A silent failure is the exact case the audit
  log exists to prove.
- **Resolution path (separate PR — production code, not a test PR):** write the
  failure record *outside* the atomic block so it survives the rollback. Options:
  1. `transaction.on_commit(...)` won't fire on rollback — instead catch, roll
     back the work, then write the failure audit in a fresh transaction; or
  2. open a separate `transaction.atomic()` (or a separate DB connection /
     `durable=True` boundary) for the failure write; or
  3. move the failure-audit write into the view layer, after the service raises,
     where no outer atomic block is in scope.
  Add regression tests that assert the failure record **does** persist after the
  raise (inverting the current flagged assertions).
- **Risk if not fixed:** medium — happy paths are unaffected and fully covered;
  the exposure is forensic/legal (a disputed failed charge or a failed erasure
  request with no server-side evidence it occurred).

</details>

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

## Subscription-lapsed full blocking modal (deferred from Phase 3 hotfix 6)

Bryson requested a full-screen blocking modal that prevents app navigation when `IsHouseholdEntitled` returns 402 (trial ended or subscription cancelled). Phase 3 hotfix 6 (Item 8) shipped the relabel-only fix — the existing `SubscriptionLapsedBanner` now reads "Your trial has ended" / "Subscribe to continue" instead of the ambiguous "Renew" — but the blocking modal is intentionally deferred.

Why deferred:
- Larger surface area: needs to lock navigation (route guard or modal-on-mount inside the admin layout), decide which routes still work (chore-view, profile-switch?), and decide what dismissal options exist (force-quit only? settings-only?).
- Stripe Customer Portal integration: a "manage subscription" path lets users update payment method without going through a fresh checkout. Adds a `/api/subscriptions/portal/` endpoint + Stripe `billingPortal.sessions.create` call.
- The relabel resolves Bryson's "what is this Renew text" complaint immediately; the blocking modal addresses a different concern (users ignoring the banner). Ship the cheap fix first, design the modal properly with Richard.

Resolution path:
1. Design pass with Richard: which routes stay accessible when lapsed? (Profile-switch + sign-out at minimum.)
2. Backend: add a `POST /api/subscriptions/portal/` endpoint that returns a Stripe Customer Portal session URL.
3. Frontend: replace the banner with a `LapsedSubscriptionModal` that mounts on `(admin)/_layout.tsx` and `(app)/_layout.tsx`, blocks app navigation until subscribed, offers two CTAs (resubscribe via Checkout, manage existing via Portal).
4. Confirm that kids' read-only access is preserved (kids never trigger the modal — entitlement is household-scoped).

Out of scope until QA Wave 3 closes. Track as a standalone follow-up PR.

## Photo Approvals cache stability — deferred (2026-05-28)

Bryson reported the Approvals row thumbnail takes ~3-5s to render on every nav-back to Approvals, even for photos previously viewed in the same session. Phase A diagnostic traced this to two compounding factors:

1. **Signed URL freshness.** `backend/apps/chores/photo_storage.py` calls `default_storage.url(key)` which delegates to `boto3.generate_presigned_url('get_object', ...)`. boto3's SigV4 signing embeds the current second's timestamp in `X-Amz-Date`, so every serializer read produces a *different* URL string for the same S3 key. React Native's bare `<Image>` cache is URL-keyed → guaranteed miss on every Approvals re-mount → full 1.4 MB re-download.
2. **No mobile loading state** (fixed in this PR — `feature/photo-polish-cached-urls-spinner`).

**Considered + rejected** for the polish PR:

- **Round `ExpiresIn` to hour boundary.** Verified empirically on prod (`househeld-prod-api`, 2026-05-28): same key, same `ExpiresIn=1800`, called 3s apart → `X-Amz-Date=20260528T194608Z` vs `X-Amz-Date=20260528T194611Z` → byte-different URLs. `ExpiresIn` alone does not stabilize URLs.
- **Monkey-patch `botocore.auth.datetime` scoped to the signing call.** Works but depends on a lib internal not in boto3's public API. Any boto3 patch release touching `auth.py` could silently revert URLs to per-second freshness. Bryson's launch infrastructure shouldn't depend on this kind of trick.
- **Manually construct SigV4 URL with fixed timestamp.** ~40 lines of hand-rolled HMAC-SHA256 + canonical-request crypto. Maintenance liability for a polish win.

**Resolution path** (post-launch, when Sprint B 1.0.5 binary ships):

1. Add `expo-image-manipulator` resize back into the dep graph and ship a new TestFlight binary (Sprint B already plans the 1.0.5 cut). Resize to 1080px / 80% → file size drops from 1.4 MB to ~150-300 KB → cache miss is ~10× less painful even if URL still freshens per-second.
2. Add `expo-image` (native module, also needs the 1.0.5 binary). It has a built-in disk cache keyed by content hash, not URL string — cache hits across remounts regardless of signed-URL freshness.

Both deferrals are blocked on the same prerequisite (1.0.5 binary). When the binary ships, both lift in one polish PR.

## Stale-closed QA items (no reproduction received after 4+ hotfix sprints)

Two items from Bryson's QA list were flagged as needing a screenshot before action; none arrived across Hotfix 5/6/7/8. Closing as stale so they stop reappearing in Phase A diagnostics:

- **Item #20 — "Skip button on chores/rewards setup"**: spec said to remove a Skip button from `(setup)/chores.tsx` + `(setup)/rewards.tsx`. Repeated grep across all four hotfix sprints found no `Skip` strings on those screens; only `Continue` was rendered, and current Hotfix 7 SetupChoreEditor / SetupRewardEditor flow doesn't expose one either. Likely Bryson was reading an earlier build state that no longer exists. If a future smoke screenshots an actual Skip button, reopen as a fresh QA ticket.
- **Item #23 — "Allowance top icon clipping"**: spec said to fix a clipped top icon on `(setup)/allowance.tsx`. Repeated reads found no top icon on that screen — only chevron-back + step caption. Likely referring to a different screen or a stale build. Reopen with a screenshot.

## ✅ RESOLVED — Chore-completion photos (Photo Upload Sprint, 2026-05-27)

Resolved by the **Bucketeer S3 upload pipeline**. Mobile resizes (1080px/80%)
and uploads to `POST /api/chores/upload-photo/` (server-mediated, COPPA-safe),
which stores the file under a private per-household key and returns it. The
**key** (not a URL) is persisted in `instance.photos`; `ChoreInstanceSerializer`
mints short-lived signed URLs on read, so photos stay viewable in Approvals
indefinitely without ever storing an expiring URL. `CompleteInstanceSerializer`
rejects any non-bucket reference. Vestigial Cloudinary config was removed in
the same PR. Follow-up (post-launch): delete S3 objects on profile erasure for
CCPA/GDPR — tracked in `apps/compliance/services.py`.

Original diagnosis, kept for history:

Carried over from Phase 3 hotfix 6 Item 6 diagnosis (no Heroku log access far enough back to repro Bryson's exact failure). The photo flow on chore completion:

- `PhotoCapture` returns `file:///var/mobile/.../ImagePicker/photo-XXX.jpg`
- Frontend POSTs the URI string verbatim to `/api/chores/instances/{id}/complete/`
- Backend stores `instance.photos = [file://...]` as text

There is no upload step. Photos are invisible to admins reviewing from a different device — the URI is device-local. Approval flows that depend on seeing the photo break silently.

Resolution path:
1. Pick CDN: Cloudinary (already has plan for media in some adjacent project) or AWS S3 presigned-PUT.
2. Frontend: in PhotoCapture, upload the local file to the CDN before adding the resulting URL to `photos[]`.
3. Backend: add a serializer validator that rejects `file://` URIs (defensive — prevents regression).
4. Migration: existing rows with `file://` URIs are effectively dead photos; either NULL them out or backfill from device storage if any are still accessible.

Estimated 1-2 day sprint. Tracked from Hotfix 7 Phase A Round 2. Out of scope until QA Wave 3 closes — admins haven't reported photo-review as a blocker yet, only as a "would be nice" carryover.

---

## ROOMS preset array triplicated (QA-5 Item 2)

The chore `ROOMS` preset list is defined inline in three screens —
`mobile/app/(admin)/chores/create.tsx`, `edit/[id].tsx`, and
`detail/[id].tsx` — and must be kept in sync by hand (QA-5 added
`'Outdoor'` to all three). Per QA-5 Decision 4 the shared-constant
refactor was deferred to keep that change minimal. Follow-up: extract a
single `ROOMS` (and likely `CATEGORIES`) constant into `src/constants`
and import it in all three editors. Low risk, ~30 min.
