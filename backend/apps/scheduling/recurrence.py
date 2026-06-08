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

import calendar
from datetime import date
from typing import Any


def js_weekday(target: date) -> int:
    """Day-of-week in the **JS `getDay()` convention: Sun=0 … Sat=6**.

    This is the convention the mobile UI stores in chores' `recurrence_days`
    and in chores'/allowance's custom-rule `dayOfWeek` — the pickers index
    Sun-first arrays (`['Sun','Mon',…]`) and send the index verbatim, and the
    mobile schedule preview reads it back with date-fns `getDay()`. The
    evaluator MUST match that, so weekday comparisons go through here.

    Python's `date.weekday()` is Mon=0…Sun=6; `isoweekday() % 7` remaps to
    Sun=0…Sat=6.

    NOTE: `AllowanceConfig.day_of_week` (the WEEKLY-payment field) is a
    SEPARATE mechanism on the **Python Mon=0** convention (its mobile picker is
    Monday-first) and is NOT evaluated here — do not route it through this.
    """
    return target.isoweekday() % 7


def is_last_weekday_of_month(target: date) -> bool:
    """True if `target` is the LAST occurrence of its weekday in its month —
    i.e. adding 7 days would roll into the next month.

    This is what `ordinal: -1` ("Last") means. It correctly resolves to the
    4th occurrence in a 4-occurrence month and the 5th in a 5-occurrence month,
    fixing the old behaviour where a fixed `ordinal: 5` silently never fired in
    a 4-occurrence month.
    """
    days_in_month = calendar.monthrange(target.year, target.month)[1]
    return target.day + 7 > days_in_month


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
    `{"ordinal": 1..5 | -1, "dayOfWeek": 0..6}` — e.g. {"ordinal": 1, "dayOfWeek": 2}
    means the 1st Tuesday of the month. `ordinal: -1` means the LAST occurrence
    of that weekday (resolves to the 4th or 5th depending on the month).

    `dayOfWeek` is the **JS convention (Sun=0 … Sat=6)** — see `js_weekday()`.
    Used by chores' `monthly_rules` and allowance's `custom_rules` (one shared
    evaluator → this fix corrects both). Rules missing either key are skipped
    silently. Empty/missing list → False.
    """
    if not rules:
        return False
    for rule in rules:
        ordinal = rule.get("ordinal")
        dow = rule.get("dayOfWeek")
        if dow is None or ordinal is None:
            continue
        if js_weekday(target) != dow:
            continue
        if ordinal == -1:
            if is_last_weekday_of_month(target):
                return True
        elif ordinal_of_weekday(target) == ordinal:
            return True
    return False
