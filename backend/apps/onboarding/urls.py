from __future__ import annotations

from django.urls import path

from .views import (
    CommitSetupView,
    SignupLiteView,
)

urlpatterns = [
    # R3 #2b: the legacy `auth/signup-and-claim/` route was removed. It stamped
    # coppa_consent_at optimistically (pre-charge) over an AllowAny surface; the
    # live flow is signup-lite → $1 charge → webhook stamp → commit-setup, which
    # makes "no child data before verified consent" true at the API level.
    #
    # R3 §6: the AnonymousSession routes were removed too — the DefaultRouter
    # registration (`POST/GET/PATCH/DELETE /api/anonymous-session/`) and
    # `POST /api/anonymous-session/upload-image/`. All five were AllowAny WRITE
    # surfaces (DB rows + S3 objects) publicly listed at /api/docs/, with zero
    # callers since R2 moved the setup payload client-side and no prod traffic
    # since 2026-07-01. The model + table are retained (inert, support
    # forensics); only the reachable surface is gone.
    path("auth/signup-lite/", SignupLiteView.as_view(), name="auth-signup-lite"),
    path("onboarding/commit-setup/", CommitSetupView.as_view(), name="onboarding-commit-setup"),
]
