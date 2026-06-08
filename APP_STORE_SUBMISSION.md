# App Store Submission Checklist — HouseHeld 1.0.5 (iOS)

The non-code launch gate. What Apple requires for the App Store Connect (ASC)
listing, each marked **fillable now** / **needs content or asset** / **🔴 blocked
on Richard (legal/COPPA)** / **decision needed**. Not the content itself — the map.

Grounding (from `mobile/app.json` + `eas.json`):

- App: **HouseHeld**, bundle **`com.benmore.househeld`**, version **1.0.5**, build **1**, runtime `exposdk:54.0.0`
- ASC app record exists: **ascAppId `6769126579`**, Apple ID `House-Held@outlook.com`
- Permissions declared: camera + photo-library usage strings present (chore photos)

---

## 1. App identity & binary — ✅ mostly ready

| Item                                                    | Status                                                                                                                                                                                       |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App name "HouseHeld", bundle id, SKU, primary language  | ✅ set / ASC record exists                                                                                                                                                                   |
| Version string `1.0.5` + build number                   | ✅ (build auto-increments via EAS `production` profile)                                                                                                                                      |
| Signed production build uploaded to ASC                 | ✅ process exists (`eas submit` / TestFlight already in use)                                                                                                                                 |
| **Export compliance** (`ITSAppUsesNonExemptEncryption`) | ⚠ **fillable now** — app uses only standard HTTPS/TLS → declare "exempt." Set `ios.config.usesNonExemptEncryption=false` in app.json to skip the per-build prompt. **Not yet set — add it.** |
| App icon (1024×1024, no alpha)                          | ✅ `assets/images/icon.png` — verify 1024 + no transparency                                                                                                                                  |

## 2. Listing metadata — needs content (Bryson/marketing), not blocked

| Item                        | Status                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------ |
| Subtitle (30 char)          | needs content                                                                        |
| Promotional text (170 char) | needs content                                                                        |
| Description                 | needs content                                                                        |
| Keywords (100 char)         | needs content                                                                        |
| Primary/secondary category  | **decision needed** — Lifestyle vs Productivity, AND the Kids-Category question (§5) |
| Support URL                 | 🔶 **needs a live page** — none in the app today; required field                     |
| Marketing URL (optional)    | optional                                                                             |
| Copyright                   | ✅ fillable now ("© 2026 Benmore…")                                                  |

## 3. Screenshots — needs assets (produce from the 1.0.5 build)

Apple requires, per the current ASC matrix (verify at submission — Apple changes it):

| Device class                                           | Status                                                                                                                                            |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **iPhone 6.9"** (e.g. 16 Pro Max) — **required**       | 🔶 capture needed                                                                                                                                 |
| **iPhone 6.5"/6.7"** — required if not covered by 6.9" | 🔶 capture needed                                                                                                                                 |
| iPhone 5.5" (legacy)                                   | only if still requested                                                                                                                           |
| **iPad 13"**                                           | 🔶 **only if the app supports iPad** — **confirm iPad support first** (decision/verify); if iPhone-only, set the destination accordingly and skip |
| App preview video (optional)                           | optional                                                                                                                                          |

Note: screenshots can't show a fabricated UI; must be real 1.0.5 screens. Good
candidates: welcome (now cranked), chore setup (91-preset catalog), approvals.

## 4. App Privacy ("nutrition labels") — 🔴 BLOCKED ON RICHARD (COPPA-sensitive)

This is the critical gate. Apple requires a per-data-type declaration that must be
**legally accurate and match the privacy policy** — and HouseHeld collects data
**from/about under-13 children**, so it must be reviewed by Richard/legal, not
guessed by engineering. The data map (engineering input → Richard confirms the
"linked to identity / used for tracking / purpose" columns):

| Data we handle                         | Surface                                                       |
| -------------------------------------- | ------------------------------------------------------------- |
| Email + password                       | account owner (User)                                          |
| Child name, date of birth, avatar, PIN | Profiles (under-13 data → COPPA core)                         |
| Payment info                           | Stripe COPPA VPC ($1 verification charge) — handled by Stripe |
| Photos                                 | chore-completion photos → S3                                  |
| Push token / device id                 | expo-notifications                                            |
| Crash/diagnostics                      | Sentry (PII-scrubbed: `sendDefaultPii:false` + scrub hook)    |
| COPPA consent records                  | compliance audit log                                          |

🔴 **Richard owns:** the final App Privacy answers, the **"Data Used to Track You"**
declarations (Apple ATT), and confirming **none of the child data is used for
tracking/ads**. Must be consistent with the privacy policy (§6).

## 5. Age rating & Kids Category — 🔴 decision + legal (Richard/Bryson)

| Item                               | Status                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Age-rating questionnaire           | needs answering (no objectionable content → likely 4+)                                                                                                                                                                                                                                                                                                     |
| **Made-for-Kids / Kids Category?** | 🔴 **major decision** — if submitted to the Kids Category, Apple **prohibits/limits third-party SDKs** (Sentry analytics, and ad/track SDKs) and **requires a parental gate**. HouseHeld is parent-set-up + kid-participation; whether it enters the Kids Category materially changes allowed SDKs. **Richard/Bryson + legal must rule** before answering. |
| Parental gate (if Kids Category)   | depends on the above                                                                                                                                                                                                                                                                                                                                       |

## 6. Legal — 🔴 blocked on Richard

| Item                       | Status                                                                                                                                                                 |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Privacy Policy URL**     | 🔴 **REQUIRED**, especially for child data. No policy URL in the app today. Richard/legal must publish; the ASC field + an in-app link become fillable once it exists. |
| Terms / EULA               | Apple's standard EULA unless custom — Richard's call                                                                                                                   |
| COPPA compliance statement | 🔴 Richard — ties to §4/§5                                                                                                                                             |

## 7. App Review (Apple reviewers) — fillable now

| Item                                        | Status                                                                                                                                                                                             |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Demo account** for review                 | 🔶 **fillable now** — create a test household (admin + a child profile) so reviewers can exercise the flow without signing up                                                                      |
| **App Review notes**                        | 🔶 **fillable now** — must explain the **COPPA VPC $1 Stripe charge** (reviewers will see a charge during signup; document that it's a refunded verification charge) and how to reach kid features |
| Sign-in required? contact info              | ✅ fillable now                                                                                                                                                                                    |
| Attachments (e.g. consent-flow walkthrough) | optional, helps review                                                                                                                                                                             |

---

## Summary — what's blocked vs movable now

**Fillable / startable now (no decisions):**

- Export-compliance flag (§1) — quick app.json add.
- Demo account + App Review notes incl. the Stripe-VPC explanation (§7).
- Screenshot capture from the 1.0.5 build (§3) — pending the iPad-support confirm.
- Listing copy (§2) — Bryson/marketing can draft; not blocked, just unwritten.
- Confirm the 1024 icon + set copyright.

**🔴 Blocked on Richard (the real gate — all interlock):**

1. **App Privacy nutrition labels** (§4) — COPPA-sensitive, must match policy.
2. **Privacy Policy URL** (§6) — required, must be published.
3. **Kids-Category decision** (§5) — gates allowed SDKs (Sentry/Stripe) + parental gate.

**Decisions needed (product):** primary category; iPad support (changes screenshot
matrix); Kids-Category posture (with Richard).

**Bottom line:** the listing's mechanical fields and review prep can be staged now;
the **privacy/COPPA cluster (§4–§6) is the critical path and is Richard's** — and
the Kids-Category answer should be settled first because it cascades into SDK
choices and the parental-gate requirement.
