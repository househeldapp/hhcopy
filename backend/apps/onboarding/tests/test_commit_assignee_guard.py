"""Commit-time assignee-resolution guard
(docs/sweeps/TESTEMAIL3_ASSIGNEE_BUG_RECON.md — criterion 5).

Onboarding chore assignments are keyed by member NAME. When a name doesn't
resolve at commit-setup (member removed/renamed in the wizard after
assigning), the loop silently `continue`d — a RECURRING chore could commit
with zero assignments: active, listed, never generating, no signal (the
latent sibling of the child-deletion orphan bug).

The guard: a recurring chore that ends up with zero assignments at commit
is REPAIRED — committed deactivated (Paused + "Needs Assignment" in the
UI) with the unresolved names logged — never silently active. Raising is
deliberately avoided: commit-setup runs AFTER the $1 payment, so failing
the whole commit over a name mismatch would strand a paid signup.
"""

from __future__ import annotations

import pytest

from apps.chores.models import Chore, ChoreInstance
from apps.onboarding.services import commit_setup

pytestmark = pytest.mark.django_db


def _commit(household, chores: list[dict]) -> None:
    commit_setup(
        household=household,
        data={
            "members": [
                {"name": "Mom", "role": "admin"},
                {"name": "Kid", "role": "member"},
            ],
            "chores": chores,
        },
    )


class TestCommitAssigneeGuard:
    def test_criterion_5_unresolvable_assignee_does_not_commit_silently_active(self, household):
        _commit(
            household,
            [
                {
                    "name": "Ghost Chore",
                    "schedule_type": "recurring",
                    "recurrence_pattern": "daily",
                    # "Ghost" was removed from the roster after being assigned —
                    # the name no longer resolves at commit.
                    "assignments": [{"name": "Ghost", "rotation_order": 0}],
                }
            ],
        )

        chore = Chore.objects.get(name="Ghost Chore")
        assert chore.assignments.count() == 0
        assert chore.is_active is False, "a zero-assignment recurring chore must not commit silently active"
        assert ChoreInstance.objects.filter(chore=chore).count() == 0

    def test_partial_resolution_keeps_chore_active_with_resolved_assignees(self, household):
        _commit(
            household,
            [
                {
                    "name": "Shared Chore",
                    "schedule_type": "recurring",
                    "recurrence_pattern": "daily",
                    "assignments": [
                        {"name": "Kid", "rotation_order": 0},
                        {"name": "Ghost", "rotation_order": 1},
                    ],
                }
            ],
        )

        chore = Chore.objects.get(name="Shared Chore")
        assert chore.is_active is True
        names = [a.profile.name for a in chore.assignments.all()]
        assert names == ["Kid"]
        # Generation ran for the resolved assignee.
        assert ChoreInstance.objects.filter(chore=chore).count() > 0

    def test_resolved_assignees_unchanged(self, household):
        _commit(
            household,
            [
                {
                    "name": "Normal Chore",
                    "schedule_type": "recurring",
                    "recurrence_pattern": "daily",
                    "assignments": [{"name": "Kid", "rotation_order": 0}],
                }
            ],
        )

        chore = Chore.objects.get(name="Normal Chore")
        assert chore.is_active is True
        assert chore.assignments.count() == 1

    def test_on_request_chores_stay_active_without_assignments(self, household):
        """on_request presets carry no chore-level assignments by design
        (assigned per-instance at request time) — the guard must not
        deactivate them."""
        _commit(
            household,
            [
                {
                    "name": "Wash Car",
                    "schedule_type": "on_request",
                    "assignments": [],
                }
            ],
        )

        chore = Chore.objects.get(name="Wash Car")
        assert chore.is_active is True
