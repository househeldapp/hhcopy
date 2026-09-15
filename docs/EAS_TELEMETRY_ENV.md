# EAS environment variables — telemetry gate + env-gap fix (Leke's console steps)

Companion to the telemetry flip-ready PR (recon:
`docs/sweeps/ANALYTICS_SENTRY_FLIP_RECON.md`). The code half ships the
fail-closed gate; **this half is the EAS console/CLI setup only Leke can run**
(CC has no EAS credentials and takes no console action).

## Why

`EXPO_PUBLIC_*` values are inlined into the JS bundle at build/publish time.
Today `eas update` inlines whatever is in the **local `mobile/.env` on the
publishing machine** — which has the DSN but no `EXPO_PUBLIC_ENV`. That is the
mechanism behind the live prod gap: Sentry ON, tagged `development`, 100%
tracing. Moving these three vars to **EAS environment variables** makes
`eas build` and `eas update` resolve identically and ends the dependency on
the local `.env`.

## The variable/value matrix to set

Set for the **@househeld/househeld** project (org project `dded0aa9`), one
`eas env:set` per cell (**not** `env:create` — that does not exist in eas-cli
21.7.0). Visibility `plaintext` is correct — `EXPO_PUBLIC_*` values are
client-visible by definition.

| Variable                        | development                | preview   | production                                                        |
| ------------------------------- | -------------------------- | --------- | ----------------------------------------------------------------- |
| `EXPO_PUBLIC_ENV`               | `development`              | `preview` | `production`                                                      |
| `EXPO_PUBLIC_SENTRY_DSN`        | _(omit — keep local-only)_ | **deleted** | **deleted** — see [Kids-Category flip](#kids-category-flip) below |
| `EXPO_PUBLIC_TELEMETRY_ENABLED` | `false`                    | **`false`** | **`false`** — see [Kids-Category flip](#kids-category-flip) below |

> **★ Both the production and preview columns changed on 2026-08-10.** They
> previously read `EXPO_PUBLIC_SENTRY_DSN` = prod DSN and
> `EXPO_PUBLIC_TELEMETRY_ENABLED` = `true`. The Kids-Category determination has
> landed and the flip has been executed on **both** environments, so mobile
> telemetry is **off everywhere**. **[Kids-Category flip](#kids-category-flip) is
> authoritative** — the matrix above is retained only for `EXPO_PUBLIC_ENV` and
> for the history.

Commands (run from `mobile/`, Node 20+, logged into the org account).

> ★ **Do not run the commented-out lines** — they would re-enable telemetry on
> production or preview and break the Kids-Category claim. Use
> [Kids-Category flip](#kids-category-flip) instead.
>
> ★ **`env:create` does not exist** in `eas-cli@21.7.0` — it is `env:set`. The
> block below has been corrected; see the
> [syntax notes](#the-values-and-the-commands-that-set-them).

```bash
eas env:set --environment production --name EXPO_PUBLIC_ENV --value production --visibility plaintext
# SUPERSEDED 2026-08-10 — do NOT run these two:
# eas env:set --environment production --name EXPO_PUBLIC_SENTRY_DSN --value '<prod DSN from mobile/.env>' --visibility plaintext
# eas env:set --environment production --name EXPO_PUBLIC_TELEMETRY_ENABLED --value true --visibility plaintext

eas env:set --environment preview --name EXPO_PUBLIC_ENV --value preview --visibility plaintext
# SUPERSEDED 2026-08-10 (preview was flipped too) — do NOT run these two:
# eas env:set --environment preview --name EXPO_PUBLIC_SENTRY_DSN --value '<prod DSN>' --visibility plaintext
# eas env:set --environment preview --name EXPO_PUBLIC_TELEMETRY_ENABLED --value true --visibility plaintext

eas env:set --environment development --name EXPO_PUBLIC_ENV --value development --visibility plaintext
eas env:set --environment development --name EXPO_PUBLIC_TELEMETRY_ENABLED --value false --visibility plaintext
```

Verify with `eas env:list --environment production`.

## Publish-flow change (required)

Every OTA publish must pull the EAS env explicitly:

```bash
eas update --branch production --environment production --message "..."
```

Without `--environment`, `eas update` falls back to the local `.env` — the
exact failure mode this work removes.

## ⚠️ Sequencing — read before the first release containing this code

The gate is **fail-closed**: the first OTA that ships this code will turn
prod Sentry **OFF** unless the gate resolves to `true` at publish time.
To keep prod crash telemetry uninterrupted, do ONE of these **before/with**
that release:

1. **Preferred:** run the `eas env:set` commands above, then publish with
   `--environment production`.
2. ~~**Stopgap:** add `EXPO_PUBLIC_TELEMETRY_ENABLED=true` and
   `EXPO_PUBLIC_ENV=production` to the local `mobile/.env` used for
   publishing~~ — ★ **SUPERSEDED 2026-08-10, DO NOT DO THIS.** Under Kids
   Category this stopgap is the exact mechanism that would silently re-enable
   mobile telemetry in production. See
   [the local-`.env` landmine](#the-local-env-landmine).

Doing neither is _compliance-safe_ (telemetry silently off) but loses prod
crash reporting.

## Notes

- ★ **CORRECTED 2026-09-09 — this bullet used to say the profile values
  "override" the EAS env vars and invited a later de-duplication. Both halves
  were wrong, and acting on the second one breaks production.**

  `build.production` (and `preview`) has an inline `env` block but **no
  `"environment"` key**, so a build does not *override* the EAS store — it
  **never reads it at all**. The two paths take env from different places:

  | Path | Source |
  |---|---|
  | `eas build --profile production` | the profile's inline `env` **only** |
  | `eas update --environment production` | the **EAS store** only |

  Proven in the shipped 1.0.14 AAB: `househeld-prod-api` ×1 (inline, present)
  while `EXPO_PUBLIC_TELEMETRY_ENABLED` ×0 and `pk_test` ×0, despite both being
  set in the EAS `production` environment.

  ★ **DO NOT "de-duplicate" by deleting `EXPO_PUBLIC_API_URL` from the EAS
  environment.** It looks unused there — builds ignore it — but it is the *only*
  source `eas update` has. Deleting it ships the next OTA with no API URL and
  breaks the app for **every device on the production channel**. Nothing in the
  repo or CI would catch it.

  The reverse deletion (removing the inline block) is equally unsafe until the
  profile gains an `"environment"` key. The convergence plan, and why it is gated
  on the store's `pk_test` Stripe key, is in `DEFERRED.md` — "Build and OTA read
  DIFFERENT env sources".
- Binary builds are unaffected by this PR (the Sentry SDK stays in the binary;
  only init is gated). No new build needed.
- ~~When the Kids-Category answer lands: the flip is …~~ — **the answer landed.**
  See [Kids-Category flip](#kids-category-flip) below for the actual steps.
- Unrelated but same console session, from the recon: enable the Sentry org
  setting "Prevent Storing of IP Addresses" (Sentry dashboard, both projects).

---

## The `staging-simulator` profile — why it looks different from `simulator`

Added 2026-09-15 to capture the App Store Connect IAP review screenshot against
staging. `mobile/eas.json` **cannot carry comments**, so the four deliberate
choices are recorded here.

| Choice | Why |
|---|---|
| **No `extends`** | `extends: "production"` (or `"staging"`) inherits `autoIncrement: true` and burns a remote build number on a throwaway. Same reason `simulator` duplicates its env literally. |
| **Explicit `"environment": "preview"`** | Documents the environment that would be inferred anyway. See below — it is *not* inferred from the profile name. |
| **Dedicated `channel: "staging-sim"`** | No update has ever been published to it, so the **embedded bundle always wins**. |
| **`autoIncrement: false`** | Confirmed by the absence of an `Incrementing buildNumber` line in the build log. |

## ★★ CORRECTION 2026-09-15 — the environment is resolved by `distribution`, NOT by profile name

**This supersedes the widely-repeated claim that an unmatched profile name loads
zero server variables.** That claim is wrong, and it is wrong in the unsafe
direction: a profile that names no `environment` does not get *nothing*, it gets
a **silently inferred** one. [Expo's documented rule](https://docs.expo.dev/eas/environment-variables/usage/):

> production when distribution is set to `store`, development when
> `developmentClient` is true, **preview for everything else**

Observed directly in this profile's first build log — profile name
`staging-simulator`, no `environment` key at the time:

```
Resolved "preview" environment for the build.
Environment variables ... loaded from the "preview" environment on EAS:
EXPO_PUBLIC_ENV, EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY, EXPO_PUBLIC_TELEMETRY_ENABLED
The following environment variables are defined in both the "staging-simulator"
build profile "env" configuration and the "preview" environment on EAS:
EXPO_PUBLIC_ENV, EXPO_PUBLIC_TELEMETRY_ENABLED. The values from the build
profile configuration will be used.
```

So inline `env` **shadows** the store per-variable; store variables the profile
does not declare are **added**. Harmless here — `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`
is never read by the client (Path A has the backend create the Checkout session)
— but the mechanism is the opposite of what was documented.

### ★★ Second half of the mechanism: loaded ≠ in the bundle

`EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` was **loaded into this build** (the log says
so) and is **absent from the shipped bundle**. Measured on the extracted
`HouseHeld.app/main.jsbundle`:

| String | Count |
|---|---|
| `househeld-staging-api-cba06b620c57` | **1** — inline env landed |
| `househeld-prod-api-3cd56fa2dbf5` | **0** |
| `Subscribe with Apple` | **1** — positive control |
| `pk_test` | **0** |

The reason is Metro, not EAS: `EXPO_PUBLIC_*` variables are **inlined at the
reference site**. A variable no code reads is never substituted, so it never
reaches the bundle no matter which environment supplied it.

★ **This reconciles the contradiction rather than replacing one error with
another.** The 1.0.14 AAB's `pk_test ×0` was real, but it does **not** license
the conclusion "builds ignore the EAS store" — the key would have been absent
either way. Two independent facts, previously conflated:

1. **Which environment a build loads** — by `distribution`, as above.
2. **Which variables reach the bundle** — only those referenced in code.

★ **What this means for the IAP submission binary.** `build.production` has no
`distribution` key → `store` → the **`production`** environment, which holds
`pk_test_…`. Today that is inert *twice over*: nothing reads the variable (0 hits
in `mobile/src` + `mobile/app`, with `EXPO_PUBLIC_API_URL` returning hits through
the same grep as a positive control). The trap arms itself the moment some code
*does* read it — i.e. when a native payment sheet is added — which is exactly the
scenario [[reference_stripe_pk_test_on_production]] describes. Fix the store
value before that lands, not because the next binary leaks it.

★ **Verify on the artifact, never on `eas env:list`** — the store can hold a
variable the bundle does not contain, and now we know both halves of why.

★ **On the channel.** A screenshot that does not show the code we built is worse
than no screenshot, because nothing about it looks wrong — so the channel must be
one that *cannot* serve an update. Measured 2026-09-15:

| Channel | Updates | Runtime |
|---|---|---|
| `production` | **20+** | `exposdk:54.0.0` — same as ours |
| `preview` | **0** | — |

`production` would certainly have replaced the bundle. `preview` — which the
existing `staging` build profile uses, and which CLAUDE.md still calls "the EAS
update branch" — happens to be empty today, so it would have worked **by
accident**; nothing stops someone publishing to it before the build is installed.
`staging-sim` has never existed, so the embedded bundle wins by construction
rather than by luck.

★ Counting these is itself a trap: `eas update:list --json` returns
`{name, id, currentPage:[…]}`, and a parser that looks for a nested `updates` key
reports **0 for every branch** — including `production`. Always read a branch you
know is populated as the positive control before believing a zero.

---

## Kids-Category flip

**Landed 2026-08-10 — and EXECUTED 2026-08-10 on both `production` and `preview`.**
App Store Guideline 1.3 bars a Kids Category app from sending PII or device
information to third parties, so **mobile Sentry is off.** Recon:
`docs/sweeps/SENTRY_KIDS_FLIP_RECON.md`.

| Environment   | `EXPO_PUBLIC_TELEMETRY_ENABLED` | `EXPO_PUBLIC_SENTRY_DSN` |
| ------------- | ------------------------------- | ------------------------ |
| `production`  | `"false"` ✅ set 2026-08-10      | **deleted** ✅ 2026-08-10 |
| `preview`     | `"false"` ✅ set 2026-08-10      | **deleted** ✅ 2026-08-10 |
| `development` | `"false"` — already was          | never set                |

`development` **needed nothing** — it was already `false` and has no DSN. Nothing
else was touched on any environment; every other variable (including
`EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`) kept its original `Updated at` timestamp,
which is the cheapest proof a targeted change touched nothing else.

**Backend Sentry (Heroku `SENTRY_DSN`) stays ON and is untouched** — that is
first-party operator collection, not a third-party transmission by the app, and
it catches most issues since the app is API-driven.

### The values, and the commands that set them

| Variable                        | production / preview value             |
| ------------------------------- | ------------------------------------- |
| `EXPO_PUBLIC_TELEMETRY_ENABLED` | **`false`** — the primary gate        |
| `EXPO_PUBLIC_SENTRY_DSN`        | **deleted** (not set-to-empty; remove) |
| `EXPO_PUBLIC_ENV`               | unchanged                             |

Run from `mobile/`, Node 20+ (`export PATH="$HOME/.nvm/versions/node/v20.20.2/bin:$PATH"`),
logged into the org account. Confirm the target first with `eas project:info` —
it must report `@househeld/househeld` / `dded0aa9-…`, not `ben-147`.

```bash
# Production
eas env:set --name EXPO_PUBLIC_TELEMETRY_ENABLED --value false \
  --visibility plaintext --environment production --non-interactive
eas env:delete --variable-name EXPO_PUBLIC_SENTRY_DSN \
  --variable-environment production --non-interactive

# Preview — flipped too, 2026-08-10
eas env:set --name EXPO_PUBLIC_TELEMETRY_ENABLED --value false \
  --visibility plaintext --environment preview --non-interactive
eas env:delete --variable-name EXPO_PUBLIC_SENTRY_DSN \
  --variable-environment preview --non-interactive

eas env:list production --format long   # verify (there is no --json flag)
```

**★ eas-cli syntax notes** (verified against `eas-cli/21.7.0`, 2026-08-10 — the
CLI changes between versions, so re-check `eas env --help` rather than trusting
this block blindly):

1. **There is no `env:create` and no `env:update`** — both are **`env:set`**
   (create-or-update). Earlier revisions of this doc used those forms; they error.
2. **`env:delete` takes `--variable-name` / `--variable-environment`**, not
   `--name` / `--environment`. `env:set` takes `--name` / `--value` /
   `--visibility` / `--environment`. The flag-only form above avoids the
   positional-argument ambiguity entirely.
3. **Visibility displays as `PUBLIC` / `SENSITIVE` / `SECRET`, but the flag value
   is `plaintext` / `sensitive` / `secret`.** PUBLIC == plaintext. Pass
   `--visibility` explicitly on a `set` so an update doesn't silently change the
   variable's visibility class.
4. **★ Never pass `--include-sensitive` to `env:list`** — it prints real secret
   values (Stripe keys, DSNs) to your terminal and into any transcript or log.
   To audit safely, list with `--format long` and read only names, visibility and
   timestamps; reveal a value only for a specific variable you know is not secret.

Either change alone is sufficient — the gate in `mobile/src/services/telemetry.ts`
is **fail-closed** and requires `EXPO_PUBLIC_TELEMETRY_ENABLED === 'true'` (the
exact string) **AND** a real, non-placeholder DSN. Both were done: deleting the
DSN also keeps the DSN string out of the JS bundle, which is what makes the
bundle-grep verification below possible.

### ★ Restore path — the DSN now survives in exactly one place

`env:delete` is **one-shot**; EAS keeps no copy. After the flip the DSN survives
only in the **gitignored `mobile/.env`**, under two keys:
`EXPO_PUBLIC_SENTRY_DSN` and a bare `SENTRY_DSN`.

**★ If that file is lost — new machine, disk wipe, accidental delete — the value
must be re-read from the Sentry dashboard. There is no other copy.** It is not in
git (gitignored by design), not in EAS any more, and not in this doc. Before
reinstalling or migrating machines, make sure you can still reach the Sentry
project that owns it (Bryson's, post-DSN-unification — see
`docs/sweeps/SENTRY_MOBILE_DSN_UNIFICATION_RECON.md`).

### ★ The flip reaches only the NEXT BINARY

`EXPO_PUBLIC_*` are inlined at build **and** publish time, so changing the EAS
environment affects **future builds and future OTA publishes only**.

★ **CORRECTED 2026-09-09 — the "future builds" half of that is wrong.** Changing
the EAS environment does not affect builds at all: `build.production` carries no
`"environment"` key, so `eas build` reads only the profile's inline `env`. This
flip therefore reached **future OTA publishes only** — it never reached any
binary, including the submission build.

**The conclusion below still holds, for a different and stronger reason.**
Telemetry is off in the binary because the DSN was deleted (0 `ingest.sentry.io`
and 0 `o4511433964191744` in the shipped artifact, no Sentry native library) and
because `telemetryEnabled()` in `mobile/src/services/telemetry.ts` ends
`return flagged && hasRealDsn && false` — a deliberate hardcoded `&& false` with
no SDK linked. ★ So if the Guideline 1.3 claim is ever restated, attribute it to
the absent DSN and the disabled call site, **not** to
`EXPO_PUBLIC_TELEMETRY_ENABLED=false` in the EAS environment, which no binary
has ever seen. See `DEFERRED.md` — "Build and OTA read DIFFERENT env sources".

**The installed production binary and every already-published OTA still have
telemetry ON.** They carry the values that were inlined when they were built or
published. Nothing about this flip reaches a device retroactively.

**So the Guideline 1.3 claim holds for the submission build, not retroactively.**
State it that way if it is ever asked.

An `eas update --environment production` *would* also disable telemetry on
already-installed binaries — but do **not** publish one for this: `main` carries
four deliberately un-OTA'd releases (#607 branded splash, #611/#612 Kids 1.3
gates, #613/#614 forgot-master-PIN toast, #616/#617 the Sentry plugin removal),
and any OTA from `main` would publish that held JS too.

### The local-`.env` landmine

★ **Never add the gate var to `mobile/.env`.**

`mobile/.env` is gitignored (so it never reaches an EAS build) but it **is** read
by `eas update` when `--environment` is omitted. It currently contains a **real
`EXPO_PUBLIC_SENTRY_DSN`** and **no `EXPO_PUBLIC_TELEMETRY_ENABLED`** — which is
the only reason a sloppy publish stays compliant today: the missing gate var
fails closed.

**Adding `EXPO_PUBLIC_TELEMETRY_ENABLED=true` to `mobile/.env` would silently
re-enable production telemetry on the next `eas update` published without
`--environment production`** — no code change, no review, no signal. That is a
Kids-Category compliance break delivered by an OTA.

Two rules, both non-negotiable:

1. **Never** set `EXPO_PUBLIC_TELEMETRY_ENABLED` in `mobile/.env` while Kids
   Category applies. (This is why the "Stopgap" in the Sequencing section above
   is struck through.)
2. **Always** publish with `--environment production`, so EAS-resolved values —
   not local ones — are what get inlined.

★ **Do not "harden" this by deleting the DSN from `mobile/.env`.** That would once
have been belt-and-braces, but since the EAS delete that file is the **only
surviving copy** — see [Restore path](#-restore-path--the-dsn-now-survives-in-exactly-one-place).
Rule 1 (never add the gate var) is what keeps a stray publish safe; the DSN alone
cannot enable telemetry, because the gate needs both.

### Verifying the flip on the built binary

1. Bundle-grep the shipped JS for the Sentry DSN host — expect **zero** hits.
   With the var unset, `process.env.EXPO_PUBLIC_SENTRY_DSN` inlines as
   `undefined`, so the string is absent.
2. Use a **positive control** in the same grep (a string you know is in the
   bundle) to prove the grep itself works — and remember the Hermes UTF-16
   gotcha: byte-grepping a Hermes bundle for an ASCII string can miss.
3. Device check: run a session on the new binary and confirm **nothing arrives
   in either Sentry project** (Bryson's or the old Benmore one).

### The `@sentry/react-native/expo` plugin block — removed

The stale Expo config-plugin block (org `benmore`, project `147-househeld-app`)
was deleted from `mobile/app.json` on 2026-08-10. It had never run — this is a
bare/generic workflow, EAS builds the committed `mobile/ios/` project and no
prebuild happens — but it was a latent build-failure landmine: on any future
`expo prebuild` it injects two `sentry-cli` upload phases that **fail the build**
on a wrong org or a missing `SENTRY_AUTH_TOKEN`. Removing it also drops
`benmore` / `147-househeld-app` from the plaintext `app.config` that
`expo-constants` embeds in the IPA. The npm dep and the `RNSentry`/`Sentry` pods
were **not** touched — the SDK stays linked, uninitialized.

**To restore it if the non-Kids path ever returns**, all three steps are
required (any one alone leaves you with a broken or failing build):

1. Re-add the block to `mobile/app.json` with **the correct org slug** — Bryson's
   Sentry org, which is deliberately not recorded in this repo. Get it from the
   Sentry dashboard; do not guess (`benmore` was the pre-DSN-unification org).
2. Get the native phases into the committed project: run `npx expo prebuild`
   (and re-review the whole `mobile/ios/` diff — prebuild regenerates
   hand-maintained files such as `SplashScreen.storyboard`), **or** hand-add the
   `Upload Debug Symbols to Sentry` phase plus the `sentry-xcode.sh` wrapper on
   the `Bundle React Native code and images` phase.
3. Set `SENTRY_AUTH_TOKEN` as an **EAS secret** on the build profiles.
   Alternatively set `SENTRY_DISABLE_AUTO_UPLOAD=true` to keep the phases inert.
