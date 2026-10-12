"""
Django settings for HouseHeld project.
Base settings shared across all environments.
"""

import os
from datetime import timedelta
from pathlib import Path

import environ
from corsheaders.defaults import default_headers

# Build paths
BASE_DIR = Path(__file__).resolve().parent.parent.parent

# Initialize environment variables
env = environ.Env(DEBUG=(bool, False))

# Read .env file
environ.Env.read_env(os.path.join(BASE_DIR, ".env"))

# Security
SECRET_KEY = env("SECRET_KEY")
ALLOWED_HOSTS = env.list("ALLOWED_HOSTS", default=["localhost", "127.0.0.1"])

# Application definition
INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third-party apps
    "rest_framework",
    "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "drf_spectacular",
    "storages",
    # Local apps
    "apps.users",
    "apps.chores",
    "apps.gamification",
    "apps.rewards",
    "apps.allowance",
    "apps.notifications",
    "apps.compliance",
    "apps.subscriptions",
    "apps.onboarding",
    "apps.landing",
]

# Public site / landing page contact info
SUPPORT_EMAIL = env("SUPPORT_EMAIL", default="support@househeld.app")
PRIVACY_EMAIL = env("PRIVACY_EMAIL", default="privacy@househeld.app")
COMPANY_NAME = env("COMPANY_NAME", default="HouseHeld LLC")
# Registered-entity identity, for postal/legal blocks only. Deliberately
# distinct from COMPANY_NAME (the marketing/email display name, "HouseHeld
# LLC"): the finalized legal documents are executed as "House Held LLC", two
# words. Do not conflate them — COMPANY_NAME also renders in transactional
# email (apps/notifications/email.py).
COMPANY_LEGAL_NAME = env("COMPANY_LEGAL_NAME", default="House Held LLC")
COMPANY_ADDRESS = env("COMPANY_ADDRESS", default="206 Trolley Car Way, Morrisville, NC 27560, United States")

# Canonical legal documents. These are authored and hosted in iubenda — one
# document, one source of truth. /privacy/ and /terms/ are 302 redirects to
# them (apps/landing/views.py), NOT local copies: a hand-maintained template
# is a third place the processor list can drift, and it already had (it named
# DigitalOcean Spaces long after prod moved to Bucketeer/S3).
#
# TEMPORARY (302) on purpose — a 301 is cached hard by browsers and by Apple's
# tooling, which would strand us if these ever need to come back in-house.
LEGAL_PRIVACY_URL = env("LEGAL_PRIVACY_URL", default="https://www.iubenda.com/privacy-policy/67211706")
LEGAL_TERMS_URL = env("LEGAL_TERMS_URL", default="https://www.iubenda.com/terms-and-conditions/67211706")
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", default="no-reply@househeld.app")

# Where "Manage subscription" in the trial-ending email points. Deliberately
# NOT PAYMENT_WEBSITE_URL: that is the Vercel Expo web export, which exists to
# serve the Stripe payment-return bounce and is not a scoped auth surface —
# sending billing traffic there landed parents on an unscoped login screen
# (BRYSON_FIVE_REPORTS_RECON §3). This is a plain Django page on www that
# explains where the controls are and links the App Store. It is not a deep
# link: Universal Links are not configured (no associatedDomains, no AASA
# file), and the custom househeld:// scheme does not survive most email
# clients and does nothing on desktop.
SUBSCRIPTION_MANAGE_URL = env("SUBSCRIPTION_MANAGE_URL", default="https://www.househeld.app/manage-subscription/")
# ascAppId from mobile/eas.json (the ASC app record). Overridable via env so
# the storefront path can be corrected without a deploy if the listing URL
# differs from the id-based form once the app is public.
APP_STORE_URL = env("APP_STORE_URL", default="https://apps.apple.com/app/id6769126579")
# The Google Play listing, for the site's "Get it on Google Play" badge. EMPTY
# BY DEFAULT ON PURPOSE: Android isn't published, and an unpublished listing
# 404s. The badge renders only when this is set, so switching it on at launch
# is `heroku config:set GOOGLE_PLAY_URL=https://play.google.com/store/apps/details?id=com.benmore.househeld`
# — no deploy.
GOOGLE_PLAY_URL = env("GOOGLE_PLAY_URL", default="")
# Password-reset token validity. The reset email copy promises "valid for 24
# hours" — pin the token TTL to match (Django's default is 3 days).
PASSWORD_RESET_TIMEOUT = 86400  # 24 hours, in seconds

