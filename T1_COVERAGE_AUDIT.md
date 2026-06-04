# T-1 — Test Coverage Audit (Phase A)

**Date:** 2026-06-04
**Status:** Phase A (audit) complete; targets + sequencing **LOCKED** (Leke 2026-06-04). Phase B (writing tests) not started — **paused for Sprint B B2–B5 (Apple credential flow)**, which preempts T-1 per the standing rule.

## Headline: coverage % is inversely correlated with risk

- **Backend: 69%** (clears the 60% gate) — but the gate **masks** that the two lowest-covered apps are the money/COPPA/data paths: **compliance 30–36%**, **allowance 38%**.
- **Mobile: 14% statements** — and the **0%-covered files are the security-critical ones**: every `api.ts` interceptor and every store.

The S-1 security work itself is **well covered** (PIN lockout, erasure/S3 cleanup, anon data-cap). The remaining gaps are the *throttle firing tests* and the *mobile UI consumers* of those guards.

---

## Backend gap map (237 tests, 69.06% total, gate 60%)

### Per-app coverage (lowest-risk-adjusted first)

| App | Coverage | Note |
|-----|----------|------|
| **compliance** | services **30%** / views **36%** | VPC charge/confirm + stripe_webhook + data export — money + COPPA, mostly untested |
| **allowance** | views **38%** | zero test files; money-adjacent |
| **notifications** | views **42%** / push **33%** | device register/prefs/send |
| **rewards** | views **47%** | only image-upload tested; redeem/CRUD untested |
| **scheduling** | recurrence **30%** | instance-generation date math |
| **gamification** | services 51% / views 62% | XP/streak math |
| chores | views 81% / services 85% | strong |
| subscriptions | views 82% / services 81% | strong |
| users | views 86% | strong |
| onboarding | views **93%** | strongest |

### Critical-path gaps

| # | Critical path | Covered | Gap | Sev |
|---|---------------|---------|-----|-----|
| 1 | Compliance **Stripe VPC webhook** (`compliance/views.py:148`) | ❌ NONE | money + COPPA consent; signature-reject + `coppa_vpc` routing untested | **P0** |
| 2 | Compliance **VPC services** (initiate/checkout/confirm, `services.py:99-373`) | ❌ NONE | $0.50 parental-consent charge/confirm logic, 0% | **P0** |
| 3 | Compliance **data export / DSAR** (`export_profile_data`) | ❌ NONE | S-1 data-subject-access obligation | P1 |
| 4 | Auth **token refresh / rotation / blacklist / logout** (`SafeTokenRefreshView`) | ❌ NONE | security path, zero tests | **P1** |
| 5 | **Reward redeem + CRUD** (`rewards/views.py:113-248`) | ❌ weak | spends user points; only image-upload tested | **P1** |
| 6 | **Allowance** viewset | ❌ NONE | money-adjacent; no test files | **P1** |
| 7 | Gamification **XP/streak math** + Scheduling **recurrence** | ❌ NONE | award correctness + instance generation, asserted only indirectly | P1 |
| 8 | `_claim()` **image-key migration** (temp→permanent S3 key) | ⚠️ partial | upload + cron-purge tested; the in-claim migration slice not asserted | P1 |
| 9 | Throttle **firing** (#15 signup_claim, #16 feedback) | ⚠️ wiring-only | scope opt-in asserted; 429 never fires (test settings empty the rate) | P2 |

**Strong / no action:** `_claim()` surface (partial-state + invalid-DOB rollback + idempotency + chore/reward parity), subscriptions webhook (signature + idempotency + all events), chore lifecycle, **S-1 PIN lockout**, **S-1 erasure** (profile delete → S3 cleanup + REST-DELETE-via-compliance), all 3 upload endpoints.

---

## Mobile gap map (90 tests, 32 suites, ~14% statements)

Per-file: `photos.ts` **100%**, `nativeImage.ts` **100%**, `CachedImage` **100%** — but `auth.ts` **17%**, `api.ts` **12.5% (0% funcs)**, `src/stores` **5.9%**.

| # | Critical path | Covered | Gap | Sev |
|---|---------------|---------|-----|-----|
| 1 | **`api.ts` interceptors** | ❌ NONE (0% funcs) | 401 single-flight refresh, 403 admin-token re-prompt discrimination, 402 lapsed — every authed request flows through these | **P0** |
| 2 | **PIN UI no-local-fallback-on-429** (MasterPinGate, profile-select) | ❌ NONE | the S1b guarantee (server lockout must NOT degrade to local PIN validation); service 429 is tested, the UI enforcement isn't | **P0** |
| 3 | **Stores** (profileStore/authStore/entitlementStore) | ❌ NONE | zero direct store tests; hold auth session, PIN validation, entitlement state | **P0/P1** |
| 4 | auth **login / logout / token storage** | ❌ NONE | secure-store persistence/clearing untested | **P0** |
| 5 | auth **register / checkEmail** | ❌ NONE | onboarding entry | P1 |
| 6 | PIN UI **429 message render** (AdminPinPrompt) | ❌ NONE | uses formatLockoutMessage, never rendered in a test | P1 |
| 7 | Approvals / chore-lifecycle UI | ⚠️ partial | photo-load + accept + refresh covered; full approve/reject thinner | P2 |

**Strong / no action:** `photos.ts` + `resizeForUpload` (100%), `nativeImage`/`CachedImage` guards (100%), `pinLockout` util, `verifyPinLockout` service (429 + 200 no-regression), the setup-editor parity suite.

---

## Locked targets + sequencing (Phase B)

Risk ordering confirmed by Leke; **no reprioritization**.

**Sequence:** backend P0 (compliance VPC) → mobile P0 (api interceptors + PIN-UI no-fallback guard) → backend P1 → mobile P1 → P2.

**Backend** — raise the gate **60% → 75%**, concentrated on risk:
1. **P0** Compliance VPC webhook + services → 30% → **85%** (mock `construct_event` + PaymentIntent).
2. **P1** Auth refresh/blacklist; Reward redeem/CRUD → **80%**; Allowance → **75%**.
3. **P1** Gamification XP/streak + scheduling recurrence (pure-logic, cheap, high correctness value).
4. **P2** Throttle-firing fixture for #15/#16; `_claim()` image-migration assertion.

**Mobile** — target **critical-path** coverage, not total %:
1. **P0** `api.ts` interceptors → **~90%** (mock axios adapter) — highest-value mobile target.
2. **P0** PIN UI no-local-fallback-on-429 (MasterPinGate + profile-select render tests) — proves the S1b guarantee end-to-end.
3. **P0/P1** Store unit tests (profileStore, authStore, entitlementStore).
4. **P1** auth login/logout/token-storage; register entry.

**Rationale:** backend P0 + mobile P0 alone close the genuine security/money/COPPA exposure; the rest is correctness hardening. Total % is a poor metric here (the 69% backend gate and 14% mobile number both mislead) — Phase B is scored by critical-path coverage, not the headline number.
