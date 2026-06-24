from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from apps.scheduling.recurrence import matches_custom_rules, matches_monthly_days

from .models import AllowanceConfig

# How far ahead to scan for the next matching payout date. 400 days covers
# every monthly/custom cadence (incl. "last weekday") with margin; a config
# that can never match (e.g. CUSTOM with empty rules) returns None rather than
# looping forever.
_HORIZON_DAYS = 400


def compute_next_payment_date(config: AllowanceConfig, *, after: date | None = None) -> date | None:
    """The next scheduled allowance payout date strictly after ``after``
    (default: today, UTC).

    Honors the configured cadence:
      - DAILY    -> the next calendar day
      - WEEKLY   -> next date whose weekday == config.day_of_week
                    (**Python Mon=0** via date.weekday() — deliberately NOT the
                    JS Sun=0 convention used for custom_rules; see the landmine
                    note in apps.scheduling.recurrence.js_weekday)
      - MONTHLY  -> next date in monthly_days (falls back to legacy day_of_month)
      - CUSTOM   -> next date matching any custom_rule (ordinal 1..5 | -1 + dayOfWeek)
      - DISABLED -> None

    Returns None when disabled or nothing matches within the horizon. Pure
    function over config fields + the shared recurrence evaluators — no
    persistence, safe to call from the serializer on every read.
    """
    if config.period == AllowanceConfig.Period.DISABLED:
        return None

    start = after or datetime.now(UTC).date()
    # MONTHLY prefers the multi-select list; fall back to the legacy single day.
    monthly_days = config.monthly_days or ([config.day_of_month] if config.day_of_month else [])

    for offset in range(1, _HORIZON_DAYS + 1):
        target = start + timedelta(days=offset)
        if config.period == AllowanceConfig.Period.DAILY:
            return target
        if config.period == AllowanceConfig.Period.WEEKLY and target.weekday() == int(config.day_of_week or 0):
            return target
        if config.period == AllowanceConfig.Period.MONTHLY and matches_monthly_days(target, monthly_days):
            return target
        if config.period == AllowanceConfig.Period.CUSTOM and matches_custom_rules(target, config.custom_rules):
            return target
    return None