# Compliance-related config
PRIVACY_POLICY_VERSION = env("PRIVACY_POLICY_VERSION", default="1.0.0")
DATA_EXPORT_EXPIRY_HOURS = env.int("DATA_EXPORT_EXPIRY_HOURS", default=48)
# COPPA_VPC_CHARGE_CENTS lived here. The per-child $0.50 charge it sized was
# retired; VPC is now the $1 first-week line item on the signup Checkout
# session, and that amount is owned by Stripe (STRIPE_PRICE_ID_TRIAL_FEE), not
# by a repo constant. Neither this nor COPPA_VPC_DEV_BYPASS was ever set as a
# Heroku config var, so removing them changes no deployed value.

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",  # Static files (prod)
    "corsheaders.middleware.CorsMiddleware",  # Must be before CommonMiddleware
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

# Database
# Using django-environ for configuration
DATABASES = {"default": env.db("DATABASE_URL", default="postgresql://localhost/househeld")}

# Password hashing — Argon2 primary, PBKDF2 fallback for existing hashes
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2SHA1PasswordHasher",
]

# Password validation
AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 8},
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]

# Internationalization
LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

# Static files (CSS, JavaScript, Images)
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STATICFILES_DIRS = [BASE_DIR / "static"]

# Media files
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

# Default primary key field type
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Custom User Model
AUTH_USER_MODEL = "users.User"

# Email login is case-insensitive. This REPLACES ModelBackend rather than
# sitting alongside it — the backend subclasses ModelBackend, so listing both
# would only give the case-sensitive one a chance to run first and reject a
# login this one accepts. See apps/users/auth_backends.py.
AUTHENTICATION_BACKENDS = ["apps.users.auth_backends.CaseInsensitiveEmailBackend"]

# Django REST Framework
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ("rest_framework_simplejwt.authentication.JWTAuthentication",),
    "DEFAULT_PERMISSION_CLASSES": ("rest_framework.permissions.IsAuthenticated",),
    "DEFAULT_PAGINATION_CLASS": "config.pagination.ConfigurablePagination",
    "PAGE_SIZE": 100,
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "config.exception_handler.exception_handler",
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
        "rest_framework.throttling.ScopedRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "100/hour",
        "user": "1000/hour",
        # Scoped throttles for credential-stuffing-vulnerable endpoints.
        # Views opt in via `throttle_scope = "<scope>"`.
        "auth_login": "10/min",
        "auth_register": "5/min",
        "auth_check_email": "30/min",
        # Anonymous redeem of an Android checkout handoff code. Deliberately
        # loose: the endpoint is reached once per checkout by a parent who is
        # mid-payment, and mobile carriers put many of them behind one NAT
        # address. An 80-bit code is not brute-forced at any rate we would
        # tolerate for real users, so this bounds abuse rather than guessing.
        "checkout_handoff": "60/min",
        "master_pin_recovery": "3/hour",
        "master_pin_confirm": "10/hour",
        # Account password reset (the Django web flow at /accounts/…). Rates
        # deliberately mirror the master-PIN recovery pair above so the two
        # recovery paths can't be played off against each other, and so there
        # is one number to reason about. Applied by
        # `apps.users.password_reset_views` — these are plain Django views, so
        # DRF's automatic throttling does not reach them on its own.
        # Request step: the email-bomb / enumeration vector, so the tighter
        # cap. Confirm step: token guessing, but the token is a signed
        # uidb64+HMAC pair rather than 6 digits, so the looser cap is fine.
        "password_reset": "3/hour",
        "password_reset_confirm": "10/hour",
        "demo_reset": "1/hour",
        # D17 client error reports. Authenticated write reachable on a loop from
        # a device we do not control. Real use is a handful per failed purchase;
        # this bounds abuse without ever throttling away the one report that
        # matters during a review round.
        "apple_client_error": "60/hour",
        # QA-7 PR-C: anonymous reward-image upload during setup. AllowAny +
        # session-UUID, so throttle per-IP to bound the abuse surface.
        "setup_image_upload": "30/hour",
        # S1b #15: signup-lite is the heaviest unauthenticated write path
        # (creates User + Household). Per-IP cap bounds mass account creation;
        # generous enough for a real visitor to fix-and-retry a failed signup.
        # Scope name is historical — it was introduced for the since-removed
        # signup-and-claim endpoint (R3 #2b) and is now signup-lite's.
        "signup_claim": "10/hour",
    },
}

