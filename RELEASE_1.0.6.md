# Release 1.0.6 — next native-binary cut

**Scope:** everything that requires a **new native binary build** (a new
TestFlight/EAS build — cannot ship via OTA, see CLAUDE.md SDK policy), plus the
work we want to coordinate with that cut. These items lift together at the next
binary, so they are scoped and tracked here rather than scattered across
`DEFERRED.md`.

**Why a separate doc from `DEFERRED.md`:** `DEFERRED.md` holds genuine
someday-parks (low-priority debt with no committed release). This file is the
**committed next-binary scope** — the shopping list for the 1.0.6 cut. Different
purpose, different lifecycle: items leave this file when 1.0.6 ships.

> Status: planning. No binary cut scheduled yet. SDK 54→56 is the long pole.

## Binary-blocked items (must ride the new build)

| #   | Item                                                            | Type             | Detail                                                                                                                                                                                                                                                                                    |
| --- | --------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Expo SDK 54 → 56 upgrade**                                    | code             | The long pole. Closes the bulk of the deferred mobile Expo-tree transitives (`@xmldom/xmldom`, `node-forge`, `lodash`, `ws`, `yaml`, `postcss`, …) whose only `fixAvailable` is this major. New native binary required. See `DEFERRED.md` § dependency sweep.                             |
| 2   | **Lottie native module** (`lottie-react-native` + `lottie-ios`) | code             | Adding a native module — can only land in a binary build, never OTA. Prerequisite for the animated cartoon welcome (#5). Not needed if #5 ships as static SVG instead.                                                                                                                    |
| 3   | **`expo-image` + `expo-image-manipulator` resize**              | code             | Photo-approvals cache stability + reward-image size (resize to ~1080px/80%, content-hash disk cache). Both are native modules → binary. See `DEFERRED.md` § "Photo Approvals cache stability".                                                                                            |
| 4   | **Integer build numbers** (decouple from marketing version)     | chore            | Move CFBundleVersion to `1`, `2`, … instead of the dotted `1.0.x` scheme that `autoIncrement` walks in lockstep with the marketing version. Do at the cut. See `SPRINT_B_PLAN.md` tech-debt note.                                                                                         |
| 5   | **Real cartoon welcome — FLAGSHIP**                             | code **+ ASSET** | Replace the OTA emoji-and-gradient `WelcomeDecor` (cranked to its playful ceiling in the 1.0.5 OTA, PR #304) with a genuine cartoon illustration — a Lottie animation (needs #2) or a static SVG illustration set (needs `react-native-svg`, also a native module) on `/(setup)/welcome`. |

### ⚠ #5 art-asset dependency (content, not code)

The cartoon welcome is blocked on a **design ASSET**, not just code:

- **Source the asset first** — either a LottieFiles pick (license-checked) or commissioned art.
- **Owner: Bryson / Richard** to source it before build can start.
- Decision gate: **Lottie (animated)** → also pull in #2; **SVG (static)** → pull in `react-native-svg` instead, #2 not required.

## Candidates to coordinate with the cut (not binary-blocked)

| #   | Item                                                                          | Type | Ship vector                                                     | Detail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | ----------------------------------------------------------------------------- | ---- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | **Compliance failure-audit writes roll back with their transaction** (T-1 P1) | code | **backend / OTA-able (Heroku)** — does _not_ require the binary | `confirm_stripe_vpc` / `export_profile_data` write their failure record _inside_ the `@transaction.atomic` block, so a failed VPC charge / data export rolls back with no persisted audit trail (COPPA/FTC defensibility gap). Fix = write the failure record outside the atomic block (+ invert the flagged regression assertions). Full detail + resolution options in `DEFERRED.md` § "Compliance failure-audit writes…". **Listed here as a candidate to bundle with the 1.0.6 release for coordination — it can also ship independently via a Heroku release at any time and need not wait for the binary.** |

## Notes

- Items 1–5 are a single binary; ship them in one cut to amortize the build +
  review + TestFlight cycle.
- C1 is backend and OTA-deployable on its own — bundling it is a coordination
  choice, not a technical dependency. If it becomes urgent before the cut, ship
  it via a standalone Heroku release and check it off here.
- When 1.0.6 ships, retire this file (or archive it) and fold any survivors back
  into `DEFERRED.md`.
