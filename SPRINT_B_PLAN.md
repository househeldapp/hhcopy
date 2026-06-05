# Sprint B — EAS Migration to HouseHeld LLC + TestFlight 1.0.5

**Status:** Apple unblocked (2026-06-04). Bryson's Apple account converted to an
Organization (**HouseHeld LLC**); Leke is an **Admin** team member, so
`eas credentials` works interactively — the old Individual-account blockers
(ASC key insufficient, `.p12` export workarounds) are gone.

This file is the **plan of record** (no canonical B-spec existed before — it was
defined across chat sessions; this is the reconstruction, verified against the
repo). Step names come from the original migration commit `5071bdc`:
**B-1/B-2** = project repoint, **B-3** = env vars + credentials, **B-4** = build,
**B-5** = submit, **B-8** = 7-day rollback (old project kept alive).

---

## Identifiers

| Thing                      | Value                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------ |
| Old Expo project (ben-147) | `@househeld-ben-147/househeld` · id/updateURL `a89563ed-3280-4c68-8a68-02bd31854b7f` |
| **New Expo project (org)** | `@househeld/househeld` · id/updateURL `dded0aa9-7cc6-4474-b360-de762e3eed8e`         |
| Apple Team                 | `A47HC88C6D` (verify it survived the Individual→Org conversion)                      |
| ASC App ID                 | `6769126579` (verify it's now under HouseHeld LLC)                                   |
| Bundle ID                  | `com.benmore.househeld` (unchanged; lives in the **native** `ios/` project)          |
| Runtime version            | `exposdk:54.0.0` (hardcoded; both 1.0.4 and 1.0.5 share it)                          |
| Leaked ASC key to rotate   | `A2VSWNL5PA` (issuer `0f8748ef-…`)                                                   |

**Workflow note:** this is a **bare** workflow — `mobile/ios/` is committed (22
files). EAS builds from the native project, so `app.json`'s `ios.*` fields
(bundleId, entitlements) are **ignored** at build time; the native
`ios/HouseHeld/HouseHeld.entitlements` + Xcode project are the source of truth.
`app.json`'s `owner`/`updates.url`/`extra.eas.projectId` still drive EAS Update +
project association.

---

## Branch state

- `feature/sprint-b-eas-migration` (the old local branch) was **55 behind develop,
  1 ahead** — its one unique commit `5071bdc` only repoints `app.json`.
- **A1** re-applied it cleanly onto current develop as `feature/sprint-b-org-cutover`
  (cherry-pick was conflict-free), **stripping** the stray `RECORD_AUDIO` permission
  the config doctor had injected. Open as **draft PR #256 — DO NOT MERGE**.

---

## OTA continuity (the critical mechanic)

**The update URL + projectId are baked into each binary at build time.** An
installed binary polls whatever project it was built against — there is no
in-place switch.

- **1.0.4** (live on the tester's device) was built against **ben-147 / `a89563ed`**
  → polls that `production` channel. Every OTA shipped to date (incl. S1b-mobile
  PIN-lockout `ea90fc36` and S1c axios `3f574126`) went there, so 1.0.4 is current
  through S1c.
- **1.0.5** will be built against **org / `dded0aa9`** → polls a _different_ project.

| Phase                       | 1.0.4 device (`a89563ed`)                             | 1.0.5 device (`dded0aa9`) |
| --------------------------- | ----------------------------------------------------- | ------------------------- |
| Now                         | receives OTAs (current = S1c)                         | —                         |
| Cutover (A1) merged to main | **freezes at S1c** (main now OTAs to the org project) | —                         |
| 1.0.5 built + installed     | retire `a89563ed` after the 7-day B-8 window          | receives all future OTAs  |

**Gap risk = negligible.** The 1.0.5 binary is built from `main`, which already
contains S1b-mobile + S1c in source — so the new binary's baseline equals
everything 1.0.4 has. Between cutover and install, the 1.0.4 device just sits on
the S1c update (no crash, no regression). **Therefore: do not merge A1 (#256) to
main until 1.0.5 is built AND installed** — that collapses the gap to ~zero.
Keep `a89563ed` alive 7 days (B-8) as rollback.

---

## 1.0.5 binary manifest — cut once

| Item                                       | Native?        | In binary now?  | Ride 1.0.5?                                            | Source           |
| ------------------------------------------ | -------------- | --------------- | ------------------------------------------------------ | ---------------- |
| Org cutover (owner/url/projectId)          | manifest       | no              | **yes** (A1)                                           | `5071bdc`        |
| `expo-image-manipulator` 1080px/0.8 resize | **add**        | no (A2 adds)    | **yes**                                                | DEFERRED.md:189  |
| `expo-image` disk cache (Approvals thumbs) | **add**        | no (A2 adds)    | **yes**                                                | DEFERRED.md:192  |
| `aps-environment` entitlement (push)       | native         | **A2 added it** | **yes**                                                | risk #4          |
| Expo Push (`expo-notifications`)           | —              | **already in**  | no add — credentials only                              | —                |
| Firebase / FCM                             | —              | n/a             | **no — never adopted (Expo Push)**                     | —                |
| Stripe **live** publishable key            | build-time env | test            | **no — keep test for TestFlight**; flip at real launch | S1 audit #13/#28 |
| Expo SDK 54 → 56                           | major          | no              | **no — separate, bigger lift**                         | DEFERRED.md:41   |

Net new native deps for 1.0.5 = **`expo-image-manipulator` + `expo-image`** (both
added in A2, guarded — see below), plus the `aps-environment` entitlement.

### Lock 2 — native-module guard (A2)

`expo-image-manipulator` is the exact module that crashed prod via OTA before
(native module absent from the shipped binary). A2 adds both native deps but
guards every reference behind `requireOptionalNativeModule` (`src/utils/nativeImage.ts`):

- `resizeForUpload()` runs the resize only when the manipulator native module is
  linked; otherwise returns the original uri (A-lite). Never throws.
- `<CachedImage>` uses expo-image (disk cache keyed on the stable S3 path, not the
  rotating signed URL) only when expo-image is linked; otherwise RN `<Image>`.
- Tested: **1.0.4-shaped runtime (module absent) → resize skipped / RN Image used,
  native never invoked, no crash.**

This makes A2 safe to merge to develop (and OTA to 1.0.4) before 1.0.5 exists.

---

## Version mechanism (for B-4)

`eas.json` uses `appVersionSource: remote` + production `autoIncrement: true`, so
the version/build lives in EAS's per-project store (app.json `1.0.0` is an ignored
placeholder). **`1.0.4` is the iOS buildNumber** on the ben-147 project.

The **org project's remote version store starts empty**, and App Store Connect
requires the new build's CFBundleVersion to **exceed** the existing 1.0.4 on the
shared app record. So B-4 must set it explicitly before the first org build:

```
eas build:version:get -p ios     # confirm current (empty on the org project)
eas build:version:set -p ios     # set 1.0.5
```

`autoIncrement` alone on a fresh project could collide with 1.0.4 → ASC rejects.

---

## Credential flow (B-3b) — Leke's terminal

Prereq: checked out on `feature/sprint-b-org-cutover` (app.json → org project),
Node 22, `cd mobile`, EAS account with Admin on the `househeld` org.

```bash
eas whoami && eas project:info        # @househeld/househeld, id dded0aa9-...

# B-3b — iOS credentials, interactive Apple login (now works with org Admin):
eas credentials -p ios
#   profile: production
#   → Build Credentials → log into Apple (HouseHeld LLC) → GENERATE
#       Distribution Certificate + Provisioning Profile
#   → Push Notifications → GENERATE an APNs Key   ← all Sprint E needs
#   (stored server-side on the org project dded0aa9)

# Fresh ASC API key (mint under the org; rotate out the leaked A2VSWNL5PA):
#   ASC → Users & Access → Integrations → App Store Connect API → generate
#   (role: App Manager) → download AuthKey_<NEWID>.p8 (one-time)
export EXPO_ASC_API_KEY_PATH="$(pwd)/credentials/AuthKey_<NEWID>.p8"
export EXPO_ASC_KEY_ID="<NEWID>"
export EXPO_ASC_ISSUER_ID="<org issuer id>"

# B-4 — build the 1.0.5 binary against the org project:
eas build:version:set -p ios          # set 1.0.5 (org store starts empty)
eas build -p ios --profile production

# B-5 — submit to TestFlight:
eas submit -p ios --profile production --latest

# Only AFTER a successful submit verifies the new key: revoke A2VSWNL5PA in ASC.
```

---

## Critical-path ordering & who-does-what

**Claude (no Apple access — code/config/OTA/git):**

- **A1** ✅ cutover branch + draft PR #256 (held, RECORD_AUDIO stripped).
- **A2** ✅ native deps + guards + 1080px resize + `<CachedImage>` + `aps-environment`
  entitlement + this plan + Firebase scrub → normal PR to develop.
- **A4** _(after B-5 + install)_ flip OTA to the org project, merge #256, then run
  the B-8 retirement + scrub the leaked-key refs (`.claude/settings.local.json:335-337`
  - `docs/testflight-submit-v2-2026-05-18.log`).

**Leke (terminal — credentials need Apple login):**

- **B1** verify Team `A47HC88C6D` + app `6769126579` survived the org conversion.
- **B2 (B-3b)** `eas credentials -p ios` → dist cert + provisioning profile + APNs key.
- **B3** mint fresh ASC key under the org (revoke `A2VSWNL5PA` only after B-5 verifies it).
- **B4** `eas build:version:set` 1.0.5 → `eas build -p ios --profile production`.
- **B5** `eas submit` → install 1.0.5 from TestFlight → smoke (incl. push + photo resize).
- **B6** give Claude the go → A4.

**Sequence:** A1+A2 (done) → B1 → B2/B3 → B4/B5 → install+smoke → A4 (OTA cutover + merge #256) → 7-day B-8 window → retire ben-147.

## B-9 — First-launch push verification (migration artifact)

Push registration (#260, merged `72d0505`, released #261 `6f2a93d` on 2026-06-05
12:57 BST) is JS that runs on authenticated entry to the `(app)` shell
(`app/(app)/_layout.tsx:17` → `registerActiveProfileForPush`), decoupled from
`notifications_enabled`. "Working push" for the kid-request banner needs the whole
chain: **register on `(app)` entry → token POSTed (`push.ts:82`) → backend
`notify_admins` on `kid_request` (`chores/views.py:280`) → APNs deliver.** The OS
prompt fires **only when permission is `undetermined`** (`push.ts:65`) — a
previously-*denied* device gets silent no-push and no re-nag (settings-toggle is the
re-entry path); a previously-*granted* device registers with no visible prompt.

**Verify without watching a phone** (the telemetry #260 added makes this deterministic):

```bash
# 1. Prod device_tokens — who registered, when (token value NOT printed)
heroku run --app househeld-prod-api --no-tty "python manage.py shell -c \
  \"from apps.notifications.models import DeviceToken as D; q=D.objects.select_related('profile').order_by('created_at'); print('TOTAL',q.count()); [print(t.profile_id,t.profile.name,t.profile.role,t.platform,t.created_at.isoformat()) for t in q]\""

# 2. Sentry — registration ran / failed (needs SENTRY_AUTH_TOKEN or the dashboard)
#    look for breadcrumb 'push-register attempt' and captures
#    'push: token fetch returned empty' / tag area=push-registration

# 3. EAS OTA — MUST query the project the binary polls (1.0.4=ben-147, 1.0.5=ORG dded0aa9).
#    From a checkout whose app.json points at the org project (feature/sprint-b-org-cutover, #256):
eas update:list --branch production --limit 6   # Node 20+; EAS_PROJECT_ID env is IGNORED — app.json wins
```

**Interpretation:** Bryson token present → past registration, push will fire → ok to
proceed. Absent but ASC shows him on 1.0.5 → he hasn't double-launched (OTA not
applied) **or** prior-denied (→ "Settings → Notifications") **or** the OTA isn't on
the org channel his binary polls. Rule out the publish gap (step 3) **before**
messaging him.

> ### Verification log — 2026-06-05 (pre-A4, ben-147 checkout)
> - **device_tokens (prod):** **3 rows — Dad(admin)/Jack/Lily, all iOS active,
>   created 12:11–12:12 BST.** All **predate** #260's merge (12:43) → registered via
>   the *old manual toggle* path, **not** the #260 fix. **No Bryson token.** One test
>   household (almost certainly Leke's seed). → **Cannot "go A4 on data alone."**
> - **Sentry:** **NOT CHECKED** — no `sentry-cli` / `SENTRY_AUTH_TOKEN` in the session.
> - **EAS:** queried **ben-147** (`a89563ed`, the 1.0.4 project — all this checkout can
>   reach). Production latest = **#258 (Sprint B A2)**; **#260/#261 is NOT published
>   there**, nor on preview (1 month stale). `cc2d6da2` is **not a valid EAS group
>   UUID** and not a git SHA in-repo — it resolves to nothing. The **org project
>   `dded0aa9`** (what 1.0.5 polls) is **unreachable from here** and, per the A4 row
>   above, doesn't receive OTAs until the cutover. **Open:** is #260 *embedded* in the
>   1.0.5 build (built after 06-05 12:43?) or pending an org-project OTA? Decisive
>   facts live on `dded0aa9` — check from the org checkout.

## Top risks

1. **Team ID / app-record drift** on org conversion → verify B1 first (prevents a failed submit).
2. **Merging A1 to main early** → freezes 1.0.4 OTA before 1.0.5 exists (#256 is a draft for this reason).
3. **Version collision** → org project starts empty; `eas build:version:set` 1.0.5 (don't rely on autoIncrement).
4. **APNs entitlement** → fixed in A2 (native `aps-environment: production`); verify push works in 1.0.5 smoke.
5. **Native-module OTA crash** → mitigated by the Lock 2 guards; verify resize/expo-image actually engage in 1.0.5 smoke (a wrong native-module name would silently fall back to A-lite, not crash).