# S1b #14: AnonymousSession.data is free-form JSON written by an
# unauthenticated visitor during setup. Cap the serialized payload so it
# can't be abused to store arbitrarily large blobs. The real setup state
# (household name, members, chores, rewards) is a few KB; 256 KB is ample.
ANON_SESSION_MAX_DATA_BYTES = env.int("ANON_SESSION_MAX_DATA_BYTES", default=256 * 1024)

# Demo reset gate (Area 3 of PR α-1). Explicit env flag — never trust DEBUG
# alone to gate destructive operations. prod.py hard-overrides this to False.
DEMO_RESET_ALLOWED = env.bool("DEMO_RESET_ALLOWED", default=False)
DEMO_RESET_SECRET = env("DEMO_RESET_SECRET", default="")

# JWT Settings
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=env.int("JWT_ACCESS_TOKEN_LIFETIME_MINUTES", default=15)),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=env.int("JWT_REFRESH_TOKEN_LIFETIME_DAYS", default=7)),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "ALGORITHM": "HS256",
    # S1b #17: allow a JWT signing key distinct from SECRET_KEY. Defaults to
    # SECRET_KEY (no behavior change) until JWT_SIGNING_KEY is set in the
    # environment — at which point a SECRET_KEY leak no longer lets an
    # attacker forge JWTs. Setting/rotating it invalidates existing tokens,
    # so it's a deliberate Heroku-config action (see S1_SECURITY_AUDIT #17).
    "SIGNING_KEY": env("JWT_SIGNING_KEY", default=SECRET_KEY),
    "AUTH_HEADER_TYPES": ("Bearer",),
}

# CORS Settings
CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=[])
CORS_ALLOW_CREDENTIALS = True
# django-cors-headers' default_headers list omits our two custom headers,
# so preflight rejects them and the browser silently aborts the actual
# request. The frontend axios interceptor at mobile/src/services/api.ts:127
# always attaches X-Admin-Token when a token is stored, and the
# ResetDemoView (backend/apps/users/views.py:416) reads X-Demo-Reset-Token.
CORS_ALLOW_HEADERS = (*default_headers, "x-admin-token", "x-demo-reset-token")

# Media storage (chore-completion photos) — Bucketeer S3 in production
# (configured via prod.py STORAGES). Dev/test fall back to the framework
# default FileSystemStorage. Photos are stored PRIVATE; the API serves
# them via short-lived signed URLs minted on read in
# ChoreInstanceSerializer — never public, never an expiring URL in the DB.
CHORE_PHOTO_MAX_BYTES = env.int("CHORE_PHOTO_MAX_BYTES", default=10 * 1024 * 1024)
CHORE_PHOTO_KEY_PREFIX = "chores"
CHORE_PHOTO_ALLOWED_TYPES = [
    "image/jpeg",
    "image/png",
    "image/heic",
    "image/heif",
    "image/webp",
]

