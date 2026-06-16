"""Timezone helpers for the Phase-2 time-based notification jobs.

Isolated here on purpose: this tz math is ONLY for the new scheduled jobs'
local-today / local-now / send-hour. It is deliberately NOT used by
``generate_chore_instances`` or the chore evaluator, which stay on the
UTC-day + Sunday=0 convention (see the landmine note in CLAUDE.md).
"""

from __future__ import annotations

from datetime import datetime, time
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.utils import timezone


def format_due_time(due_time: time) -> str:
    """Render a time as Bryson's ``#:## AM/PM`` (e.g. ``5:30 PM``).

    Hand-built rather than ``strftime("%-I:%M %p")`` because the ``%-I`` no-pad
    flag is platform-specific. (Mirrors the Phase-1 helper in
    ``apps/chores/services.py``, kept local so the notification jobs don't
    depend on a chores-internal private.)
    """
    hour = due_time.hour % 12 or 12
    meridiem = "AM" if due_time.hour < 12 else "PM"
    return f"{hour}:{due_time.minute:02d} {meridiem}"


def household_zone(household) -> ZoneInfo:
    """Resolve the household's IANA tz, falling back to UTC on a bad/empty value.

    A cron sweeps every household, so one malformed stored tz must not crash
    the whole run.
    """
    try:
        return ZoneInfo(household.timezone or "UTC")
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")


def household_now(household) -> datetime:
    """Current wall-clock time in the household's local timezone (tz-aware)."""
    return timezone.now().astimezone(household_zone(household))
