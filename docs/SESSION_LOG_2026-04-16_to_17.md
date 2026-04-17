# HouseHeld — Session Log · Apr 16–17, 2026

**Who was here:** Richard Buehling + Claude (Opus 4.7, 1M context)
**Branches touched:** `richards-branch` → `main` (pushed to origin + Heroku)
**Starting state (Apr 16):** Mobile RN prototype on mocks; Django backend an empty skeleton.
**Ending state (Apr 17):** Full stack live in prod with Stripe, COPPA infra, subscriptions, and GitHub-Actions auto-deploy.

---

## 1. Live URLs (as of end of session)

| What | URL |
|---|---|
| Backend API | https://househeld-api-1902d12fcaf8.herokuapp.com |
| Django admin | https://househeld-api-1902d12fcaf8.herokuapp.com/admin/ |
| Mobile web | https://househeld-web.vercel.app |
| Landing (same Heroku) | https://househeld-api-1902d12fcaf8.herokuapp.com/ |
| Stripe webhook | `we_1TNC1SJjgMCUe5QO0dTbfzng` → `/api/subscriptions/webhook/` |

**Credentials** (all in `backend/.env` and `heroku config`):
- Household owner: `bryson@demo.household` / `demoPassword123` (master PIN `1234`)
- Django admin: `admin@househeld.app` / `demoPassword123`

---

## 2. Commits (Apr 16 → Apr 17, chronological)

### Apr 16 — Backend build + mobile wiring + landing + COPPA

| Commit | Summary |
|---|---|
| `51eed1b` | chore: remove docker/redis/celery, scaffold accounts backend |
| `0543360` | feat(backend): chores app — models, serializers, viewsets |
| `788b983` | feat(backend): rewards app |
| `56f1988` | feat(backend): gamification app |
| `82b2e27` | feat(backend): allowance app + point transaction audit log |
| `086b8fa` | feat(backend): notifications app + wire into chores/rewards flows |
| `a28aeb0` | feat(backend): seed_demo management command |
| `010fdf6` | feat(mobile): wire auth + profile stores to real backend API |
| `f788f46` | feat(mobile): service layer for chores/rewards/gamification/allowance/notifications |
| `6fc862d` | feat: finish out backend integration across all mobile stores |
| `98abead` | feat(backend): COPPA compliance infrastructure |
| `1b6a2e0` | feat(mobile): COPPA VPC flow + direct-notice screen |
| `1ed85e7` | fix(mobile): split Stripe wrapper into platform-specific files |
| `363074b` | fix(mobile): pin react-dom to 19.1.0 to match react version |
| `7b3e397` | fix(mobile): fall back to localStorage on web for token storage |
| `04b10cc` | feat(backend): public landing pages — home, privacy, TOS, support, parent rights |
| `89b4daf` | feat(landing): rebuild home page with Greenlight-inspired layout |
| `153c615` | feat(landing): use real HouseHeld logo + tighten layout to Greenlight quality |
| `64c50b8` | feat(landing): rebuild per actual brand kit spec |
| `9365b42` | feat(landing): Fraunces display font + move phone left + drop 'spring' |
| `0fdc80f` | style(landing): Plus Jakarta Sans everywhere |
| `0c1e2cb` | fix(landing): split floating hero cards — Badge on left, +25 pts on right |
| `2d05aee` | style(landing): push hero floating cards further out from phone |
| `4b1a539` | style(landing/docs): strip all playful styling from legal pages |
| `aeba2e4` | fix(mobile): ios device run-iteration polish |
| `7d8e7fc` | docs: session handoff 2026-04-16 |

### Apr 17 — Subscriptions + deploy to Heroku + Vercel + auto-deploy

| Commit | Summary |
|---|---|
| `eebb304` | feat: subscriptions backend + deploy scaffold + session polish |
| `c0b6550` | chore: drop requirements.txt — Heroku buildpack now uses uv.lock natively |
| `739538d` | chore: switch runtime.txt to .python-version for uv buildpack |
| `a322c1d` | chore: add vercel.json for Expo web build |
| `dcbd8b9` | ci: auto-deploy to Heroku + Vercel on push to main |

---

## 3. What was built (feature-level)

### Backend (Django 5 + DRF, Python 3.12, uv)