# Stripe Settings
STRIPE_SECRET_KEY = env("STRIPE_SECRET_KEY", default="")
# Explicit Stripe API version. Unpinned, the effective version is whatever
# stripe-python's current release defaults to, so a lockfile bump can change
# request/response schemas with no code change. This value is the version the
# downgrade/upgrade paths are written and tested against — change it only
# alongside a re-read of the Stripe upgrade guide and a money-path device gate.
STRIPE_API_VERSION = env("STRIPE_API_VERSION", default="2026-01-28.clover")
STRIPE_PUBLISHABLE_KEY = env("STRIPE_PUBLISHABLE_KEY", default="")
STRIPE_WEBHOOK_SECRET = env("STRIPE_WEBHOOK_SECRET", default="")
STRIPE_PRICE_ID_MONTHLY = env("STRIPE_PRICE_ID_MONTHLY", default="")
STRIPE_PRICE_ID_ANNUAL = env("STRIPE_PRICE_ID_ANNUAL", default="")
# QA Wave 3 Phase 3: a separate one-time price ID for the $1 first-week
# fee charged alongside the $7.99/month recurring during the trial
# checkout. Empty falls through to the legacy "trial without setup fee"
# pattern so non-setup-flow callers keep working.
STRIPE_PRICE_ID_TRIAL_FEE = env("STRIPE_PRICE_ID_TRIAL_FEE", default="")

# Apple In-App Purchase (StoreKit 2 / App Store Server)
#
# ★ The ONLY Apple environment this deployment will honour, compared exactly
# against the `environment` field on every verified transaction
# (HouseholdSubscription.apple_entitled). Anything else — including an
# unreadable value — does not entitle.
#
# ★ "Production" is the default BECAUSE it is the security control, not because
# it is the common case. Sandbox purchases are free and anyone can make one, so
# a sandbox transaction aimed at the production webhook would otherwise be a
# free subscription for whoever asked. Defaulting closed means production needs
# no configuration to be safe; dev and staging must opt IN to "Sandbox".
APPLE_IAP_ENVIRONMENT = env("APPLE_IAP_ENVIRONMENT", default="Production")

# ★ The single, narrow exception to the rule above: households whose UUIDs are
# listed here may be entitled by a **Sandbox** transaction even on production.
#
# It exists for App Review. Apple's own guidance is that an app "in review by
# App Review" receives TEST-environment receipts — the classic `21007`
# fall-back-to-sandbox rule — so with a strict Production-only gate a reviewer's
# purchase completes at Apple and is then refused entitlement here. The app
# never unlocks, which reads as "the in-app purchase does not work" and is a 2.1
# rejection on the very feature the submission exists to add.
#
# ★ Why an allow-list and not a global flag. There is NO field in a signed
# transaction that distinguishes an App Review purchase from any other sandbox
# purchase — not `environment`, not `storefront`, not `appAccountToken`. So
# "accept Sandbox on production" necessarily means "accept every sandbox
# purchase on earth", which is exactly the free-subscription hole
# APPLE_IAP_ENVIRONMENT was defaulted closed to prevent. Keying on a household
# we control narrows the exposure to accounts that hold nothing of value, and
# removing the id revokes it instantly with no deploy.
#
# ★ Empty by default, so every environment is closed until someone opts a
# specific household in.
APPLE_IAP_SANDBOX_HOUSEHOLD_IDS = env.list("APPLE_IAP_SANDBOX_HOUSEHOLD_IDS", default=[])

# ★ The second, deliberately time-boxed exception: while now() is before this
# instant, a **Sandbox** transaction entitles ANY household.
#
# The allow-list above covers a reviewer who follows the review notes. This
# covers one who does not — who signs up with their own account instead of the
# demo one. That is not a hypothetical: two of the four rejections so far came
# from reviewers not doing what the notes said. Nothing in a signed transaction
# identifies a self-created reviewer account in advance, so the only remaining
# lever is TIME: trade a broad population for a short duration instead of a
# narrow population for an unbounded one.
#
# ★ Exposure while open: anyone holding a sandbox Apple account who makes a
# sandbox purchase against the production bundle gets free access until the
# window closes. Keep it to the days a review is actually in flight.
#
# ★ That exposure was INERT until the verifier was fixed, so do not read "we set
# this before and nothing happened" as evidence it is cheap. Before the sandbox
# environment pin (docs/sweeps/APPLE_IAP_SANDBOX_ENV_PIN_BUILD.md) a Sandbox
# transaction was refused by ``build_verifier`` regardless of this window, so
# setting it did nothing at all on the client-sync path. It is live now.
# Closing it after approval is load-bearing, not tidiness.
#
# ★ Closing it needs NO deploy and NO data migration. Both this and the
# allow-list are read at call time inside ``apple_entitled``, which is a
# computed property with no denormalised copy anywhere — so setting this to a
# past instant (or clearing it) un-entitles every non-allow-listed sandbox
# household on the very next request. `heroku config:set` is the whole
# revocation procedure.
#
# Empty by default = closed. An UNPARSEABLE value is also closed: a typo must
# fail towards the locked door, never leave it propped open.
# Format: ISO-8601, e.g. "2026-10-01T00:00:00Z".
APPLE_IAP_SANDBOX_UNTIL = env("APPLE_IAP_SANDBOX_UNTIL", default="")

