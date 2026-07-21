"""Repair command for pre-existing orphaned chores
(docs/sweeps/TESTEMAIL3_ASSIGNEE_BUG_RECON.md — criterion 4).

The prod scan found 29 ACTIVE RECURRING chores with ZERO assignments
(testemail2's two child-deletion orphans + pre-#315 wizard artifacts).
They are listed in the Chores screen but can never generate an instance —
permanently off-calendar with no signal. The command deactivates exactly
that class so they surface as Paused + "Needs Assignment".

Scope guards under test:
  - on_request chores legitimately carry zero chore-level assignments
    (assigned per-instance) — NEVER touched
  - assigned recurring chores — never touched
  - already-inactive chores — never touched
  - default run is a DRY RUN; only --execute writes
"""

from __future__ import annotations

from io import StringIO

import pytest
from django.core.management import call_command

from apps.chores.models import Chore, ChoreAssignment
from factories import ChoreFactory, ProfileFactory

pytestmark = pytest.mark.django_db


@pytest.fixture()
def chores(household):
    profile = ProfileFactory(household=household)
    orphan = ChoreFactory(household=household, name="Clean Windows", schedule_type=Chore.ScheduleType.RECURRING)
    on_request = ChoreFactory(household=household, name="Wash Car", schedule_type=Chore.ScheduleType.ON_REQUEST)
    assigned = ChoreFactory(household=household, name="Dishes", schedule_type=Chore.ScheduleType.RECURRING)
    ChoreAssignment.objects.create(chore=assigned, profile=profile)
    inactive = ChoreFactory(
        household=household,
        name="Old Chore",
        schedule_type=Chore.ScheduleType.RECURRING,
        is_active=False,
    )
    return {
        "orphan": orphan,
        "on_request": on_request,
        "assigned": assigned,
        "inactive": inactive,
    }


def _run(*args) -> str:
    out = StringIO()
    call_command("repair_orphaned_chores", *args, stdout=out)
    return out.getvalue()


class TestRepairOrphanedChores:
    def test_dry_run_reports_but_does_not_change(self, chores):
        output = _run()

        assert "Clean Windows" in output
        assert "DRY RUN" in output
        chores["orphan"].refresh_from_db()
        assert chores["orphan"].is_active is True

    def test_execute_deactivates_only_the_orphan_class(self, chores):
        output = _run("--execute")

        for chore in chores.values():
            chore.refresh_from_db()
        assert chores["orphan"].is_active is False, "zero-assignment recurring → deactivated"
        assert chores["on_request"].is_active is True, "on_request is legitimately unassigned"
        assert chores["assigned"].is_active is True, "assigned chores untouched"
        assert chores["inactive"].is_active is False, "already-inactive untouched (still inactive)"
        assert "Clean Windows" in output

    def test_execute_is_idempotent(self, chores):
        _run("--execute")
        output = _run("--execute")

        assert "0" in output  # nothing left to repair on the second pass
        chores["orphan"].refresh_from_db()
        assert chores["orphan"].is_active is False
