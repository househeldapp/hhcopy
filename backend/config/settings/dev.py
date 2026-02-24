"""Development settings"""

import sentry_sdk
from sentry_sdk.integrations.django import DjangoIntegration

from .base import *

DEBUG = True

# Additional apps for development
INSTALLED_APPS += [
    "django_extensions",
]

# Sentry (enabled in dev for testing, lower sample rate)
if SENTRY_DSN:
    sentry_sdk.init(
        dsn=SENTRY_DSN,
        environment=SENTRY_ENVIRONMENT,
        integrations=[DjangoIntegration()],
        traces_sample_rate=1.0,
        send_default_pii=False,
    )

# Email backend for development
EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"

# Less strict CORS for development
CORS_ALLOW_ALL_ORIGINS = True

# Django Debug Toolbar (optional)
# INSTALLED_APPS += ['debug_toolbar']
# MIDDLEWARE = ['debug_toolbar.middleware.DebugToolbarMiddleware'] + MIDDLEWARE
# INTERNAL_IPS = ['127.0.0.1']
