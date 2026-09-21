"""Checkout handoff codes: mint, redeem, prune.

The Android link-out under Play's external content links programme must hand
Play a ``linkUri`` that Play then *displays to the parent*. This module is what
lets that URL be ours instead of Stripe's. See ``CheckoutHandoff`` for why that
matters and for the exact lifetime semantics.

★ Deliberately its own module rather than a corner of ``services.py``. That file
is the Stripe money path — checkout creation, plan switches, webhook handling —
and this is a short-lived redirection record with three operations and no Stripe
calls at all. Keeping it separate also keeps the import graph acyclic:
``services`` imports ``reporting``, so anything ``reporting`` needs (the prune)
cannot live in ``services``.
"""

from __future__ import annotations

import logging
import secrets
from datetime import datetime, timedelta

from django.db import transaction
from django.utils import timezone

from apps.users.models import Household

from .models import CheckoutHandoff

logger = logging.getLogger(__name__)

# Bounds the FIRST redeem. Sized for Play's Family Link consent screen, not for
# a parent reading slowly — see the model docstring.
HANDOFF_TTL = timedelta(minutes=30)

# Bounds RETRIES of a redeem that already happened, anchored on ``redeemed_at``.
HANDOFF_GRACE = timedelta(minutes=10)

# Housekeeping only. Rows are unusable long before this; the delay keeps a
# short audit trail for anyone diagnosing a link-out that went wrong.
HANDOFF_RETENTION = timedelta(days=7)


class HandoffUnavailableError(Exception):
    """The code is unknown, expired, or past its grace window.

    One exception for all three on purpose: they are indistinguishable to the
    parent and they resolve the same way — go back to the app and tap Subscribe
    again for a fresh one.
    """


def generate_code() -> str:
    """A fresh, unambiguous 80-bit code.

    ``secrets.choice`` rather than ``random`` — this is a bearer capability, and
    a predictable one would let an attacker who knows a mint just happened reach
    that household's checkout session.
    """
    alphabet = CheckoutHandoff.CODE_ALPHABET
    return "".join(secrets.choice(alphabet) for _ in range(CheckoutHandoff.CODE_LENGTH))


def mint_handoff(*, household: Household, checkout_url: str, stripe_session_id: str = "") -> CheckoutHandoff:
    """Store ``checkout_url`` behind a fresh code.

    ★ ``checkout_url`` must come from a Checkout Session this process just
    created — never from the request body. A client-supplied URL here would make
    the redeem endpoint an open redirect wearing our domain, which is the exact
    trust property this whole change exists to build.
    """
    # A collision at 80 bits is not a thing that happens, but a retry costs one
    # line and turns "astronomically unlikely 500 on a money path" into nothing.
    for _ in range(3):
        code = generate_code()
        if not CheckoutHandoff.objects.filter(code=code).exists():
            break
    else:  # pragma: no cover - requires three 80-bit collisions
        raise RuntimeError("Could not generate a unique handoff code.")

    return CheckoutHandoff.objects.create(
        code=code,
        household=household,
        checkout_url=checkout_url,
        stripe_session_id=stripe_session_id or "",
        expires_at=timezone.now() + HANDOFF_TTL,
    )


def redeem_handoff(code: str) -> str:
    """Exchange ``code`` for its Stripe Checkout URL, marking it redeemed.

    Raises :class:`HandoffUnavailableError` for unknown / expired / past-grace codes.

    ★ Row-locked and atomic so two concurrent redeems of the same code — a
    double-tap, or a browser that races a prefetch against the real request —
    settle on one ``redeemed_at`` rather than one overwriting the other. Both
    still get the URL; that is the point of the grace window.
    """
    now = timezone.now()

    with transaction.atomic():
        handoff = CheckoutHandoff.objects.select_for_update().filter(code=code).first()
        if handoff is None:
            raise HandoffUnavailableError("Unknown checkout code.")

        if handoff.redeemed_at is None:
            # First redeem: the mint-anchored TTL decides.
            if now >= handoff.expires_at:
                raise HandoffUnavailableError("Checkout code has expired.")
            handoff.redeemed_at = now
            handoff.save(update_fields=["redeemed_at"])
        elif now >= handoff.redeemed_at + HANDOFF_GRACE:
            # Already used, and the retry window for that use has closed.
            raise HandoffUnavailableError("Checkout code has already been used.")

        return handoff.checkout_url


def prune_expired_handoffs(*, now: datetime | None = None) -> int:
    """Delete handoff rows past their retention window.

    Folded into ``drain_outbox`` alongside ``prune_unconsumed_tokens`` rather
    than given its own scheduled job — an unscheduled sweep is one that silently
    never runs, and this repo has been bitten by exactly that before.
    """
    cutoff = (now or timezone.now()) - HANDOFF_RETENTION
    deleted, _ = CheckoutHandoff.objects.filter(created_at__lt=cutoff).delete()
    return deleted
