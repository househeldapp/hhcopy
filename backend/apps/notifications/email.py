"""Transactional email helper (Sprint D).

Wraps Django's EmailMultiAlternatives so each callsite can ship an
HTML+text multipart message with consistent header/footer + branding
without having to render two templates by hand.

Triggers using this helper:
- subscriptions/services.py — trial_will_end + invoice.paid
- compliance/signals.py — COPPA consent recorded

Password reset uses Django's PasswordResetView directly (templates
live in templates/emails/password_reset.* but the rendering pipeline
is built into auth.views). Same templates dir, different invocation.
"""

from __future__ import annotations

import logging
from typing import Any

import sentry_sdk
from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.template.loader import render_to_string

logger = logging.getLogger(__name__)


def send_branded_email(
    *,
    subject: str,
    recipient_list: list[str],
    template_base: str,
    context: dict[str, Any],
    bcc: list[str] | None = None,
    reply_to: list[str] | None = None,
) -> bool:
    """Render `template_base.html` + `template_base.txt` and send.

    `template_base` is the path without extension, e.g. "emails/trial_ending".

    Returns True on success, False on failure. Failures are logged + sent to
    Sentry but never raise — transactional email going down should not break
    the caller's main flow (Stripe webhook handler, COPPA signal, etc).
    """
    if not recipient_list:
        logger.warning("send_branded_email called with empty recipient_list for %s", template_base)
        return False

    # Inject common context for header/footer rendering.
    merged_context = {
        "support_email": settings.SUPPORT_EMAIL,
        "privacy_email": settings.PRIVACY_EMAIL,
        "company_name": settings.COMPANY_NAME,
        **context,
    }

    try:
        text_body = render_to_string(f"{template_base}.txt", merged_context)
        html_body = render_to_string(f"{template_base}.html", merged_context)
    except Exception as exc:
        logger.exception("Failed to render email template %s", template_base)
        sentry_sdk.capture_exception(exc)
        return False

    message = EmailMultiAlternatives(
        subject=subject,
        body=text_body,
        from_email=settings.DEFAULT_FROM_EMAIL,
        to=recipient_list,
        bcc=bcc or [],
        reply_to=reply_to or [settings.SUPPORT_EMAIL],
    )
    message.attach_alternative(html_body, "text/html")

    try:
        sent = message.send(fail_silently=False)
    except Exception as exc:
        # Log a recipient COUNT, never the addresses — recipient_list holds
        # parent email addresses (PII) and this message reaches stderr/Heroku
        # logs and (via the LoggingIntegration) Sentry's logentry, which the
        # PII scrub cannot field-match inside a formatted string.
        logger.exception("Failed to send email %s to %d recipient(s)", template_base, len(recipient_list))
        sentry_sdk.capture_exception(exc)
        return False

    if sent == 0:
        logger.warning("Email %s reported zero recipients sent", template_base)
        return False

    return True
