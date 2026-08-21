"""XP engine — settlement, rollover, and the integrity constraints.

The acceptance criteria live here:
  * a kid completing everything in a week levels EXACTLY once
  * a late completion in the following period triggers the missed level-up
    without double-awarding
  * a backfilled instance cannot make a correction negative
  * no level-up fires twice for one period
"""

from __future__ import annotations

from datetime import date, timedelta

import pytest
from django.db.utils import IntegrityError

from apps.chores.models import Chore, ChoreInstance
from apps.gamification.models import XPTransaction
from apps.gamification.period_award import (
    already_settled,
    apply_rollover,
    awarded_so_far,
    rollover_candidates,
    settle_period,
)
from apps.gamification.period_xp import PERIOD_XP_AWARD
from apps.users.models import Profile
from factories import ChoreFactory, ChoreInstanceFactory, ProfileFactory

pytestmark = pytest.mark.django_db

CLOSED = date(2026, 8, 10)  # a Monday
OPEN = CLOSED + timedelta(days=7)


def mk(profile, *, effort=Chore.EffortLevel.MEDIUM, status, due, **kw):
    chore = ChoreFactory(household=profile.household, effort_level=effort)
    return ChoreInstanceFactory(chore=chore, assigned_to=profile, status=status, due_date=due, **kw)


def xp(profile) -> int:
    return Profile.objects.get(pk=profile.pk).total_xp


def level(profile) -> int:
    return Profile.objects.get(pk=profile.pk).current_level