# Identity the App Store Server Notification verifier pins itself to. Both are
# compared against every signed payload by Apple's SignedDataVerifier, so a
# notification for a different app cannot be applied to our data even if it is
# genuinely signed by Apple.
APPLE_BUNDLE_ID = env("APPLE_BUNDLE_ID", default="com.benmore.househeld")
# ascAppId — the numeric App Store id, same value as the APP_STORE_URL above.
# Apple's library requires it for Production verification.
APPLE_APP_APPLE_ID = env("APPLE_APP_APPLE_ID", default="6769126579")

# Google Play Developer API — `externaltransactions` reporting
#
# ★ The whole credential, as the raw JSON Google hands you when you create the
# service-account key. A blob rather than a path because Heroku has no
# filesystem to put a key file on.
#
# ★ This key lives on HEROKU ONLY and must never be added to EAS. The three Play
# service accounts are deliberately separate (FCM, `eas submit`, reporting)
# precisely so that a compromise of the Expo account — where the FCM and submit
# keys necessarily live — does not also grant the ability to file financial
# reports against our Play listing.
#
# ★ Empty by default = the reporting client reports itself unconfigured, the
# outbox leaves rows `pending` WITHOUT burning attempts, and nothing is sent.
# That is the correct behaviour for dev, CI, and any environment that has no
# business talking to Google.
#
# Never log this, never echo it, never put it in a Sentry breadcrumb. It is a
# signing key: anyone holding it can act as us against the Play Developer API.
PLAY_REPORTING_SERVICE_ACCOUNT_JSON = env("PLAY_REPORTING_SERVICE_ACCOUNT_JSON", default="")

# The Play listing the reports are filed against. Matches `android.package` in
# mobile/app.json — a mismatch is a 404 from Play, not a silent misfile.
PLAY_PACKAGE_NAME = env("PLAY_PACKAGE_NAME", default="com.benmore.househeld")

# ★ Explicit connect/read timeouts, because the default in every HTTP client
# that has one is "too long" and the default in several is "none at all". This
# client runs inside `report_external_transactions` under Heroku Scheduler,
# where there is no router timeout to kill a hung socket — an un-timed read can
# wedge the whole drain until the dyno is reaped, and the outbox stops draining
# with no error anywhere. (`PushClient()` with no timeout is the same trap this
# project has already hit once.)
PLAY_REPORTING_CONNECT_TIMEOUT = env.float("PLAY_REPORTING_CONNECT_TIMEOUT", default=5.0)
PLAY_REPORTING_READ_TIMEOUT = env.float("PLAY_REPORTING_READ_TIMEOUT", default=15.0)

# Expo Push Notifications
# Notifications sent via Expo Push API (https://expo.dev/push)
# No credentials needed — uses Expo push tokens from the mobile app

# Payment Website URL
PAYMENT_WEBSITE_URL = env("PAYMENT_WEBSITE_URL", default="http://localhost:8001")

# Sentry Configuration (will be configured in prod.py)
SENTRY_DSN = env("SENTRY_DSN", default="")
SENTRY_ENVIRONMENT = env("SENTRY_ENVIRONMENT", default="development")

# API Documentation
SPECTACULAR_SETTINGS = {
    "TITLE": "HouseHeld API",
    "DESCRIPTION": "Family chore management app with gamification",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
}
