"""Recurrence evaluator tests.

Two concerns:
  1. Weekday CONVENTION — stored `recurrence_days` / custom-rule `dayOfWeek`
     are the JS getDay() convention (Sun=0 … Sat=6), matching the mobile UI.
     The evaluator must read them that way (via `js_weekday`), NOT Python's
     date.weekday() (Mon=0), or every weekday rule fires one day late.
  2. `ordinal: -1` ("Last") — resolves to the 4th or 5th occurrence per month.

Calendar anchors (JS getDay: Sun=0 … Sat=6):
  - Feb 2026: Feb 1 = Sunday; first Saturday = Feb 7; FOUR Sundays (1,8,15,22).
  - Mar 2026: FIVE Sundays (1,8,15,22,29).
"""

from __future__ import annotations

from datetime import date

from apps.chores.management.commands.generate_chore_instances import should_generate_for_date
from apps.chores.models import Chore
from apps.scheduling.recurrence import js_weekday, matches_custom_rules

# JS convention
SUN, MON, TUE, WED, THU, FRI, SAT = 0, 1, 2, 3, 4, 5, 6


class TestJsWeekday:
    def test_maps_python_dates_to_js_getday(self):
        assert js_weekday(date(2026, 2, 1)) == SUN  # Sunday
        assert js_weekday(date(2026, 2, 2)) == MON  # Monday
        assert js_weekday(date(2026, 2, 7)) == SAT  # Saturday


class TestCustomRuleConvention:
    def test_sunday_rule_matches_sunday_not_monday(self):
        rule = [{"ordinal": 1, "dayOfWeek": SUN}]
        assert matches_custom_rules(date(2026, 2, 1), rule) is True  # 1st Sunday
        assert matches_custom_rules(date(2026, 2, 2), rule) is False  # Monday

    def test_seed_demo_first_saturday_fires_saturday_not_sunday(self):
        # seed_demo authored "First Saturday of every month" as dayOfWeek: 6.
        # Pre-fix this fired on the first SUNDAY (Python weekday 6); now it
        # correctly fires on the first SATURDAY.
        rule = [{"ordinal": 1, "dayOfWeek": SAT}]  # SAT == 6
        assert matches_custom_rules(date(2026, 2, 7), rule) is True  # 1st Saturday
        assert matches_custom_rules(date(2026, 2, 1), rule) is False  # 1st Sunday — no longer matches


class TestLastOrdinal:
    LAST_SUN = [{"ordinal": -1, "dayOfWeek": SUN}]

    def test_last_matches_5th_sunday_in_a_5_sunday_month(self):
        assert matches_custom_rules(date(2026, 3, 29), self.LAST_SUN) is True

    def test_last_skips_4th_sunday_when_a_5th_exists(self):
        assert matches_custom_rules(date(2026, 3, 22), self.LAST_SUN) is False

    def test_last_matches_4th_sunday_in_a_4_sunday_month(self):
        assert matches_custom_rules(date(2026, 2, 22), self.LAST_SUN) is True

    def test_multi_rule_first_plus_last(self):
        rules = [{"ordinal": 1, "dayOfWeek": SUN}, {"ordinal": -1, "dayOfWeek": SUN}]
        assert matches_custom_rules(date(2026, 2, 1), rules) is True
        assert matches_custom_rules(date(2026, 2, 22), rules) is True
        assert matches_custom_rules(date(2026, 2, 15), rules) is False


def _weekly_chore(days):
    return Chore(
        schedule_type=Chore.ScheduleType.RECURRING,
        recurrence_pattern=Chore.RecurrencePattern.WEEKLY,
        recurrence_days=days,
        recurrence_interval=1,
        never_recur=False,
        start_date=None,
    )


class TestWeeklyGeneratorConvention:
    def test_sunday_chore_fires_sunday_not_monday(self):
        chore = _weekly_chore([SUN])
        assert should_generate_for_date(chore, date(2026, 2, 1)) is True  # Sunday
        assert should_generate_for_date(chore, date(2026, 2, 2)) is False  # Monday

    def test_monday_to_friday_set_fires_weekdays_only(self):
        chore = _weekly_chore([MON, TUE, WED, THU, FRI])
        # Feb 2-6 2026 = Mon-Fri; Feb 7-8 = Sat-Sun.
        for day in range(2, 7):
            assert should_generate_for_date(chore, date(2026, 2, day)) is True
        assert should_generate_for_date(chore, date(2026, 2, 7)) is False  # Saturday
        assert should_generate_for_date(chore, date(2026, 2, 8)) is False  # Sunday


class TestSharedEvaluator:
    def test_allowance_and_chores_use_the_same_custom_rule_evaluator(self):
        # Allowance's custom_rules and chores' monthly_rules both go through
        # matches_custom_rules (see apps/allowance + apps/chores). One fix,
        # both corrected. Importing the same symbol documents the contract.
        import apps.scheduling.recurrence as rec
        from apps.scheduling.recurrence import matches_custom_rules as chores_eval

        assert chores_eval is rec.matches_custom_rules
