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
# ★ Scopes still need a rate even when the default classes are cleared: a view
# that sets `throttle_classes` explicitly (CheckoutHandoffRedeemView does, so
# its scope is the ONLY limit rather than the stricter of it and the 100/hour
# anon default) bypasses the empty list above and would raise KeyError here.
# Rates are set high enough to never fire — this disables throttling, it does
# not configure it.
REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] = {"checkout_handoff": "10000/min"}

# Disable Sentry in tests
SENTRY_DSN = ""
