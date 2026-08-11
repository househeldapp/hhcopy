"""Production settings (Heroku)"""

import sentry_sdk
from sentry_sdk.integrations.django import DjangoIntegration

from .base import *

DEBUG = False

# Demo reset must NEVER fire in production, regardless of env-var settings.
# Hard-override the base value so an accidental `DEMO_RESET_ALLOWED=true` on
# Heroku can't expose the destructive seed-reset endpoint.
DEMO_RESET_ALLOWED = False
DEMO_RESET_SECRET = ""

# Hard-override (PAYMENTS_SWEEP #8): production never bypasses the VPC
# charge. A missing/invalid Stripe key must fail closed — never fabricate a
# pi_dev_* sentinel and stamp $0 parental consent.
COPPA_VPC_DEV_BYPASS = False

# Allowed hosts — Heroku injects its dyno hostname; also accept custom domains
# from ALLOWED_HOSTS env (comma-separated).
ALLOWED_HOSTS = env.list(
    "ALLOWED_HOSTS",
    default=[".herokuapp.com", ".vercel.app", "localhost", "127.0.0.1"],
)

# Security Settings
SECURE_SSL_REDIRECT = env.bool("SECURE_SSL_REDIRECT", default=True)
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SECURE_BROWSER_XSS_FILTER = True
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
SECURE_HSTS_SECONDS = 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True

# WhiteNoise — compressed + hashed static files for Heroku
STORAGES = {
    # Media (chore photos) → Bucketeer S3. Private ACL; reads go through
    # short-lived signed URLs (querystring_auth + 1h expiry). Credentials
    # come from the BUCKETEER_* config vars the add-on sets.
    "default": {
        "BACKEND": "storages.backends.s3boto3.S3Boto3Storage",
        "OPTIONS": {
            "bucket_name": env("BUCKETEER_BUCKET_NAME", default=""),
            "region_name": env("BUCKETEER_AWS_REGION", default="us-east-1"),
            "access_key": env("BUCKETEER_AWS_ACCESS_KEY_ID", default=""),
            "secret_key": env("BUCKETEER_AWS_SECRET_ACCESS_KEY", default=""),
            "default_acl": "private",
            "querystring_auth": True,
            "querystring_expire": 3600,
            "signature_version": "s3v4",
            "file_overwrite": False,
        },
    },
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}

# Sentry Configuration
# Release tagging: Heroku slugs have no .git dir, so the SDK can't infer a
# release — without one, events can't be tied to a deploy/regression. Prefer
# an explicit SENTRY_RELEASE; fall back to HEROKU_SLUG_COMMIT, which Heroku
# injects once the `runtime-dyno-metadata` labs flag is enabled on the app.
SENTRY_RELEASE = env("SENTRY_RELEASE", default=env("HEROKU_SLUG_COMMIT", default=""))

if SENTRY_DSN:
    from config.sentry_scrub import scrub_event

    sentry_sdk.init(
        dsn=SENTRY_DSN,
        environment=SENTRY_ENVIRONMENT,
        release=SENTRY_RELEASE or None,
        integrations=[DjangoIntegration()],
        traces_sample_rate=0.1,
        send_default_pii=False,
        before_send=scrub_event,
    )

# Email Configuration — Resend SMTP (Sprint D)
# - EMAIL_HOST_USER is the literal string "resend" per Resend's SMTP spec.
# - EMAIL_HOST_PASSWORD must be a Resend API key (`re_...`), set on Heroku
#   via `heroku config:set RESEND_API_KEY=re_xxx --app househeld-prod-api`.
# - Port 465 + USE_SSL is the most compatible Resend SMTP endpoint.
# - DEFAULT_FROM_EMAIL is read from base.py (env-driven). househeld.app IS
#   verified in Resend — delivery from no-reply@househeld.app was confirmed
#   end-to-end by a real password-reset walk, so the resend.dev fallback the
#   old note described is no longer needed. Set DEFAULT_FROM_EMAIL explicitly
#   on Heroku rather than leaning on the settings default, so the sender is
#   visible in `heroku config` alongside the rest of the mail wiring.
#   See docs/EMAIL_DEPLOYMENT.md for the swap procedure.
EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
EMAIL_HOST = env("EMAIL_HOST", default="smtp.resend.com")
EMAIL_PORT = env.int("EMAIL_PORT", default=465)
EMAIL_USE_SSL = env.bool("EMAIL_USE_SSL", default=True)
EMAIL_USE_TLS = env.bool("EMAIL_USE_TLS", default=False)
EMAIL_HOST_USER = env("EMAIL_HOST_USER", default="resend")
EMAIL_HOST_PASSWORD = env("RESEND_API_KEY", default=env("EMAIL_HOST_PASSWORD", default=""))

# Logging
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "verbose": {
            "format": "{levelname} {asctime} {module} {message}",
            "style": "{",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "verbose",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": "INFO",
    },
    "loggers": {
        "django": {
            "handlers": ["console"],
            "level": "INFO",
            "propagate": False,
        },
    },
}
