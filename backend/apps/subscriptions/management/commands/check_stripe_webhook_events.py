"""Assert the live Stripe endpoint actually sends every event this code handles.

★ Why this exists, concretely. `SUPPORTED_EVENTS` in `services.py` is what *our
code* will process. Which events Stripe actually *delivers* is configured on the
webhook endpoint, in Stripe — a completely separate place, changed by a
completely different action. Nothing has ever compared the two.

Measured 2026-09-14 while re-pointing the consent stamp: the live endpoint had
**7** events enabled while the code listed **9**. Two branches in
`handle_webhook_event` had therefore never run —
``payment_intent.succeeded`` and ``checkout.session.completed``. The
``payment_intent.succeeded`` one was about to become the COPPA consent stamp, so
the failure mode would have been: **the customer's card is charged $1 and
consent is silently never recorded.** No error, no alert, no failing test — the
handler was "correct", it just was not called.

That is the exact class of gap this repo keeps finding the hard way, so it gets a
scheduled check rather than a comment. Run it daily alongside
``check_apple_root_certs``.

Exits non-zero when the code expects an event the endpoint does not send, so the
scheduler surfaces it.
"""

from __future__ import annotations

import stripe
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.subscriptions.services import SUPPORTED_EVENTS

# Events the code tolerates but does not require Stripe to send. Anything NOT
# listed here is treated as required.
#
# `checkout.session.completed` only writes an informational SubscriptionEvent
# row; `customer.subscription.created` already logs SUBSCRIPTION_CREATED, which
# is what the trial-eligibility check in CheckoutSessionView reads. So its
# absence is cosmetic rather than a defect — but it is recorded here as a
# decision rather than left to look like an oversight.
OPTIONAL_EVENTS = frozenset({"checkout.session.completed"})


class Command(BaseCommand):
    help = "Verify the Stripe webhook endpoint sends every event handle_webhook_event requires."

    # ★ Deliberately read-only, with no --fix flag. A scheduled command that can
    # widen production webhook subscriptions is a footgun: the safe action on
    # drift is a human deciding which event to add and why, not a cron job
    # silently reconciling Stripe to whatever the code happens to list.

    def handle(self, *args, **options) -> None:  # noqa: ARG002 — Django command signature
        api_key = getattr(settings, "STRIPE_SECRET_KEY", "")
        if not api_key:
            raise CommandError("STRIPE_SECRET_KEY is not configured.")
        stripe.api_key = api_key

        endpoints = stripe.WebhookEndpoint.list(limit=100)
        ours = [e for e in endpoints.auto_paging_iter() if "/api/subscriptions/webhook/" in (e.get("url") or "")]
        if not ours:
            raise CommandError("No Stripe webhook endpoint points at /api/subscriptions/webhook/.")

        required = set(SUPPORTED_EVENTS) - OPTIONAL_EVENTS
        problems: list[str] = []

        for endpoint in ours:
            enabled = set(endpoint.get("enabled_events") or [])
            self.stdout.write(f"{endpoint['url']} ({endpoint.get('status')}) — {len(enabled)} events enabled")

            if "*" in enabled:
                self.stdout.write(self.style.SUCCESS("  subscribes to all events"))
                continue

            missing = sorted(required - enabled)
            if missing:
                problems.append(f"{endpoint['url']}: missing {', '.join(missing)}")
                for name in missing:
                    self.stdout.write(self.style.ERROR(f"  MISSING (required): {name}"))
            for name in sorted(OPTIONAL_EVENTS - enabled):
                self.stdout.write(f"  absent (optional, by decision): {name}")

            # The reverse direction is informational: an event Stripe sends that
            # the code ignores costs a request, not correctness.
            for name in sorted(enabled - set(SUPPORTED_EVENTS)):
                self.stdout.write(f"  sent but unhandled: {name}")

        if problems:
            raise CommandError("Stripe webhook event drift: " + " | ".join(problems))

        self.stdout.write(self.style.SUCCESS("Stripe webhook events OK."))
