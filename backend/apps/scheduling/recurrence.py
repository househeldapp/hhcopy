"""Shared recurrence evaluators used by both chores and allowance.

Pure logic — no model imports. Takes a target `date` plus the configured
rule structure and returns whether the target matches.

Extracted from `apps.chores.management.commands.generate_chore_instances`
so allowance can reuse the same monthly + custom-rule evaluators without
duplicating logic.

This module is **not** a Django app — it's a plain Python package under
`apps/`. No models, no admin, no INSTALLED_APPS registration needed.
"""

from __future__ import annotations

from datetime import date
from typing import Any


def ordinal_of_weekday(target: date) -> int:
    """Return 1..5 — which occurrence of its weekday `target` is this month.

    Examples:
        2026-01-06 (a Tuesday) → 1 (the 1st Tuesday)
        2026-01-13 (a Tuesday) → 2 (the 2nd Tuesday)
        2026-01-31 (a Saturday) → 5 (the 5th — i.e. "Last" — Saturday)
    """
    return ((target.day - 1) // 7) + 1


def matches_monthly_days(target: date, monthly_days: list[int] | None) -> bool:
    """True if `target.day` is in the configured 1-28 multi-select list.

    Used by chores' `monthly_days` and allowance's `monthly_days`. Empty or
    missing list → False (no day configured).
    """
    if not monthly_days:
        return False
    return target.day in monthly_days


def matches_custom_rules(target: date, rules: list[dict[str, Any]] | None) -> bool:
    """True if `target` satisfies any rule of the form
    `{"ordinal": 1..5, "dayOfWeek": 0..6}` — e.g. {"ordinal": 2, "dayOfWeek": 1}
    means the 2nd Tuesday of the month.

    Used by chores' `monthly_rules` and allowance's `custom_rules`. Rules
    missing either key are skipped silently. Empty/missing list → False.
    """
    if not rules:
        return False
    for rule in rules:
        ordinal = rule.get("ordinal")
        dow = rule.get("dayOfWeek")
        if dow is None or ordinal is None:
            continue
        if target.weekday() == dow and ordinal_of_weekday(target) == ordinal:
            return True
    return False
