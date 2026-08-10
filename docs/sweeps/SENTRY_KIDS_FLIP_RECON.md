# Sentry telemetry flip for Kids Category — plugin block + native surface recon

**Date:** 2026-08-10 · **Posture:** read-only recon → tier-0/1 build · **Tier:** 0/1 (config + docs; no
runtime code, no native change, no dependency change)
**Companion:** `docs/EAS_TELEMETRY_ENV.md` (the EAS console half) ·
**Predecessor:** `docs/sweeps/ANALYTICS_SENTRY_FLIP_RECON.md` (2026-07-07, mapped the telemetry surface)

**Verdict up front:** the stale `@sentry/react-native/expo` plugin block is **inert** — it has never run in
any build — the JS gate is **genuinely fail-closed**, and there is **no native Sentry initialization
anywhere** in the shipped binary path. The Kids-Category 1.3 claim ("mobile telemetry off, nothing sent to
Sentry") holds. The plugin block is nevertheless a **latent build-failure landmine** and is removed here.

**Context:** App Store Guideline 1.3 bars a Kids Category app from sending PII or device information to
third parties. Mobile Sentry therefore goes off for the submission build, via
`EXPO_PUBLIC_TELEMETRY_ENABLED=false` + clearing `EXPO_PUBLIC_SENTRY_DSN` on the EAS **production**
environment (Leke's dashboard step). **Backend Sentry (Heroku `SENTRY_DSN`) stays ON and untouched** — it is
first-party operator collection and catches most issues, since the app is API-driven.

---

## 1. The `@sentry/react-native/expo` plugin block

Was at `mobile/app.json:57-63`, configured with organization `benmore` and project `147-househeld-app` —
the wrong org since the DSN unification (`docs/sweeps/SENTRY_MOBILE_DSN_UNIFICATION_RECON.md`).

### 1a. Does it run at build time? **No.**

Repo-specific evidence, strongest first:

| Evidence                                                    | Detail                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Empirical: plugin output has never been in a build**       | The block landed in `d79d21a` (2026-03-26). `mobile/ios/HouseHeld.xcodeproj/project.pbxproj` was last modified in `20774d0` (2026-06-05) — _after_ that — and contains **no** `Upload Debug Symbols to Sentry` phase; the `Bundle React Native code and images` phase (`pbxproj:221`) invokes `react-native-xcode.sh` directly with **no `sentry-xcode.sh` wrapper**. There is **no `mobile/ios/sentry.properties`**. |
| **Behavioural: the committed native project is authoritative** | The branded-splash release (`b6c8d79`, #607) hand-edited tracked `ios/HouseHeld/SplashScreen.storyboard` + `Images.xcassets/SplashScreen*` alongside `app.json`, and shipped binary-only. If EAS regenerated `ios/` from `app.json`, those hand-edits would be discarded.                                                                                                                                        |
| **Config: bare/generic workflow**                            | `mobile/ios` is tracked (22 files incl. `Podfile`, `Podfile.lock`, `pbxproj`, `xcworkspace`); `mobile/.gitignore` does not ignore it (`ios/.gitignore` ignores only `/Pods/`); there is **no `.easignore`** in `mobile/` or at repo root. EAS therefore builds the committed project — `pod install` + xcodebuild, no prebuild.                                                                                   |
| **No prebuild hook**                                         | `mobile/eas.json` declares no `prebuildCommand` on any profile. `package.json`'s `prebuild` script is npm-lifecycle-inert (there is no `build` script for it to prefix) and is not one of EAS's `eas-build-*` hooks.                                                                                                                                                                                             |

The block did resolve and evaluate cleanly (verified read-only via `expo config --type prebuild`), so it
_would_ have applied on any `expo prebuild`. A loaded gun, not a fired one.

### 1b. Does it inject native Sentry init? **No — and it could not, as configured.**

`node_modules/@sentry/react-native/plugin/build/withSentryIOS.js` gates the AppDelegate mod on
`useNativeInit`, which **defaults to `false`**:

```js
const appDelegateCfc = useNativeInit ? modifyAppDelegate(xcodeProjectCfg) : xcodeProjectCfg;
```

`app.json` passed only `organization` and `project` — never `useNativeInit` — so even a full prebuild would
not have inserted `RNSentrySDK.start()`.

Confirmed independently at the native layer:

- **`mobile/ios/HouseHeld/AppDelegate.swift` contains zero Sentry references** — no `import RNSentry`, no
  `RNSentrySDK.start()`, no `SentrySDK.start`. It is the plain Expo template.
- `RNSentrySDK.m` starts only via an explicit `+start` / `+startWithConfigureOptions:` call (which reads a
  `sentry.options.json` resource from the main bundle). **Nothing calls it.**
- The only ObjC auto-hook in the entire pod is `RNSentryTimeToDisplay +initialize`, which allocates two
  empty dictionaries and nils a static — no network, no SDK start, and it only fires if that class is
  touched.

**There is no native init path that bypasses `src/services/telemetry.ts`.**

### 1c. Source-map upload / `SENTRY_AUTH_TOKEN` — could it fail the build?

**Not today** (no phases exist → nothing runs → no token needed; which is exactly why builds have been green
with a wrong-org block sitting in `app.json` since March). **Yes, if the block ever applied:**

- `scripts/sentry-xcode.sh` — a non-zero `sentry-cli` exit prints `error: sentry-cli - …` and sets
  `exitCode=1` → **build fails**, unless `SENTRY_DISABLE_AUTO_UPLOAD=true` or `SENTRY_ALLOW_FAILURE=true`.
- `scripts/sentry-xcode-debug-files.sh` — emits `error: sentry-cli - …` on failure, which xcodebuild
  surfaces as an error.

`@sentry/cli@3.3.4` is installed transitively, so it would get far enough to attempt the upload and fail on
auth. Wrong org (`benmore`) + no `SENTRY_AUTH_TOKEN` anywhere in `eas.json` = a build break triggered by the
first person to run `expo prebuild`, most likely during a binary cut. **This is the reason for the removal.**

Also latent, also retired by removal: if `SENTRY_ENVIRONMENT` were set in the build env, `withSentry` writes
a root `sentry.options.json`, which `sentry-xcode.sh` copies into the app bundle as a resource — the one
file `RNSentrySDK.start` would read. Neither the var nor the file exists.

---

## 2. What is baked into the tracked `mobile/ios/` project

| Item                             | Status                                                                                                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sentry build phases              | **None.** The shell phases are: RN bundle, Podfile.lock sanity check, `Pods-HouseHeld-frameworks.sh`, `Pods-HouseHeld-resources.sh`, the Bonjour/local-network strip, and expo-configure-project. |
| `AppDelegate.swift`              | Clean Expo template — no Sentry import, no init.                                                                                                                                |
| `pbxproj` Sentry references      | Exactly two, both CocoaPods-generated resource-copy entries for `Sentry.bundle` (`pbxproj:283`, `:306`).                                                                         |
| `ios/sentry.properties`          | Does not exist.                                                                                                                                                                 |
| `sentry.options.json`            | Does not exist.                                                                                                                                                                 |
| `Podfile.lock`                   | `RNSentry (8.6.0)` → `Sentry (9.8.0)`, autolinked from `node_modules`. Compiled in. **Deliberately unchanged.**                                                                  |
| App's own `PrivacyInfo.xcprivacy` | `NSPrivacyCollectedDataTypes` **empty**, `NSPrivacyTracking` **false** — consistent with telemetry off.                                                                          |

---

## 3. The JS gate is fail-closed

`mobile/src/services/telemetry.ts`:

```ts
export function telemetryEnabled(): boolean {
  return process.env.EXPO_PUBLIC_TELEMETRY_ENABLED === 'true' && resolveDsn() !== undefined;
}
export function initTelemetry(): void {
  if (initialized || !telemetryEnabled()) return;
  Sentry.init({ … });
}
```

- Requires the **exact string** `'true'` **AND** a non-placeholder DSN. Unset flag → off even with a DSN
  bundled; cleared DSN → off even with the flag true. Both dashboard actions are independently sufficient.
- `Sentry.init` is called from exactly one place: `app/_layout.tsx:28` (module scope). `wrapRoot`
  (`_layout.tsx:163`) returns the **identity function** when uninitialized, so `Sentry.wrap` is never
  applied, and `reactNavigationIntegration()` is constructed _inside_ `init()` so it is never instantiated.
- **Import surface re-verified:** `@sentry/react-native` is imported by `src/services/telemetry.ts` **only**
  (plus three test files, which the ESLint override exempts). No deep imports, no `sentry-expo`, no second
  `Sentry.init`. Everything else mentioning Sentry in `src/`/`app/` is comments or privacy-notice copy.
- The `no-restricted-imports` wall (`.eslintrc.js:37-58`) holds. Note the override for the three
  TextInput-wrapper files **re-declares** the Sentry restriction rather than dropping it — keep it that way.
- The exported pass-throughs (`captureException`/`captureMessage`/`addBreadcrumb`) bind the SDK's own
  functions, which are no-ops with no client bound. All ~22 call sites are inert.

---

## 4. Pods stay in; present-and-uninitialized transmits nothing

**Transmission: none.** The Sentry transport is created inside `SentrySDK.startWithOptions`, reachable only
via JS `Sentry.init()` (gated off) or `[RNSentrySDK start]` (absent from AppDelegate). No client, no
transport, no DSN, no endpoint. The `SentryCrash` signal/exception handlers are installed by
`SentryCrashInstallationReporter` during SDK start — never reached, so not even a crash handler is armed.

**What a reviewer inspecting the binary would actually see:**

1. **Compiled Sentry code** — `Sentry` symbols linked into the binary plus a copied `Sentry.bundle`
   resource. Static presence only.
2. **★ `Sentry.bundle/PrivacyInfo.xcprivacy`** — the pod ships its own privacy manifest declaring
   `NSPrivacyCollectedDataTypeCrashData`, `PerformanceData` and `OtherDiagnosticData` (all `Linked: false`,
   `Tracking: false`, purpose `AppFunctionality`). Xcode **aggregates third-party SDK privacy manifests into
   the app's privacy report at archive time**, so the report for this binary lists crash/performance/
   diagnostic collection even though the SDK never initializes — while the app's own manifest declares
   nothing collected. **That inconsistency is the realistic path to a reviewer question.** Two options, both
   Leke's/Bryson's/Richard's call, not CC's: (a) keep the dep and be ready to answer "SDK linked, never
   initialized, no DSN in the bundle"; or (b) drop `@sentry/react-native` in this binary, since a cut is
   happening anyway and that is when removal is cheapest. **Open decision.**
3. **`EXConstants.bundle/app.config`** — a plaintext JSON of the public app config, written at build time by
   `expo-constants/scripts/get-app-config-ios.sh` → `getAppConfig.js`. Before this change it embedded
   `["@sentry/react-native/expo",{"organization":"benmore","project":"147-househeld-app"}]` — a third-party
   analytics vendor's org and project name, in clear, inside a Kids-Category submission. **Removed by this
   change** (verified: the resolved public config now contains no `sentry` and no `147-househeld-app`; the
   only remaining `benmore` hits are the bundle identifier `com.benmore.househeld`).
4. **No DSN string.** With `EXPO_PUBLIC_SENTRY_DSN` cleared on EAS, `process.env.EXPO_PUBLIC_SENTRY_DSN`
   inlines as `undefined`, so the DSN is absent from the JS bundle — which is what makes the bundle-grep
   verification in `docs/EAS_TELEMETRY_ENV.md` possible (with a positive control, and minding the Hermes
   UTF-16 gotcha).

`_internal.autolinkedModules` still lists `@sentry/react-native`, as expected while the dep and pods remain.
`_internal` is stripped from the public config, so it is **not** embedded in the IPA.

---

## 5. Change set

**Repo (this PR) — tier 0/1, no runtime code:**

1. `mobile/app.json` — delete the `@sentry/react-native/expo` plugin block. **This intentionally changes
   `app.json`**, which recent releases have verified as an unchanged protected file; the only diff is the
   block removal plus the now-required trailing-comma fix on the preceding array element.
2. `docs/EAS_TELEMETRY_ENV.md` — correct the production column (was `TELEMETRY_ENABLED=true` + prod DSN),
   strike the now-dangerous local-`.env` "Stopgap", and add a **Kids-Category flip** section recording the
   production values, the local-`.env` landmine, the verification steps, and how to restore the plugin block.
3. This document.

**Why remove rather than fix the org:**

- **"Fix the org" is not actionable from the repo.** Post-DSN-unification, mobile Sentry points at Bryson's
  project, whose Sentry **org slug** appears nowhere in this repo (only the DSN, which lives on EAS). Any
  value written here would be a guess.
- **It buys nothing.** The plugin's only jobs are source-map/dSYM upload and writing `sentry.properties`.
  With telemetry off there is no mobile Sentry project receiving events, so symbolication has no consumer —
  and under Kids Category that stays true indefinitely.
- **It retires the §1c build-failure risk permanently.**
- **It drops `benmore` / `147-househeld-app` from the IPA's plaintext `app.config`** (§4.3).
- **Removal cannot break the build.** It is a no-op today by construction (§1a); it touches no
  `Podfile`/`Podfile.lock`/`node_modules`/native file; `tsc` and ESLint do not read `app.json`.
- **Reversible in one commit** — restore steps are recorded in `docs/EAS_TELEMETRY_ENV.md`.

**Purely EAS dashboard actions (Leke; no repo change):** see
`docs/EAS_TELEMETRY_ENV.md` → _Kids-Category flip_.

**★ NO OTA.** `main` carries three deliberately un-OTA'd releases (#607 branded splash, #611/#612 Kids 1.3
gates, #613/#614 forgot-master-PIN toast). The flip lands with the next binary. Technically an
`eas update --environment production` would also disable telemetry on installed binaries, but publishing one
from `main` would ship that held JS — so the reason for "no OTA" is the standing hold, not a technical limit.

---

## 6. Open items (not CC's to close)

- **Leke:** the two `eas env` actions on the **production** environment, and the preview decision.
- **Leke:** post-build bundle-grep + device check that nothing reaches either Sentry project.
- **Leke / Bryson / Richard:** the §4.2 privacy-manifest aggregation question — keep the dormant pod and
  explain it, or drop the dependency in this binary.
- **Pre-existing, unrelated:** `mobile/ios/HouseHeld/Supporting/Expo.plist` carries a whitespace-only
  working-tree diff (a trailing newline removed by a local `pod install`). Left out of this PR.
