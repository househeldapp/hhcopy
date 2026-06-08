"""Recurrence evaluator tests — focus on the `ordinal: -1` ("Last") support.

Anchors (Python weekday: Mon=0 … Sun=6):
  - Feb 2026 has FOUR Sundays: 1, 8, 15, 22 (last = the 4th, Feb 22).
  - Mar 2026 has FIVE Sundays: 1, 8, 15, 22, 29 (last = the 5th, Mar 29).
This pair is what exposes the old bug: a fixed `ordinal: 5` ("Last" in the
old UI) silently never fires in a 4-Sunday month.
"""

from __future__ import annotations

from datetime import date

from apps.scheduling.recurrence import matches_custom_rules

SUN = 6
LAST = [{"ordinal": -1, "dayOfWeek": SUN}]


class TestLastOrdinal:
    def test_last_matches_5th_sunday_in_a_5_sunday_month(self):
        assert matches_custom_rules(date(2026, 3, 29), LAST) is True

    def test_last_does_not_match_the_4th_sunday_when_a_5th_exists(self):
        # In March (5 Sundays) the 4th Sunday is NOT the last.
        assert matches_custom_rules(date(2026, 3, 22), LAST) is False

    def test_last_matches_4th_sunday_in_a_4_sunday_month(self):
        # In February (4 Sundays) the 4th Sunday IS the last.
        assert matches_custom_rules(date(2026, 2, 22), LAST) is True

    def test_last_ignores_non_matching_weekday(self):
        assert matches_custom_rules(date(2026, 2, 21), LAST) is False  # a Saturday

    def test_multi_rule_first_plus_last(self):
        rules = [{"ordinal": 1, "dayOfWeek": SUN}, {"ordinal": -1, "dayOfWeek": SUN}]
        assert matches_custom_rules(date(2026, 2, 1), rules) is True  # 1st Sun
        assert matches_custom_rules(date(2026, 2, 22), rules) is True  # last Sun
        assert matches_custom_rules(date(2026, 2, 15), rules) is False  # 3rd Sun


class TestLiteralOrdinalsUnchanged:
    def test_literal_5th_still_matches_only_a_real_5th(self):
        assert matches_custom_rules(date(2026, 3, 29), [{"ordinal": 5, "dayOfWeek": SUN}]) is True

    def test_literal_5th_never_matches_in_a_4_sunday_month(self):
        # Documents the legacy behaviour that `ordinal: -1` now fixes.
        assert matches_custom_rules(date(2026, 2, 22), [{"ordinal": 5, "dayOfWeek": SUN}]) is False

    def test_first_ordinal_unchanged(self):
        assert matches_custom_rules(date(2026, 2, 1), [{"ordinal": 1, "dayOfWeek": SUN}]) is True
        assert matches_custom_rules(date(2026, 2, 8), [{"ordinal": 1, "dayOfWeek": SUN}]) is False
