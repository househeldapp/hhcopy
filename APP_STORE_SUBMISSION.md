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

---

## 8. Kids-Category engineering-impact map (escalation reference)

The Kids-Category decision is the top strategic unknown because it _can_ force
non-OTA work. Mapped against the actual codebase, the impact is small — **because
the expensive part, COPPA verifiable parental consent (VPC), is already shipped**
(`(auth)/vpc-verification.tsx`, `(auth)/direct-notice.tsx`, the $1 Stripe charge).

### Headline

**Worst case (forced Kids Category) ≈ 2 OTA-able engineering days, no forced
binary. General/4+ ≈ ~0 (just privacy labels + policy, Richard's).** This
de-asterisks "engineering is essentially done except PERF-2."

### If FORCED into Kids Category — exact code delta

**(a) Sentry (the only restricted SDK — no ads/other trackers).** Single guarded
`init` in `app/_layout.tsx`; 22 call sites, all safe no-ops when uninitialized.

- Disable init via a runtime flag → **OTA**, ~0.5 day. Stops all data flow.
- Fully remove the dependency (only if a reviewer flags SDK _presence_) →
  **binary**, ~1 day, and loses prod crash telemetry on that build.
- Realistic: disable-via-flag (OTA) satisfies review; removal is optional.

**(b) Parental gate — smaller than first estimated.** Apple wants an adult gate
before **purchases / external links**. Trigger-point audit:

| Trigger                                                                  | Gated today?                                                                                                                                            |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `(setup)/payment.tsx` → Stripe Checkout ($1 trial = the VPC card charge) | **Already adult-gated** — requires a real credit card AND _is_ the COPPA verifiable-parental-consent step, in parent onboarding before any kid profile. |
| `(admin)/subscription/subscribe.tsx` → Stripe Checkout (sub mgmt)        | **Admin-area + card-requiring** — effectively gated.                                                                                                    |
| `(app)/profile/index.tsx` → `Linking.openURL(PRIVACY/TERMS)`             | **Genuinely open** — plain web links, potentially kid-reachable.                                                                                        |
| `(auth)/direct-notice.tsx` → `Linking.openURL(PRIVACY/TERMS)`            | Parent consent flow (pre-account) — low concern.                                                                                                        |

→ The **payment/checkout paths need no net-new gate** (the card requirement +
VPC consent are the adult gate). The only genuinely-open actions are the
**privacy/terms `Linking.openURL` web links**. A single `openGatedURL` helper
(adult challenge → then `Linking.openURL`) wrapping those few call sites covers
it. **Pure RN → OTA. ~0.5–1 day** (down from 1–2). If a strict reviewer also
wants the gate before checkout, the same helper drops in there cheaply (+~0.25d).

**(c) COPPA consent / data-collection gating — already done** (VPC + direct
notice). ~0 new eng. ✅ **(d) Behavioral ads — none.** ✅

### Net

| Path              | Engineering                                                        | OTA vs binary                                                       |
| ----------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------- |
| General / 4+      | **~0 days** (labels + policy are Richard's)                        | n/a                                                                 |
| **Kids Category** | **~1.5–2 days**: external-link gate ~0.5–1d + Sentry-disable ~0.5d | **All OTA.** Binary only if _optionally_ stripping Sentry entirely. |

**No forced binary** — the gate + Sentry-off ship OTA, and the Kids-Category
selection itself is an App Store Connect setting, not a build change. Only
operational cost: losing crash telemetry on a Sentry-disabled build.

### Also worth asking first

Does HouseHeld even _have_ to be Kids Category? It's a **parent-managed**
setup/admin app (parents create the account, pay, configure; kids participate via
PIN'd profiles). Many comparable family/chore apps ship **4+ general**. If
Richard/legal can justify 4+ general, the cost is ~0. The numbers above are the
_ceiling_, not the expectation.

### Escalation one-liner

> "Kids Category ≈ ~2 OTA engineering days — a small adult gate on a few
> privacy/terms web links (the payment path is already card-gated by VPC) plus
> disabling Sentry (lose crash telemetry). No forced binary, no rework — COPPA
> VPC is already shipped. General/4+ ≈ just the privacy labels + policy. Which
> posture, and must we even be Kids Category?"
