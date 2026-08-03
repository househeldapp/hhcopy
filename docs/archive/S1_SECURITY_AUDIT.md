# S1 — Security Audit (Launch-Readiness, Phase A)

**Date:** 2026-06-04
**Branch:** `develop`
**Scope:** Full-stack security audit of the HouseHeld Django backend (`househeld-prod-api`) + Expo/React-Native mobile app. **Audit only — no code changed.**
**Method:** Six parallel read-only investigations (one per category below), each running live tooling (`manage.py check --deploy`, `gitleaks detect`, `pip-audit`, `npm audit`) plus source tracing.

---

## TL;DR

The codebase is **security-aware and in good shape** — Argon2 hashing, JWT rotation + blacklist, scoped throttles on auth endpoints, private S3 with signed URLs, enforced Stripe webhook signatures, a genuinely capable `compliance` app, and a clean `check --deploy`. **No P0 blockers in the Django config, auth, secrets, or Stripe layers.**

The two **real launch blockers (P0)** are both in the **data-erasure lifecycle**: deleting a child profile leaves their photos orphaned in S3 indefinitely, and the ordinary REST `DELETE` path bypasses the compliance/audit pipeline entirely. Both are CCPA/GDPR/COPPA erasure failures involving images of minors.

| Severity | Count | Meaning |
|----------|-------|---------|
| **P0** — launch blocker | **2** | Must fix before launch |
| **P1** — fix before launch | **11** | Fix before launch (incl. 3 Leke-actions) |
| **P2** — post-launch acceptable | **15** | Track, fix opportunistically |

**Headline Leke-actions (Claude cannot do these):** rotate the expired Vercel deploy token; rotate the `sk_test_` key that leaked into a local settings file; confirm 3 Heroku config vars; run the Stripe live-flip checklist.

---

## Master Findings Table (ranked by severity)