class TestSettlement:
    def test_full_week_levels_exactly_once(self):
        """★ Acceptance: complete everything → exactly one level, any effort mix."""
        p = ProfileFactory()
        mk(p, effort=Chore.EffortLevel.HIGH, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        mk(p, effort=Chore.EffortLevel.LOW, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        start_level = level(p)

        result = settle_period(p, CLOSED)

        assert result.written
        assert result.amount == PERIOD_XP_AWARD
        assert xp(p) == PERIOD_XP_AWARD
        assert level(p) == start_level + 1
        assert result.level_up is True

    def test_partial_week_awards_the_proportion(self):
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        mk(p, status=ChoreInstance.Status.INCOMPLETE, due=CLOSED)
        assert settle_period(p, CLOSED).amount == 50
        assert xp(p) == 50

    def test_freezes_the_ratio_on_the_row(self):
        """★ numerator/denominator are stored, not derived on read."""
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        mk(p, status=ChoreInstance.Status.INCOMPLETE, due=CLOSED)
        settle_period(p, CLOSED)

        row = XPTransaction.objects.get(profile=p, source=XPTransaction.Source.PERIOD)
        assert row.numerator == 2
        assert row.denominator == 4
        assert row.period_start == CLOSED

    def test_nothing_assigned_levels_anyway(self):
        p = ProfileFactory()
        result = settle_period(p, CLOSED)
        assert result.amount == PERIOD_XP_AWARD
        row = XPTransaction.objects.get(profile=p, source=XPTransaction.Source.PERIOD)
        assert row.denominator == 0
        assert "nothing assigned" in row.description

    def test_parents_level_on_their_own_chores(self):
        """★ Settled: same formula as kids, no parent-specific branch."""
        parent = ProfileFactory(admin=True)
        mk(parent, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        mk(parent, status=ChoreInstance.Status.INCOMPLETE, due=CLOSED)
        assert settle_period(parent, CLOSED).amount == 50


class TestNoDoubleAward:
    def test_second_settle_is_a_no_op(self):
        """★ Acceptance: no level-up fires twice for one period.

        The hourly command re-runs every tick by design, so this is the
        property that keeps it safe.
        """
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=CLOSED)

        first = settle_period(p, CLOSED)
        after_first = xp(p)
        level_after_first = level(p)

        second = settle_period(p, CLOSED)

        assert first.written is True
        assert second.written is False
        assert second.deduped is True, "the DB constraint must be what rejects it"
        assert xp(p) == after_first, "total_xp must not move on the second run"
        assert level(p) == level_after_first
        assert XPTransaction.objects.filter(profile=p, source=XPTransaction.Source.PERIOD).count() == 1

    def test_twenty_reruns_award_once(self):
        """A full week of hourly ticks after the boundary."""
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        for _ in range(20):
            settle_period(p, CLOSED)
        assert xp(p) == PERIOD_XP_AWARD
        assert XPTransaction.objects.filter(profile=p, source=XPTransaction.Source.PERIOD).count() == 1

    def test_the_constraint_is_real_at_the_database(self):
        """Bypass the service layer entirely — the index must reject it."""
        p = ProfileFactory()
        XPTransaction.objects.create(profile=p, amount=10, source=XPTransaction.Source.PERIOD, period_start=CLOSED)
        with pytest.raises(IntegrityError):
            XPTransaction.objects.create(profile=p, amount=10, source=XPTransaction.Source.PERIOD, period_start=CLOSED)

    def test_the_constraint_does_not_block_a_different_period(self):
        p = ProfileFactory()
        XPTransaction.objects.create(profile=p, amount=10, source=XPTransaction.Source.PERIOD, period_start=CLOSED)
        XPTransaction.objects.create(profile=p, amount=10, source=XPTransaction.Source.PERIOD, period_start=OPEN)
        assert XPTransaction.objects.filter(profile=p, source=XPTransaction.Source.PERIOD).count() == 2

    def test_the_constraint_does_not_block_another_profile(self):
        a = ProfileFactory()
        b = ProfileFactory(household=a.household)
        for p in (a, b):
            XPTransaction.objects.create(profile=p, amount=10, source=XPTransaction.Source.PERIOD, period_start=CLOSED)
        assert XPTransaction.objects.filter(source=XPTransaction.Source.PERIOD).count() == 2

    def test_period_rows_do_not_disturb_the_chore_constraint(self):
        """The pre-existing chore constraint is scoped source="chore" and stays so."""
        p = ProfileFactory()
        c = ChoreFactory(household=p.household)
        i = ChoreInstanceFactory(chore=c, assigned_to=p)
        XPTransaction.objects.create(profile=p, amount=5, source=XPTransaction.Source.CHORE, reference_id=i.id)
        # Same reference_id, different source — permitted.
        XPTransaction.objects.create(
            profile=p,
            amount=5,
            source=XPTransaction.Source.PERIOD_ROLLOVER,
            reference_id=i.id,
            period_start=CLOSED,
        )
        with pytest.raises(IntegrityError):
            XPTransaction.objects.create(profile=p, amount=5, source=XPTransaction.Source.CHORE, reference_id=i.id)


class TestRollover:
    def test_late_completion_triggers_the_missed_level_up(self):
        """★ Acceptance: forgot it Sunday, did it Monday — still levels."""
        p = ProfileFactory()
        done = mk(p, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        late = mk(p, status=ChoreInstance.Status.INCOMPLETE, due=CLOSED)

        settle_period(p, CLOSED)
        assert xp(p) == 50
        level_at_close = level(p)

        # The child completes the forgotten chore in the following period.
        late.status = ChoreInstance.Status.APPROVED
        late.approved_at = ChoreInstance.objects.get(pk=done.pk).approved_at
        late.save()
        # approved_at must be AFTER the settlement for it to read as late.
        settlement = XPTransaction.objects.get(profile=p, source=XPTransaction.Source.PERIOD)
        late.approved_at = settlement.created_at + timedelta(hours=1)
        late.save(update_fields=["approved_at"])

        correction = apply_rollover(late)

        assert correction.written is True
        assert correction.amount == 50, "topped up to the full period award"
        assert xp(p) == PERIOD_XP_AWARD
        assert level(p) == level_at_close + 1
        assert correction.level_up is True

    def test_rollover_does_not_double_award(self):
        """★ Acceptance: the correction is a TOP-UP, not a second full award."""
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        late = mk(p, status=ChoreInstance.Status.INCOMPLETE, due=CLOSED)
        settle_period(p, CLOSED)

        late.status = ChoreInstance.Status.APPROVED
        late.save()
        settlement = XPTransaction.objects.get(profile=p, source=XPTransaction.Source.PERIOD)
        late.approved_at = settlement.created_at + timedelta(hours=1)
        late.save(update_fields=["approved_at"])

        apply_rollover(late)
        total_after_first = xp(p)

        # Every subsequent hourly tick must be a no-op.
        for _ in range(10):
            apply_rollover(late)

        assert xp(p) == total_after_first == PERIOD_XP_AWARD
        assert awarded_so_far(p, CLOSED) == PERIOD_XP_AWARD
        assert (
            XPTransaction.objects.filter(
                profile=p, source=XPTransaction.Source.PERIOD_ROLLOVER, reference_id=late.id
            ).count()
            == 1
        )

    def test_two_chores_forgotten_on_different_days_both_correct(self):
        """Why the correction is keyed on the INSTANCE, not the period.

        Keying it on (profile, period_start) would cap a period at one
        correction and silently drop the second late completion.
        """
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        late_a = mk(p, status=ChoreInstance.Status.INCOMPLETE, due=CLOSED)
        late_b = mk(p, status=ChoreInstance.Status.INCOMPLETE, due=CLOSED)
        settle_period(p, CLOSED)
        settlement = XPTransaction.objects.get(profile=p, source=XPTransaction.Source.PERIOD)
        assert xp(p) == 33  # 2 of 6 effort

        for n, late in enumerate((late_a, late_b), start=1):
            late.status = ChoreInstance.Status.APPROVED
            late.approved_at = settlement.created_at + timedelta(hours=n)
            late.save()
            assert apply_rollover(late).written is True

        assert xp(p) == PERIOD_XP_AWARD
        assert XPTransaction.objects.filter(profile=p, source=XPTransaction.Source.PERIOD_ROLLOVER).count() == 2

    def test_rollover_is_a_no_op_when_the_period_never_settled(self):
        p = ProfileFactory()
        late = mk(p, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        result = apply_rollover(late)
        assert result.written is False
        assert xp(p) == 0


class TestBackfillCannotGoNegative:
    def test_backfilled_instance_cannot_make_a_correction_negative(self):
        """★ Acceptance, and the reason the denominator is frozen.

        `generate_chore_instances --date` and past-dated on-request chores can
        both add rows to a CLOSED window. With a recomputed denominator the
        ratio would drop and the correction would be negative — the system
        would end a child's week by taking XP away. The frozen denominator
        makes that unreachable.
        """
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        late = mk(p, status=ChoreInstance.Status.INCOMPLETE, due=CLOSED)
        settle_period(p, CLOSED)
        settlement = XPTransaction.objects.get(profile=p, source=XPTransaction.Source.PERIOD)
        assert settlement.denominator == 4
        assert xp(p) == 50

        # A parent backfills THREE more chores into the closed week.
        for _ in range(3):
            mk(p, status=ChoreInstance.Status.INCOMPLETE, due=CLOSED + timedelta(days=2))
        # A recomputed denominator would now be 10, so 2/10 = 20 XP < 50 already paid.

        late.status = ChoreInstance.Status.APPROVED
        late.approved_at = settlement.created_at + timedelta(hours=1)
        late.save()
        correction = apply_rollover(late)

        assert correction.amount >= 0
        assert xp(p) >= 50, "a backfill must never reduce XP already awarded"
        # Frozen denominator 4, numerator now 4 → full award, topped up by 50.
        assert xp(p) == PERIOD_XP_AWARD
        assert not XPTransaction.objects.filter(profile=p, amount__lt=0).exists()

    def test_no_negative_row_is_ever_written(self):
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        settle_period(p, CLOSED)
        for _ in range(5):
            mk(p, status=ChoreInstance.Status.INCOMPLETE, due=CLOSED)
        for instance in ChoreInstance.objects.filter(assigned_to=p):
            apply_rollover(instance)
        assert not XPTransaction.objects.filter(profile=p, amount__lt=0).exists()


class TestRolloverCandidates:
    def test_only_instances_finished_after_settlement_qualify(self):
        """Keeps the hourly job cheap — see rollover_candidates' docstring."""
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        settle_period(p, CLOSED)
        # Everything already counted at settle: nothing to correct.
        assert rollover_candidates(p, OPEN) == []

    def test_a_late_completion_becomes_a_candidate(self):
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        late = mk(p, status=ChoreInstance.Status.INCOMPLETE, due=CLOSED)
        settle_period(p, CLOSED)
        settlement = XPTransaction.objects.get(profile=p, source=XPTransaction.Source.PERIOD)

        late.status = ChoreInstance.Status.APPROVED
        late.approved_at = settlement.created_at + timedelta(hours=1)
        late.save()

        assert [i.id for i in rollover_candidates(p, OPEN)] == [late.id]

    def test_bounded_to_the_immediately_preceding_period(self):
        """★ Settled: one period back only.

        A level-up for a week the child has forgotten is worse than none.
        """
        p = ProfileFactory()
        two_back = CLOSED - timedelta(days=7)
        mk(p, status=ChoreInstance.Status.APPROVED, due=two_back)
        settle_period(p, two_back)
        # Asking about the period after CLOSED looks only at CLOSED, never at
        # two_back — so the older week's rows are invisible.
        assert rollover_candidates(p, OPEN) == []

    def test_no_candidates_when_nothing_was_settled(self):
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=CLOSED)
        assert already_settled(p, CLOSED) is False
        assert rollover_candidates(p, OPEN) == []
