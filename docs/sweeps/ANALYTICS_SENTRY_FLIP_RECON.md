# Analytics + Sentry Flip-Ready Recon — READ-ONLY, HOLD

**Date:** 2026-07-07 · **Posture:** read-only recon, no changes · **Tier:** 2 (COPPA/compliance-sensitive)
**Goal:** map current telemetry wiring and design a "config flip" posture for the Kids-Category fork,
being honest about what's genuinely flip-able vs inherently build-time.

**Verdict up front:** Sentry is the *only* third-party telemetry anywhere in the stack — there is no
Google Analytics, Firebase, or any other analytics SDK, mobile or backend. The backend is already a true
config flip (env-gated DSN). The mobile side is *close* but its effective prod behavior today is governed
by Leke's local `.env` at OTA-publish time, not by deliberate config — the known Sentry-env-gap. Flip-ready
= one explicit gate var + EAS-managed env + a one-file telemetry wrapper. Under Kids Category, GA can
effectively never ship; Sentry-in-binary is fine to *keep* but must be *disabled* (OTA), with binary
removal only as reviewer-forced fallback.

---

## 1. Current state

### 1a. Mobile Sentry — SDK IS in the binary

| Aspect | Finding |
|---|---|
| JS dep | `@sentry/react-native@^8.6.0` — `mobile/package.json:28` |
| **Native pods** | `RNSentry (8.6.0)`, `Sentry (9.8.0)` in `mobile/ios/Podfile.lock` → **compiled into the shipped binary**. Removal = pod removal + new EAS build + TestFlight distribution. **Not OTA-able.** Disabling (never calling `init`) IS pure JS → OTA. |
| Expo plugin | `@sentry/react-native/expo` in `mobile/app.json:57-63` (org `benmore`, project `147-househeld-app`) |
| Init | `mobile/app/_layout.tsx:27-47`, guarded: only runs if `EXPO_PUBLIC_SENTRY_DSN \|\| SENTRY_DSN` is set and non-placeholder. `Sentry.wrap(RootLayout)` at `_layout.tsx:152`. |
| Config | `environment: EXPO_PUBLIC_ENV ?? 'development'` · `tracesSampleRate: 0.1` prod / `1.0` else · `sendDefaultPii: false` · `beforeSend: scrubSentryEvent` · React Navigation integration. No replay, no screenshots, no `debug`. |
| PII posture | `mobile/src/utils/sentryScrub.ts` — **now includes `name` + `date_of_birth`** (COPPA sweep Issue #4 is fixed and mirrors `backend/config/sentry_scrub.py` exactly), plus PINs/tokens/Stripe IDs and auth headers. **No `Sentry.setUser()` anywhere** — user identity is never attached. |
| Call sites | ~22 manual sites (breadcrumbs in `api.ts`/`push.ts`/setup flows; `captureException` across the Zustand stores, `ErrorBoundary`, `apiErrorAlert`). All are safe no-ops when Sentry is uninitialized. |

**Effective prod behavior today (the honest part):** `eas.json`'s production *build* profile sets
`EXPO_PUBLIC_ENV=production`, but OTA JS supersedes the binary's bundle, and `eas update` inlines
`EXPO_PUBLIC_*` from the **local `mobile/.env` on the publishing machine** — which has the DSN but *not*
`EXPO_PUBLIC_ENV`. Result (matches the known Sentry-env-gap): prod runtime has **Sentry ON, tagged
`environment: development`, at 100% tracing**. So the current "gate" is *whatever was in the local .env at
publish time* — the opposite of flip-ready, and it means prod child sessions are traced at 10× the
intended rate. Fixing this is part of flip-ready work, not a separate nice-to-have.

### 1b. Backend Sentry — already a genuine config flip

- `sentry-sdk[django]>=2.3.1` (`backend/pyproject.toml:25`). Init in `config/settings/prod.py:69-80`
  and `dev.py:19-26`, both **gated on `if SENTRY_DSN:`** (env var, default `""`); `test.py` hard-disables.
- Prod: `environment=SENTRY_ENVIRONMENT` (Heroku sets `production`), `traces_sample_rate=0.1`,
  `send_default_pii=False`, `before_send=scrub_event` (name/DOB/PINs/tokens/Stripe IDs, recursive incl.
  stacktrace locals). Release from `SENTRY_RELEASE`/`HEROKU_SLUG_COMMIT`.
- 8 manual capture sites (scheduling, email, push, subscriptions) — none attach user identity; the one
  `capture_message` includes only `household.id` (opaque PK, fine).
- **Flip today:** unset `SENTRY_DSN` on Heroku → off at next restart. Nothing to build.
- Minor: `dev.py` init omits the `before_send` scrubber (dev-only DSN; low risk, worth aligning whenever
  touched).

### 1c. Google Analytics / everything else — NOT present, anywhere

Definitive scan of mobile `package.json` + `Podfile.lock` + src, backend deps + code, and landing HTML:
**no** Google Analytics/gtag/Measurement Protocol, Firebase (any flavor), Segment, Amplitude, Mixpanel,
PostHog, Branch, AppsFlyer, Adjust, Facebook SDK, or `expo-tracking-transparency`. GA is not wired and
nothing here assumes it should be. Sentry is the entire third-party telemetry surface.

---

## 2. The Kids-Category fork

### If KIDS Category

Apple Guideline 1.3 (verified current wording): Kids Category apps **may not include third-party
analytics or third-party advertising** and **may not send personally identifiable information or device
information to third parties**. Limited exception: third-party analytics only if the service does **not
collect or transmit the IDFA or any identifiable information about children (name, DOB, email), their
location, or their devices** — explicitly including device/network info that could be combined to
identify.

- **Google Analytics: effectively cannot ship in a Kids Category app.** GA4/Firebase's core mechanism is
  device-scoped identifiers (app-instance ID, device model, IP-derived geo) — exactly what the exception
  excludes. Kids-app rejections over Firebase/GA presence are well documented (App Review flags the SDK,
  not just the config). Independent of Apple, COPPA treats persistent device identifiers as personal
  information on a child-directed service. Treat GA as **prohibited under Kids Category — a binary
  decision, not a configurable one.** Any product-metrics need would have to be met with **first-party
  events to our own backend** (operator's own collection; still data-minimized and disclosed).
- **Mobile Sentry: must be *disabled*; removal from binary only if forced.** Even our aggressively
  scrubbed config still transmits device model/OS and the ingestion IP to a third party, so a literal
  reading of 1.3 says it doesn't meet the exception — the safe engineering default is OFF for a kids
  build. Per `APP_STORE_SUBMISSION.md` §8 (still accurate): disable-via-flag is OTA (~0.5d); stripping
  the pods is a binary (~1d + new build + TestFlight) and only needed if a reviewer objects to SDK
  *presence*. Whether a fully-neutered Sentry could qualify under the exception is a **COPPA-counsel
  call, not an eng call** (see §5).
- **Backend Sentry: unaffected by Kids Category.** Guideline 1.3 restricts SDKs *in the app*; server-side
  error tracking on our own infrastructure isn't an in-app third-party SDK. COPPA still governs event
  *contents* — the scrubber + `send_default_pii=False` are the controls, and Sentry's org-level "prevent
  storing of IP addresses" setting should be enabled either way (console step, Leke).
- Compliant kids posture, summarized: **zero third-party analytics; mobile Sentry init-gated OFF and no
  DSN inlined; backend Sentry stays with scrubbing + IP-storage off; first-party events only if metrics
  are wanted.** (Plus the external-link parental gate from §8 — separate workstream.)

### If NOT Kids (4+/general)

- Sentry as configured is the right shape and already COPPA-conscious: keep `sendDefaultPii=false`,
  **never** add `setUser` for child-profile sessions, keep the two scrubbers mirrored, and fix the prod
  env gap so production reports as `production` @ 0.1 tracing (today's 100%-tracing-on-child-sessions is
  itself a data-minimization sore spot).
- **COPPA doesn't go away with the category.** The app has under-13 profiles regardless; COPPA applies to
  the child-directed portions of a mixed-audience service. If GA (or any third-party analytics) is ever
  wanted: it must not run during child-profile sessions (or be configured to collect no persistent
  identifiers), it must appear in the direct notice + privacy policy, and it intersects the currently
  unenforced `consent_third_party_disclosure` flag (COPPA sweep Issue #8). Practical recommendation:
  first-party events, or third-party analytics gated to parent/admin contexts only — which is exactly
  what the wrapper in §4 enables.
- Privacy nutrition labels must list whatever ships (Richard's workstream, `APP_STORE_SUBMISSION.md`).

---

## 3. Flip-ready design (map, not build)

### What's inherently build-time vs genuinely flip-able

| Thing | Flip class |
|---|---|
| Sentry SDK presence in the iOS binary (RNSentry pods, expo plugin) | **Build-time.** New EAS build + TestFlight. Only needed if a reviewer objects to presence. |
| Whether mobile Sentry *initializes* (DSN + gate) | **OTA.** JS-only; init already guarded. |
| Environment tag, sample rates, scrub list | **OTA.** |
| Backend Sentry on/off | **True runtime flip today** (Heroku `SENTRY_DSN` unset + restart). |
| GA in a kids app | **Not a flip at all — a prohibited-SDK decision.** Never wire it "off by default" into a kids-bound binary. |

### Honesty caveat on "runtime flip" for mobile

`EXPO_PUBLIC_*` vars are **inlined at bundle time**. So the mobile "flip" is: change one env value →
publish an OTA. No code change, but it *is* an `eas update`, not a server-side toggle. A true remote
kill-switch would need the flag served from the backend (e.g. piggybacked on an existing bootstrap
fetch) with the wrapper calling `Sentry.close()` when it flips — possible later, but init-before-network
ordering makes it a v2. **Recommended v1: env-var gate + OTA publish**, which matches the release cadence
anyway.

### The single gate

- **Mobile:** one var, `EXPO_PUBLIC_TELEMETRY_ENABLED`, read in exactly one place (the wrapper, §4).
  Semantics: initialize **only if explicitly `'true'` AND a DSN is present**. **Fail-closed** — a missing
  var means OFF. (Today's behavior is DSN-presence-decides, which fails open whenever a DSN leaks into a
  bundle; for a compliance gate the default must be off.)
- **Move the mobile env source of truth to EAS environment variables** (`eas env`) — set
  `EXPO_PUBLIC_ENV`, `EXPO_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_TELEMETRY_ENABLED` per environment so both
  `eas build` and `eas update` resolve identically and publishes stop depending on the local `.env`. This
  single change also permanently fixes the prod `environment: development` / 100%-tracing gap.
- **Backend:** already gated by `SENTRY_DSN`; no rename needed (optionally document it as the backend
  half of the same switch).

### What each Kids-Category outcome then costs

| Outcome | Action | Mechanism |
|---|---|---|
| Kids | Set `EXPO_PUBLIC_TELEMETRY_ENABLED=false` (and drop the DSN) in EAS env → publish OTA | OTA, ~minutes once wrapper exists |
| Kids + strict reviewer | Also remove `@sentry/react-native` + expo plugin, rebuild | Binary, ~1 day + TestFlight |
| Not kids | Leave `true`; env-tagging fix ships with the same EAS-env move | OTA |

---

## 4. Componentization — the telemetry wrapper (shape only)

**Location:** `mobile/src/services/telemetry.ts` — alongside `api.ts` / `push.ts`, the only file allowed
to `import * as Sentry from '@sentry/react-native'`.

```ts
// src/services/telemetry.ts — sole owner of the SDK + the gate
const enabled = process.env.EXPO_PUBLIC_TELEMETRY_ENABLED === 'true'; // fail-closed

export function initTelemetry(): void;            // gate + DSN check; no-op when disabled
export function wrapRoot<P>(Root: C<P>): C<P>;    // Sentry.wrap or identity
export function captureException(e: unknown, ctx?: CaptureContext): void;
export function captureMessage(msg: string, level?: SeverityLevel): void;
export function addBreadcrumb(crumb: Breadcrumb): void;
// future, same gate: export function trackEvent(name: string, props?: Record<string, JsonValue>): void
//   → first-party endpoint (kids-safe) or a swappable adapter (GA/PostHog) for non-kids builds
```

- The ~22 existing call sites swap their Sentry import for the wrapper — mechanical, OTA-able, no
  behavior change (Sentry calls are already no-ops when uninitialized; the wrapper's value is the single
  gate, the import choke-point, and the future `trackEvent` seam).
- Add an ESLint `no-restricted-imports` rule forbidding `@sentry/react-native` outside
  `src/services/telemetry.ts`, so the choke-point can't erode.
- Binary-strip scenario then touches exactly one file + `package.json`/`app.json` — the componentization
  is what makes the worst case cheap.
- **Backend:** already effectively componentized (settings gate + `sentry_scrub.py`); manual capture
  sites are no-ops without init, so no wrapper needed there.

---

## 5. Needs COPPA COUNSEL (not product/eng)

1. **The Kids-Category decision itself** — including whether HouseHeld is "child-directed" vs
   "mixed-audience" under COPPA, which sets obligations regardless of Apple's category. (Existing open
   item, `APP_STORE_SUBMISSION.md` §5.)
2. **Whether a fully-scrubbed Sentry qualifies for 1.3's limited analytics exception** — the sticking
   point is device model/OS in events and the ingestion IP ("information about… their devices"). Eng
   default if unanswered: disabled in a kids build.
3. **Sentry's COPPA classification** — "service provider integral to the service" vs a third-party
   disclosure requiring the (currently unenforced) `consent_third_party_disclosure` toggle to actually
   gate it (sweep Issue #8; 2025 amendment).
4. **Any future third-party analytics in a non-kids listing** — whether it can run at all given under-13
   profiles, and what the direct notice / privacy policy must add.

**Product/eng decisions (not counsel):** the gate-var design, EAS-env migration, wrapper build, and the
env-gap fix — all safe under either Kids outcome and all reduce today's actual data flow.

---

## 6. Suggested sequencing (when unlocked — nothing done now)

1. **EAS env migration + fail-closed gate + env-gap fix** — one small OTA-able PR; correct under either
   outcome; ends the local-.env dependency. (Console halves: `eas env` setup, Sentry "don't store IPs" —
   Leke.)
2. **Telemetry wrapper + call-site migration + lint rule** — mechanical OTA-able PR; makes the eventual
   flip a one-line env change.
3. **Kids-Category answer lands** → flip the var (OTA) or leave it; binary strip only if App Review
   forces it.

**STOP — recon only. No changes made. HOLD.**