| # | Finding | Sev | Effort | Fix in | Cat |
|---|---------|-----|--------|--------|-----|
| 1 | **S3 photo erasure gap** — deleting a child profile cascades DB rows but leaves all chore-completion photos (images of minors) in Bucketeer forever (`compliance/services.py:625` TODO). The right pattern is already used elsewhere in the repo. | **P0** | M | CODE | 5 |
| 2 | **REST `DELETE /profiles/{id}` bypasses compliance** — `ProfileViewSet.perform_destroy` (`users/views.py:376`) calls `instance.delete()` directly: no audit entry, no S3 cleanup, no deletion-request record. Defeats erasure even after #1 is fixed. | **P0** | S | CODE | 5 |
| 3 | **Master-PIN brute-force** — `VerifyMasterPinView` (`users/views.py:190`) has no scoped throttle → falls to 1000/hr default. 4-digit PIN = 10k combos; master PIN gates admin-context tokens. Online brute-force feasible. PINs are hashed (good). | **P1** | S | CODE | 2 |
| 4 | **Profile-PIN brute-force + empty-PIN bypass** — `ProfileViewSet.verify_pin` (`users/views.py:378`) no throttle, also accepts master PIN as override (second brute-force oracle); `check_pin` returns `True` when no PIN set (`models.py:211`). | **P1** | S | CODE | 2 |
| 5 | **Django 5.2.13 → 5.2.14** — 3 current advisories (PYSEC-2026-50/54/55) on the prod API framework processing untrusted input. Same-minor, non-breaking. | **P1** | S | CODE | 4 |
| 6 | **axios bump (mobile)** — direct, heavily-used HTTP client; multiple high-sev prototype-pollution/SSRF/CRLF advisories. Pure-JS bump → **OTA-shippable**, no native rebuild. Also closes `follow-redirects`. | **P1** | S | CODE | 4 |
| 7 | **COPPA consent recorded but not enforced** — no gate blocks creating/using an under-13 child profile (chores, photos) before VPC consent; `coppa_consent_given` is advisory data only. | **P1** | M | CODE + LEGAL | 5 |
| 8 | **`FULL_ACCOUNT` deletion never implemented** — enum defined (`compliance/models.py:106`) with no consumer. No parent/account erasure path exists → can't satisfy a full right-to-erasure request. | **P1** | M | CODE + LEGAL | 5 |
| 9 | **Retention cron orphans photos** — `purge_old_data` bulk-deletes `ChoreInstance` rows but never deletes their S3 keys (`purge_old_data.py:54`). Same orphaning as #1, on a schedule. | **P1** | S | CODE | 5 |
| 10 | **Pre-signup child PII before consent** — `AnonymousSession.data` JSON collects kids' names/structure during unauthenticated setup, before any account or consent exists (`onboarding/models.py:39`). 7-day TTL mitigates retention, not collection. | **P1** | M | LEGAL + CODE | 5 |
| 11 | **Vercel deploy token rotation** — `VERCEL_TOKEN` GitHub secret documented as a short-lived ~8h CLI token (`docs/SESSION_LOG_2026-04-16_to_17.md:131,141`) that has long expired; prod auto-deploy may be broken. Token value not committed. | **P1** | Low | **LEKE** | 3 |
| 12 | **`sk_test_` key leaked to local file** — a real Stripe test secret key sits in plaintext in `.claude/settings.local.json:361` (gitignored, so gitleaks misses it). Rotate + remove. | **P1** | Low | **LEKE** | 3/6 |
| 13 | **Stripe live-flip: re-sync price IDs** — DB caches test-mode `stripe_price_id`/`product_id` via `sync_subscription_plans`. Live price IDs differ; checkout breaks if not re-synced after env swap. | **P1** (checklist) | Low | **LEKE** | 6 |
| 14 | **AnonymousSession AllowAny CRUD** — IDOR bounded by UUID4 entropy (acceptable); but unbounded row creation (100/hr/IP) and uncapped `data` JSONField size on PATCH (`onboarding/views.py:80`). | P2 | S | CODE | 2 |
| 15 | **`SignupAndClaimView` no scoped throttle** — heaviest write path in the app, AllowAny, only 100/hr default. Mass account/household creation. | P2 | S | CODE | 2 |
| 16 | **`FeedbackView` no scoped throttle** — AllowAny; relays to Benmore QA webhook carrying a server-side token (spam-amplifier). | P2 | S | CODE | 2 |
| 17 | **JWT `SIGNING_KEY = SECRET_KEY` (HS256)** — JWT signing reuses the Django master secret. Leak of `SECRET_KEY` → forge arbitrary JWTs. Lifetimes/rotation are otherwise good. | P2 | M | CODE + INFRA | 2 |
| 18 | **`ALLOWED_HOSTS` broad suffix defaults** — `.herokuapp.com` / `.vercel.app` suffix matches trust any app on those shared PaaS domains (`prod.py:18`). Not an open wildcard; low practical risk behind SSL. | P2 | 30min | CODE/LEKE | 1 |
| 19 | **pyjwt 2.12→2.13 / urllib3 2.6.3→2.7 / idna 3.11→3.15** — transitive/partially-reachable advisories; pure bumps, fold into the backend patch PR. pyjwt risk reduced by explicit `algorithms=["HS256"]` pin. | P2 | S | CODE | 4 |
| 20 | **Reward image orphaned on delete** — `Reward.image_url` holds an S3 key; no `perform_destroy` cleanup (`rewards/views.py`). | P2 | S | CODE | 5 |
| 21 | **VPC dev-bypass is heuristic** — gated behind `_stripe_key_is_placeholder()` key-sniffing rather than an explicit flag. Safe with a real key configured, but fragile. | P2 | S | INFRA/CODE | 5/6 |
| 22 | **DSAR export omits photo bytes** — export returns S3 key strings, not the images (`compliance/services.py:443`). Arguably incomplete data-portability. | P2 | S | CODE | 5 |
| 23 | **Webhook endpoints no dedicated throttle** — Stripe webhooks fall under 100/hr/Ip AnonRateThrottle; legitimate retry bursts could be dropped. Signature check is cheap & first, so no DoS-before-auth. | P2 | Low | CODE | 6 |
| 24 | **No explicit live/test mode guard** — app trusts whatever `STRIPE_SECRET_KEY` env provides; no assertion that key prefix matches the environment. | P2 | Low | INFRA/CODE | 6 |
| 25 | ~~**ASC API Key ID in committed log**~~ — **FALSE POSITIVE (resolved A4, 2026-06-05):** `docs/testflight-submit-v2-2026-05-18.log` is gitignored (`*.log`) and untracked on every ref (HEAD/develop/main) — it was never committed. The only real exposure was the key id in **local `.claude/settings.local.json`** (gitignored, never in the repo), now scrubbed. Key `A2VSWNL5PA` identifier only (`.p8` held by EAS, never committed); revoked by Leke at A4, rotated to `ZYS87CN7P3`. | P2 | ~~Low~~ Resolved | INFRA | 3 |
| 26 | **`gitleaks.toml` allowlists `docs/`** — future secrets committed under `docs/` won't be caught by the project config (default ruleset still would). This is why #25 sat unflagged. | P2 | Low | CODE | 3 |
| 27 | **`seed_demo` weak public creds** — `demoPassword123` / PIN `1234` (S105-ignored, demo-only, prod-disabled). Risk only if `seed_demo` is ever run against prod DB — deployment discipline. | P2 | None | CODE/process | 3 |
| 28 | **Expo SDK-54 dependency tree (~24 moderate + several high transitives)** — `@xmldom/xmldom`, `node-forge`, `lodash`, `ws`, `yaml`, `postcss`, etc. All build-time / dev / test-only, NOT in the shipped runtime bundle. `fixAvailable` = SDK-54→56 major upgrade (needs native rebuild). Defer per DEFERRED.md plan. | P2 | (defer) | CODE | 4 |
| 29 | **`SECRET_KEY` strength (prod)** — env-only, no committed default (correct, fail-closed). Must confirm the real Heroku value is ≥50 chars / random (W009 only fired on the audit dummy key). | P2 (verify) | 5min | **LEKE** | 1 |
| 30 | **`CORS_ALLOWED_ORIGINS` set in prod** — env-driven, empty default (fail-closed, no wildcard-with-credentials in prod). `CORS_ALLOW_ALL_ORIGINS=True` lives only in `dev.py`. Confirm Heroku var holds the real frontend origins. | P2 (verify) | 5min | **LEKE** | 1 |

