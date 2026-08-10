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
`eas env:create` per cell. Visibility `plain text` is correct — `EXPO_PUBLIC_*`
values are client-visible by definition.

| Variable                        | development                | preview   | production                                                        |
| ------------------------------- | -------------------------- | --------- | ----------------------------------------------------------------- |
| `EXPO_PUBLIC_ENV`               | `development`              | `preview` | `production`                                                      |
| `EXPO_PUBLIC_SENTRY_DSN`        | _(omit — keep local-only)_ | prod DSN  | **deleted** — see [Kids-Category flip](#kids-category-flip) below |
| `EXPO_PUBLIC_TELEMETRY_ENABLED` | `false`                    | `true`    | **`false`** — see [Kids-Category flip](#kids-category-flip) below |

> **The production column changed on 2026-08-10.** It previously read
> `EXPO_PUBLIC_SENTRY_DSN` = prod DSN and `EXPO_PUBLIC_TELEMETRY_ENABLED` =
> `true`. The Kids-Category determination has landed, so mobile telemetry is
> **off in production**. The section at the bottom of this doc is authoritative
> for production; the matrix above is retained for development/preview.

Commands (run from `mobile/`, Node 20+, logged into the org account).

> ★ **Do not run the two struck-through production lines** — they would
> re-enable production telemetry and break the Kids-Category claim. Use
> [Kids-Category flip](#kids-category-flip) for production instead.

```bash
eas env:create --environment production --name EXPO_PUBLIC_ENV --value production --visibility plaintext
# SUPERSEDED 2026-08-10 — do NOT run these two:
# eas env:create --environment production --name EXPO_PUBLIC_SENTRY_DSN --value '<prod DSN from mobile/.env>' --visibility plaintext
# eas env:create --environment production --name EXPO_PUBLIC_TELEMETRY_ENABLED --value true --visibility plaintext

eas env:create --environment preview --name EXPO_PUBLIC_ENV --value preview --visibility plaintext
eas env:create --environment preview --name EXPO_PUBLIC_SENTRY_DSN --value '<prod DSN>' --visibility plaintext
eas env:create --environment preview --name EXPO_PUBLIC_TELEMETRY_ENABLED --value true --visibility plaintext

eas env:create --environment development --name EXPO_PUBLIC_ENV --value development --visibility plaintext
eas env:create --environment development --name EXPO_PUBLIC_TELEMETRY_ENABLED --value false --visibility plaintext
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

1. **Preferred:** run the `eas env:create` commands above, then publish with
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

- `eas.json` build profiles still set `EXPO_PUBLIC_ENV` / `EXPO_PUBLIC_API_URL`
  per profile; for **builds** those override EAS env vars. The values match, so
  there is no conflict — optional later cleanup to de-duplicate once EAS env is
  confirmed working.
- Binary builds are unaffected by this PR (the Sentry SDK stays in the binary;
  only init is gated). No new build needed.
- ~~When the Kids-Category answer lands: the flip is …~~ — **the answer landed.**
  See [Kids-Category flip](#kids-category-flip) below for the actual steps.
- Unrelated but same console session, from the recon: enable the Sentry org
  setting "Prevent Storing of IP Addresses" (Sentry dashboard, both projects).

---

## Kids-Category flip

**Landed 2026-08-10.** App Store Guideline 1.3 bars a Kids Category app from
sending PII or device information to third parties, so **mobile Sentry is off in
production.** Recon: `docs/sweeps/SENTRY_KIDS_FLIP_RECON.md`.

**Backend Sentry (Heroku `SENTRY_DSN`) stays ON and is untouched** — that is
first-party operator collection, not a third-party transmission by the app, and
it catches most issues since the app is API-driven.

### Production values (Leke's dashboard steps)

| Variable                        | production value                       |
| ------------------------------- | -------------------------------------- |
| `EXPO_PUBLIC_TELEMETRY_ENABLED` | **`false`** — the primary gate         |
| `EXPO_PUBLIC_SENTRY_DSN`        | **deleted** (not set-to-empty; remove) |
| `EXPO_PUBLIC_ENV`               | `production` — unchanged               |

```bash
eas env:update --environment production --name EXPO_PUBLIC_TELEMETRY_ENABLED --value false
eas env:delete  --environment production --name EXPO_PUBLIC_SENTRY_DSN
eas env:list    --environment production   # verify
```

Either one alone is sufficient — the gate in `mobile/src/services/telemetry.ts`
is **fail-closed** and requires `EXPO_PUBLIC_TELEMETRY_ENABLED === 'true'` (the
exact string) **AND** a real, non-placeholder DSN. Do both: deleting the DSN also
keeps the DSN string out of the JS bundle, which is what makes the bundle-grep
verification below possible.

**Preview:** decide deliberately. Leaving preview hot is fine for internal QA,
but it means an accidental preview→TestFlight path would ship telemetry on. Flip
preview to `false` too once a submission build is the active concern.

**Takes effect in the next binary.** `EXPO_PUBLIC_*` are inlined at build *and*
publish time, so an `eas update --environment production` would also disable
telemetry on already-installed binaries — but do **not** publish one for this:
`main` carries deliberately un-OTA'd releases (#607 branded splash, #611/#612
Kids 1.3 gates, #613/#614 forgot-master-PIN toast), and any OTA from `main`
would publish that JS too.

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

Consider also removing `EXPO_PUBLIC_SENTRY_DSN` from the local `mobile/.env`, so
that even rule 1 being broken leaves nothing to send to.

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
