"""Claims removed from the landing page our ads point to.

- "$0.50 — Refunded parental consent": contradicted the actual $1
  non-refundable consent charge. Replacement copy is Richard's call; the slot
  is a template comment (PLACEHOLDER) in home.html's stats strip, not rendered.
- "1,247 families on the waitlist": the app is live, and the figure was never
  a real count.
"""

from __future__ import annotations

import pytest
from django.test import Client
from django.urls import reverse

pytestmark = pytest.mark.django_db


def _home() -> str:
    resp = Client().get(reverse("landing:home"))
    assert resp.status_code == 200
    return resp.content.decode()


def test_no_refunded_consent_claim():
    body = _home()
    assert "$0.50" not in body
    assert "0.50" not in body
    assert "Refunded parental consent" not in body
    # The placeholder is a template comment: it must not reach the page.
    assert "PLACEHOLDER" not in body


def test_no_waitlist_count():
    body = _home()
    assert "1,247" not in body
    assert "on the waitlist" not in body
    assert "waitlist" not in body.lower()


def test_remaining_stats_still_render():
    """Positive control: the strip itself is still there."""
    body = _home()
    assert "Badge tiers per chore" in body
    assert "Ads. Trackers. Data sales." in body
    assert "Parent export &amp; delete" in body
