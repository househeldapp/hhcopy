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

> Status: **partially shipped.** A binary WAS cut on **2026-06-10** (version
> 1.0.5, build 1.0.6, commit `21636080`) and it carried items **3** and **6** —
> both are struck through below. **Items 1 and 4 remain open.** SDK 54→56 is
> still the long pole and is deliberately NOT scoped into a submission cut.

## Binary-blocked items (must ride the new build)

| #   | Item                                                            | Type             | Detail                                                                                                                                                                                                                                                                                    |
| --- | --------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Expo SDK 54 → 56 upgrade**                                    | code             | The long pole. Closes the bulk of the deferred mobile Expo-tree transitives (`@xmldom/xmldom`, `node-forge`, `lodash`, `ws`, `yaml`, `postcss`, …) whose only `fixAvailable` is this major. New native binary required. See `DEFERRED.md` § dependency sweep.                             |
| 2   | ~~**Lottie native module**~~ — **DROPPED 2026-06-09**           | code             | Its only purpose was the cartoon welcome (#5), which shipped OTA as Views + Reanimated instead (no Lottie, no react-native-svg, no external art asset — Leke's CSS/SVG concept ported via `feature/welcome-hero-animated`). Do not add unless a future feature independently needs it.    |
| 3   | ~~**`expo-image` + `expo-image-manipulator` resize**~~ — **SHIPPED 2026-06-10** | code             | **Already in the 1.0.5 (build 1.0.6) binary — commit `21636080` (#348), built 2026-06-10.** Both deps were added to `package.json` in `de5079c` (#257, "Sprint B 1.0.5 prep — guarded native deps") and are autolinked by `use_expo_modules!`, so they compiled into that binary. The committed `ios/Podfile.lock` is stale and lists neither — EAS regenerates it on the build server, so absence there is not evidence. Consumed via the runtime guards in `src/utils/nativeImage.ts` (`requireOptionalNativeModule`) from `src/services/photos.ts` (1080px/0.8 upload resize) and `src/components/ui/CachedImage.tsx` (query-stripped `cacheKey` disk cache). |
| 4   | **Integer build numbers** (decouple from marketing version)     | chore            | Move CFBundleVersion to `1`, `2`, … instead of the dotted `1.0.x` scheme that `autoIncrement` walks in lockstep with the marketing version. Do at the cut. See `SPRINT_B_PLAN.md` tech-debt note.                                                                                         |
| 5   | ~~**Real cartoon welcome — FLAGSHIP**~~ — **OFF THIS MANIFEST 2026-06-09** | code | **Shipped OTA, no binary needed.** Leke's animated concept (house + orbiting badges + blobs + sparkles + entrance/pulse sequence) is pure geometric art — ported as composed Views + `@expo/vector-icons` glyphs + Reanimated (all in the 1.0.5 binary). No Lottie, no `react-native-svg`, no external art asset. Replaces `WelcomeDecor`. See the welcome-hero PR. |

| 6 (NEW) | ~~**App icon** (home-screen icon is the scaffold placeholder)~~ — **SHIPPED 2026-06-10**  | chore            | **No longer a placeholder — the real icon is in the 1.0.5 (build 1.0.6) binary.** Generated in commit `c23c6a3` (#347, "real app icon from the SVG vector master"), squash-merged as `21636080` (#348) and built 2026-06-10. Verified on disk: `AppIcon.appiconset/App-Icon-1024x1024@1x.png` is 1024×1024, **no alpha**, solid **#2563EB** (sampled `(37,99,235)` at corner and center), white HouseHeld house/HH mark — matching the locked spec below exactly; byte-identical to `assets/images/icon.png` (SHA-256 `a94cdc60…`) and to the blob at the build commit. Companions regenerated in the same commit: `adaptive-icon.png` (1024², alpha) and `notification-icon.png` (96², alpha). Original entry retained below for the spec of record. — `assets/images/icon.png` + `adaptive-icon.png` + `notification-icon.png` were flat Feb-24 placeholders (the "blank blue square"), ALSO baked into the committed `ios/HouseHeld/Images.xcassets/AppIcon.appiconset`. Binary-only (icons compile into the .ipa/AAB; OTA cannot touch them). **Asset gate: RESOLVED 2026-06-09 — master = `docs/archive/assets/househeld_logo.svg`** (faithful 1024pt vector of the mark, verified 0.47% edge-only divergence vs the in-app 512, zero geometry difference; no design-file sourcing needed). Locked production spec (Leke): **iOS** SVG → white fill → composite on **#2563EB** full-bleed 1024 **no-alpha** · **Android adaptive** white-on-transparent foreground sized to the inner ~66% safe zone + `backgroundColor` **#2563EB** · **notification icon** white glyph, same batch · regenerate the iOS appiconset · bump buildNumber at the cut. Fallback (documented, do not prefer): `assets/images/househeld-logo-upscaled-1024.png` — verified-faithful GPT upscale (0.00% geometry drift), softer edges (~3× AA band vs vector), baked white bg. |

## Candidates to coordinate with the cut (not binary-blocked)

_None outstanding._

- ~~C1 — Compliance failure-audit writes roll back with their transaction (T-1 P1)~~ → **✅ shipped independently 2026-06-08 (PR #308, Heroku v63).** It was backend/OTA-able and never needed the binary; cleared off this manifest so the 1.0.6 scope stays accurate. See `DEFERRED.md` § "✅ RESOLVED — Compliance failure-audit…".

## Notes

- ~~Items 1–5 are a single binary; ship them in one cut to amortize the build +
  review + TestFlight cycle.~~ — **superseded 2026-06-10:** items 3 and 5 and 6
  already shipped (5 via OTA, 3 and 6 in the 1.0.6 binary). What actually
  remains is item **1** (SDK 54→56) and item **4** (integer build numbers).
- When 1.0.6 ships, retire this file (or archive it) and fold any survivors back
  into `DEFERRED.md`.