---

## Category Detail

### 1. Django Security Posture — ✅ STRONG (no blockers)

`manage.py check --deploy` (run against `config.settings.prod` with a dummy key + sqlite) produced **zero real security warnings**. The single `security.W009` was an artifact of the dummy `SECRET_KEY` passed by the auditor, not the codebase. All other deploy-check warnings Django emits on misconfiguration (W004 HSTS, W006 nosniff, W008 SSL redirect, W012/W016 cookie-secure, W018 DEBUG, W019 X-Frame) were **absent**. The remaining 39 warnings are all `drf_spectacular.W001/W002` (OpenAPI schema docs) — no security relevance.

- **DEBUG:** hardcoded `False` in `prod.py:8` (literal, not env-flippable). `base.py:17` defaults False. Solid.
- **SECRET_KEY:** `env("SECRET_KEY")` with **no fallback default** — fail-closed (`base.py:23`). Reused as JWT `SIGNING_KEY` (see #17).
- **Security headers — all 8 present & correct** (`prod.py:24-33`): `SECURE_SSL_REDIRECT`, `SECURE_PROXY_SSL_HEADER` (correct for Heroku router), `HSTS` 1yr + subdomains + preload, `CONTENT_TYPE_NOSNIFF`, `X_FRAME_OPTIONS=DENY`, `CSRF_COOKIE_SECURE`, `SESSION_COOKIE_SECURE`.
- **CORS:** env-driven allowlist, empty default, `CORS_ALLOW_CREDENTIALS=True` but **no `CORS_ALLOW_ALL_ORIGINS` in prod** (that's dev-only). No wildcard-with-credentials bug.
- **`.env` not tracked**; `DEMO_RESET_ALLOWED` hard-disabled in prod (`prod.py:13`).
- **Findings:** #18 (ALLOWED_HOSTS suffixes), #29/#30 (Leke verifications). Positives observed beyond scope: Sentry `send_default_pii=False` + scrubber.

### 2. Auth + Endpoint Surface — ⚠️ PIN brute-force is the real gap

Default posture is sound: `DEFAULT_PERMISSION_CLASSES = IsAuthenticated` (`base.py:150`). Throttle stack = Anon 100/hr + User 1000/hr + Scoped (`base.py:155`).

- **`setup_image_upload` 30/hr throttle — VERIFIED ACTIVE.** `throttle_scope = "setup_image_upload"` is set on the view (`onboarding/views.py:120`) AND the rate is defined (`base.py:173`). Genuinely enforced in prod, cleanly disabled in tests.
- **Master PIN `1234` — VERIFIED DEMO-ONLY, not a backdoor.** Only occurrences are in `seed_demo.py:46`. `check_master_pin` compares only against that household's own hashed column — no global backdoor. Demo-reset endpoint is triple-gated and hard-disabled in prod.
- **Anonymous session UUID:** UUID4, 122 bits — not guessable/sequential. IDOR is bounded by entropy; the UUID is effectively a bearer credential held client-side. Acceptable.
- **JWT config — good:** access 15min, refresh 7d, `ROTATE_REFRESH_TOKENS=True`, `BLACKLIST_AFTER_ROTATION=True`, blacklist app installed. Only weakness is the shared signing key (#17).
- **Findings:** #3, #4 (P1 brute-force — the priority here), #14, #15, #16, #17 (P2).

### 3. Secrets + Credential Hygiene — ✅ history clean; 2 live-key/token actions

**Full-history `gitleaks detect` (v8.30.0, 669 commits) found NO live secret** — no `sk_live`/`sk_test`, `AKIA`, `whsec_`, `SECRET_KEY`, DB-creds, or `.p8`/`.pem` in any current file or anywhere in history. All app secrets are env-sourced with safe empty/placeholder defaults; the destructive demo-reset is prod-hard-disabled.

**But two items the in-repo scan can't see:**
- **#12 (P1):** a real `sk_test_` key in `.claude/settings.local.json:361` — gitignored, so gitleaks skips it. Rotate the test key + remove the literal.
- **#11 (P1):** the `VERCEL_TOKEN` GitHub secret was a short-lived token that has expired — rotate to a long-lived PAT.

**S105 demo-password assessment (asked for explicitly):** `demoPassword123` / `1234` in `seed_demo.py` authenticate only against a locally-seeded demo household, gate nothing external, and the runtime reset endpoint is prod-disabled. **Low/acceptable** — the only residual risk is running `seed_demo` against prod (don't). Findings: #11, #12, #25, #26, #27.

### 4. Dependency Vulnerabilities — triaged; 2 act-now, rest is noise or deferred

> **DEFERRED.md count correction:** the brief said 24 Dependabot findings; DEFERRED.md actually records a stale **22**-alert sweep (un-enumerated, 8 package names only). Fresh `npm audit` is authoritative: **32 mobile (1 low / 24 moderate / 7 high)** + **11 backend across 4 packages** (`pip-audit`).

**Act before launch (real, reachable, cheap):**
- **#5 Django 5.2.13→5.2.14** (backend, untrusted-input framework) — ships via normal Heroku release.
- **#6 axios** (mobile, direct HTTP client, high-sev) — pure JS, **OTA-shippable**, also closes `follow-redirects`.
- **#19 pyjwt/urllib3/idna** — fold into the same backend bump PR (free).

**Noise / deferred (with reasoning, #28):** the ~24 moderate Expo-tree alerts + high-sev transitives (`@xmldom/xmldom`, `node-forge`, `lodash`, `flatted`, `fast-uri`, `picomatch`, `ws`, `yaml`, `brace-expansion`, `postcss`, `uuid`) are all **build-time / dev / test-only — not in the shipped runtime bundle**. Their only fix is the SDK-54→56 major upgrade, which needs a **native binary rebuild** (can't OTA) — exactly why DEFERRED.md parks them for the next SDK consolidation. Not active runtime risk.

### 5. Data Protection — 🔴 the launch blockers live here

**S3/Bucketeer config itself is well-designed:** private bucket (`default_acl: private`), signed URLs (`querystring_auth: True`, `s3v4`), 1h expiry, `file_overwrite: False`, non-guessable keys (`chores/{household_id}/{ts}_{uuid4hex}.jpg`), DB stores keys not URLs. No finding on the storage config.

The risk is concentrated in the **object lifecycle** and **COPPA posture**:
- **#1 (P0):** profile deletion orphans child photos in S3 (acknowledged in-code TODO).
- **#2 (P0):** the standard REST delete bypasses the compliance/audit/S3 pipeline entirely.
- **#7–#10 (P1):** COPPA consent not enforced; no full-account erasure; retention cron orphans photos; pre-signup child PII collected before consent.
- **#20, #22 (P2):** reward-image orphaning; export omits photo bytes.

**The `compliance` app is genuinely strong** (immutable audit log, DSAR export + deletion machinery, Stripe-based VPC, retention cron) — well above typical for this stage. The gaps are specific holes in an otherwise solid framework, not a missing framework.

**PII inventory** (full table in working notes): high-sensitivity items are **child name** (`Profile.name`), **child DOB** (`Profile.date_of_birth`), **chore-completion photos** (images of minors, `ChoreInstance.photos`), plus pre-consent child data in `AnonymousSession.data`. Parent email/password/master-PIN are hashed where appropriate.

### 6. Stripe — ✅ webhook signatures enforced; mostly a live-flip checklist

- **Webhook signature verification — VERIFIED ENFORCED on BOTH endpoints** (`subscriptions/views.py:191`, `compliance/views.py:157`): non-POST→405; empty/placeholder secret→400; `construct_event` wrapped so both `ValueError` and `SignatureVerificationError`→400 **before any business logic**. No swallow-and-proceed. This is the critical control and it's correct.
- **PCI scope = SAQ-A:** card data never touches the backend (hosted Checkout + native PaymentSheet). Zero `card_number`/`cvc` handling anywhere.
- **Keys env-driven**, no live key committed. VPC dev-bypass safely gated (#21).
- **Findings:** #12 (test-key leak, shared with cat 3), #13 (price-ID re-sync), #23, #24. Full **live-mode flip checklist** below.

---

## Proposed Fix PR Scope (everything code-fixable)

Suggested as **2–3 focused PRs** into `develop` (per CLAUDE.md flow), security fixes to be covered by the Sprint T-1 test push:

**PR-S1a — Data erasure / S3 lifecycle (the P0 work)** _(backend)_
- #1 Delete S3 photo keys (chore + reward) before profile cascade in `compliance/services.delete_profile_data`.
- #2 Route `ProfileViewSet.perform_destroy` through the compliance erasure routine (single converged path: audit + S3 + deletion-record).
- #9 Add S3 key deletion to `purge_old_data` cron.
- #20 `perform_destroy` S3 cleanup for rewards.
- #8 Implement `FULL_ACCOUNT` deletion path (account/parent erasure).
- _Run `pytest` in self-audit before opening (backend PR)._

**PR-S1b — Auth hardening** _(backend)_
- #3 Scoped throttle (`master_pin_verify`) + attempt-counter/lockout on master-PIN verify.
- #4 Scoped throttle on profile-PIN verify; review empty-PIN auto-accept semantics.
- #15/#16 Scoped throttles on `SignupAndClaimView` + `FeedbackView`.
- #14 Cap `AnonymousSession.data` payload size on PATCH.
- (Optional) #17 distinct JWT `SIGNING_KEY` env var.

**PR-S1c — Dependency bumps** _(backend + mobile, possibly split)_
- #5 Django 5.2.13→5.2.14; #19 pyjwt/urllib3/idna bumps (backend, normal Heroku release).
- #6 axios bump (mobile, OTA-shippable via EAS Update).

**COPPA enforcement (#7, #10)** — needs a **legal/product decision first** (what to gate, how to obtain consent pre-collection) before code. Flag for Leke + counsel; don't unilaterally design the gate.

**Smaller P2 hardening** (#18, #21, #23, #24, #26, #22) — opportunistic, can batch later.

---

## Explicit Leke-Actions (Claude cannot do these)

| # | Action | Why | Urgency |
|---|--------|-----|---------|
| 11 | **Rotate `VERCEL_TOKEN`** GitHub secret to a long-lived PAT (vercel.com/account/tokens) | Documented short-lived token expired ~Apr 2026; prod auto-deploy may be broken | Before launch |
| 12 | **Rotate the Stripe `sk_test_` key** (Stripe Dashboard) and remove the literal from `.claude/settings.local.json:361` | Real test key written to disk in cleartext | Before launch |
| 29 | **Confirm Heroku `SECRET_KEY`** on `househeld-prod-api` is ≥50 chars / random | Feeds Django security + JWT signing; W009 fires if weak | 5 min |
| 30 | **Confirm Heroku `CORS_ALLOWED_ORIGINS`** is set to real frontend origins | Empty = all cross-origin browser calls blocked (fail-closed) | 5 min |
| 18 | **Pin Heroku `ALLOWED_HOSTS`** to exact prod domain(s) | Drop trust in shared `.herokuapp.com`/`.vercel.app` suffixes | Before launch |
| 25 | ✅ **DONE (A4, 2026-06-05)** — key `A2VSWNL5PA` revoked + rotated to `ZYS87CN7P3`; local `.claude` exports scrubbed. (The "committed log" was a false positive — gitignored/untracked all along.) | Identifier exposure (key material safe in EAS) | ~~Post-launch OK~~ Resolved |
| 13 | **Run the Stripe live-mode flip checklist** (below) | Test↔live price IDs differ; webhook secret regenerated per endpoint | At live flip |
| 7/10 | **Legal/product decision on COPPA** consent enforcement + pre-signup data collection | Compliance posture for under-13 data; not purely a code call | Before launch |

### Stripe Live-Mode Flip Checklist
1. Create **live** Product(s) + Prices (Monthly, Annual, $1 Trial Fee) — live IDs ≠ test IDs.
2. Register the **live webhook endpoint(s)** for prod URLs (`/api/subscriptions/webhook/`, `/api/compliance/stripe-webhook/` — confirm prefixes in `config/urls.py`); subscribe each to its event types.
3. Capture the **new `whsec_` signing secret** (different per endpoint; both handlers currently read one `STRIPE_WEBHOOK_SECRET` — point a single live endpoint at it or refactor to per-endpoint secrets).
4. Set Heroku vars: `STRIPE_SECRET_KEY`→`sk_live_`, `STRIPE_PUBLISHABLE_KEY`→`pk_live_` (also mobile `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` — **needs a new binary build, not OTA**), `STRIPE_WEBHOOK_SECRET`→live, `STRIPE_PRICE_ID_*`→live IDs, `PAYMENT_WEBSITE_URL`→prod.
5. **Re-run `manage.py sync_subscription_plans`** against live (after live env vars are set) so DB rows hold live price/product IDs — else checkout references nonexistent test prices.
6. Send a live test webhook from the Dashboard; confirm both endpoints return 200 with signature verification passing.

---

## Investigation Coverage Notes

- All 6 categories investigated with live tooling + source tracing; no files modified.
- `pip-audit` was installed transiently into the uv venv for the scan (not added to `pyproject.toml`/`uv.lock`).
- `npm audit` ran on Node v19.9.0 without a version failure; any future `npm audit fix`/`eas` step should use Node 20+ per project memory.
- **Not assessed (outside this brief, candidates for a follow-up pass):** per-endpoint object-level authz beyond what surfaced, SQL/ORM-injection surface, mobile secure-storage of the session UUID / JWTs at rest, and email-deliverability/SPF.

**Standing by for your review to lock the fix-PR scope before we ship, then move to Sprint T-1 (test coverage) with these fixes included in what gets tested.**
