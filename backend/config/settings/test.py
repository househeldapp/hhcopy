"""Test settings"""

from .base import *

DEBUG = True

# Use faster password hasher for tests
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.MD5PasswordHasher",
]

# Use DATABASE_URL from environment (parsed by base.py via env.db())
# CI sets: postgresql://househeld_test:test_password@localhost:5432/househeld_test

# Email backend for tests
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"

# Disable throttling in tests
REST_FRAMEWORK["DEFAULT_THROTTLE_CLASSES"] = []
REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] = {}

# Disable Sentry in tests
SENTRY_DSN = ""

# Dev-bypass tests exercise the sentinel path explicitly; the fail-closed
# tests override this back to False (PAYMENTS_SWEEP #8).
COPPA_VPC_DEV_BYPASS = True