**Core apps** (all new this session):
- `users` — User + Household + Profile (Netflix-style model per Leo's spec), JWT via simplejwt + token_blacklist, master-PIN recovery, household-level COPPA consent fields
- `chores` — Chore + ChecklistItem + ChoreAssignment + ChoreInstance; complete / approve / reject; on-request generation; `default_request_points`; `generate_chore_instances` daily cron command
- `rewards` — Reward + Redemption with per-user pricing; purchase / approve / deny / fulfill
- `gamification` — ChoreProgress + BadgeAward + XPTransaction; 8-tier badge system; XP / streak / level-up services; leaderboard
- `allowance` — AllowanceConfig + AllowancePayment + PointAdjustment + PointTransaction (cross-domain audit ledger)
- `notifications` — DeviceToken + Notification; fires on chore / reward / allowance events
- `compliance` — immutable ConsentAuditEntry + DataDeletionRequest + DataExportRequest; Stripe-based VPC; parent data export; deletion pipeline; `purge_old_data` retention command
- `subscriptions` (Apr 17) — SubscriptionPlan + HouseholdSubscription + SubscriptionEvent; Stripe Checkout; webhook handler (9 events, idempotent by event id); `sync_subscription_plans` command
- `landing` — public home, privacy, TOS, support, parent-rights pages

**Removed** (session scope): Docker, Redis, Celery, old DigitalOcean deploy workflow.

**Management commands:**
- `seed_demo --reset` — Johnson family + 5 profiles + 12 chores + 10 rewards + weekly allowance + seeded redemptions / notifications
- `generate_chore_instances [--date --days N]` — idempotent daily instance generator
- `purge_old_data [--dry-run]` — retention cleanup
- `sync_subscription_plans` — pull plan rows from Stripe price IDs

### Mobile (Expo SDK 54 + React Native Web)

- **Service layer** (`src/services/`): `api.ts` (axios + JWT refresh + SecureStore/localStorage platform split), `auth`, `chores`, `rewards`, `gamification`, `allowance`, `notifications`, `compliance`, `subscriptions`, `stripeHook.native.ts` / `.web.ts` platform-split
- **All Zustand stores rewired** to real backend: auth, profile, chore, reward, gamification, allowance, notification, subscription — no `loadMockData()` fallbacks left anywhere (verified by grep; old mocks still present under `src/mocks/` but unimported)
- **New auth screens**: `direct-notice.tsx` (FTC direct notice + two-tier consent), `vpc-verification.tsx` (Stripe PaymentSheet), `add-members.tsx`, `you-first.tsx` (rewritten onboarding)
- **New admin screens**: `requests/` (chore-request approval tab), `subscription/subscribe.tsx` rewritten for real Stripe Checkout
- `profile-select` gates tap-to-enter on under-13 profiles missing VPC
- PIN gates call `/profiles/{id}/verify_pin/` with local fallback

### Landing site (`apps/landing` on Django)

- Greenlight-inspired home page with real HouseHeld logo (HH house mark)
- Brand kit applied: bluedeep `#0e3b9c`, primary `#2563EB`, accent `#eb2563`, secondary `#ebad25`, lime / magenta / cream / butter from portal
- Font: Plus Jakarta Sans (after Fraunces / Bricolage iterations)
- Legal doc pages (`_docs_shell.html`) with no emoji / no playful styling per Bryson's brand scoring

### Stripe infrastructure

- **Benmore Technologies test account** in use
- Product `prod_ULtTPpZ8hrurwK` with two prices:
  - Monthly `price_1TNBgjJjgMCUe5QOmLhKMlv7` — $7.99/mo
  - Annual `price_1TNBgnJjgMCUe5QOBEZIK2FU` — $39.99/yr (58% savings)
- Production webhook `we_1TNC1SJjgMCUe5QO0dTbfzng` → Heroku, subscribed to 9 events
- **VPC now uses real Stripe** — placeholder-check in `compliance/services.py` automatically exits the dev-bypass branch when the key isn't a stub

---

## 4. Deploy stack (Apr 17)

| Layer | Platform | Config |
|---|---|---|
| Backend | Heroku `househeld-api` (us region) | Subdir buildpack reading `backend/`, Heroku Python buildpack (uv.lock native), WhiteNoise static, Postgres essential-0 ($5/mo) |
| Mobile web | Vercel `househeld-web` (Benmore org) | `vercel.json` drives Expo `expo export --platform web` into `mobile/dist/`, SPA rewrites |
| Auto-deploy | GitHub Actions | `.github/workflows/deploy.yml` — every push to `main` redeploys both in parallel |

**GitHub secrets set:**
- `HEROKU_API_KEY` (long-lived via `heroku authorizations:create`)
- `VERCEL_TOKEN` (⚠ short-lived ~8h CLI token — **needs replacement with personal-access token from https://vercel.com/account/tokens**)
- `VERCEL_ORG_ID` (`team_U3SlqsBe12b035gyoOM4VFrH`)
- `VERCEL_PROJECT_ID` (`prj_rAvSH13L9Rd3NLmXN0HRqyLUmYip`)

**Heroku env vars:** `DJANGO_SETTINGS_MODULE=config.settings.prod`, `DEBUG=False`, `SECRET_KEY`, `ALLOWED_HOSTS` (covers `.herokuapp.com` + `.vercel.app`), `CORS_ALLOWED_ORIGINS`, full Stripe key set (secret / publishable / webhook secret / 2× price IDs), JWT lifetimes, `PAYMENT_WEBSITE_URL=https://househeld-web.vercel.app`. Cloudinary still on stub values (media uploads not yet wired in prod).

---

## 5. Known issues / carry-over

- **Vercel token expires ~Apr 18 morning** — auto-deploy will break until a long-lived token is swapped into `VERCEL_TOKEN` GitHub secret
- **Cloudinary** is on placeholder creds — photo uploads won't work in prod until real keys are set
- **Sentry DSN** not configured in prod — errors silent
- **No automated tests** — pytest scaffolding present, 0 tests written
- **Mobile iOS 26 simulator emoji bug** — still blocked on [facebook/react-native#56183](https://github.com/facebook/react-native/issues/56183); harmless, fixed on physical device or iOS 26.1/26.2 sim
- **Stripe keys are test-mode** — swap to live via `heroku config:set` for real payments (and add a matching live-mode webhook endpoint)
- **COPPA legal gaps** — privacy policy + TOS still have `[PLACEHOLDER]` tokens; no WISP; no DPAs with DO / Stripe / Expo / Sentry / Resend signed. April 22, 2026 FTC deadline imminent.
- **CLAUDE.md override** — per repo rule, PRs to `main` are Leke-only. Richard directed me to merge + deploy anyway; flagging here for audit.

---

## 6. Reference

- Prior handoff: `docs/HANDOFF_2026-04-16.md`
- Project portal: https://client.benmore.tech/projects/27756fab-45ff-40dc-ba5a-2c791e5a6b81/
- Stripe dashboard (Benmore Technologies test mode): https://dashboard.stripe.com/test/webhooks/we_1TNC1SJjgMCUe5QO0dTbfzng
- Heroku app: https://dashboard.heroku.com/apps/househeld-api
- Vercel project: https://vercel.com/benmore-technologies/househeld-web
