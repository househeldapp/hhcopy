"""QA-5 Item 6 — notification titles must be Title Case.

Notification titles are static string literals passed verbatim to
``Notification.title`` at each call site; the mobile client renders them
as-is (no client-side transform — see QA5_AUDIT.md). The authoritative,
non-flaky check is therefore that every ``title="..."`` literal in each
app's notification-producing module is Title Case (first letter of every
word capitalised, per Bryson's spec). One test per app.

A source scan (rather than triggering each notification via fixtures)
covers *all* titles in each module — including any added later — and can
never silently miss a path a fixture-based test forgot to exercise.

Scope note: these literals are the BARE label. ``notify()`` still prefixes
the recipient's own name for PARENT (admin) recipients; kid-bound titles
render the literal verbatim after APPLE_KIDS_1_3 §B2 (see
``test_title_prefix.py``). Either way the label itself must be Title Case,
so this scan is unaffected by that carve-out.
"""

from __future__ import annotations

import re
from pathlib import Path

# .../backend/apps/notifications/tests/<this file> → parents[3] = backend/
BACKEND_ROOT = Path(__file__).resolve().parents[3]

_TITLE_RE = re.compile(r'title="([^"]*)"')
_WORD_RE = re.compile(r"[A-Za-z]+")


def _titles(rel_path: str) -> list[str]:
    return _TITLE_RE.findall((BACKEND_ROOT / rel_path).read_text())


def _assert_all_title_case(rel_path: str) -> None:
    titles = _titles(rel_path)
    assert titles, f"expected at least one notification title in {rel_path}"
    for title in titles:
        for word in _WORD_RE.findall(title):
            msg = f"{rel_path}: title {title!r} not Title Case (word {word!r})"
            assert word[0].isupper(), msg


def test_chores_notification_titles_are_title_case():
    _assert_all_title_case("apps/chores/views.py")


def test_chores_services_notification_titles_are_title_case():
    # CHORE_ASSIGNED ("New Chore Assignment") is emitted from services.py,
    # not views.py — scan it too so the net stays complete.
    _assert_all_title_case("apps/chores/services.py")


def test_rewards_notification_titles_are_title_case():
    _assert_all_title_case("apps/rewards/views.py")


def test_allowance_notification_titles_are_title_case():
    _assert_all_title_case("apps/allowance/views.py")


def test_subscriptions_notification_titles_are_title_case():
    _assert_all_title_case("apps/subscriptions/services.py")


def test_notifications_notification_titles_are_title_case():
    _assert_all_title_case("apps/notifications/services.py")
