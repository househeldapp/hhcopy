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

| Variable                        | development                | preview   | production                                                                       |
| ------------------------------- | -------------------------- | --------- | -------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_ENV`               | `development`              | `preview` | `production`                                                                     |
| `EXPO_PUBLIC_SENTRY_DSN`        | _(omit — keep local-only)_ | prod DSN  | prod DSN _(the value currently in `mobile/.env`)_                                |
| `EXPO_PUBLIC_TELEMETRY_ENABLED` | `false`                    | `true`    | `true` ← **the Kids-Category flip: set `false` if the Kids determination lands** |

Commands (run from `mobile/`, Node 20+, logged into the org account):

```bash
eas env:create --environment production --name EXPO_PUBLIC_ENV --value production --visibility plaintext
eas env:create --environment production --name EXPO_PUBLIC_SENTRY_DSN --value '<prod DSN from mobile/.env>' --visibility plaintext
eas env:create --environment production --name EXPO_PUBLIC_TELEMETRY_ENABLED --value true --visibility plaintext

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
2. **Stopgap:** add `EXPO_PUBLIC_TELEMETRY_ENABLED=true` and
   `EXPO_PUBLIC_ENV=production` to the local `mobile/.env` used for
   publishing (perpetuates the local-.env dependency — use only if the EAS
   setup can't happen in time).

Doing neither is _compliance-safe_ (telemetry silently off) but loses prod
crash reporting.

## Notes

- `eas.json` build profiles still set `EXPO_PUBLIC_ENV` / `EXPO_PUBLIC_API_URL`
  per profile; for **builds** those override EAS env vars. The values match, so
  there is no conflict — optional later cleanup to de-duplicate once EAS env is
  confirmed working.
- Binary builds are unaffected by this PR (the Sentry SDK stays in the binary;
  only init is gated). No new build needed.
- When the Kids-Category answer lands: the flip is
  `eas env:update --environment production --name EXPO_PUBLIC_TELEMETRY_ENABLED --value false`
  (or delete the DSN var as belt-and-braces) + one OTA publish. No code change.
- Unrelated but same console session, from the recon: enable the Sentry org
  setting "Prevent Storing of IP Addresses" (Sentry dashboard, both projects).
