"""PR-SEC-2 — retention cron must erase S3 photos with the rows (S1 P1 #9).

Pre-fix, purge_old_data deleted stale ChoreInstance rows but never their S3
photo keys — minors' photos accumulated orphaned (and unreferenced, so
undeletable) in the bucket on a schedule, defeating the COPPA retention
window the command exists to enforce.
"""

from __future__ import annotations

from datetime import timedelta
from io import StringIO
from unittest.mock import patch

import pytest
from django.core.management import call_command
from django.utils import timezone

from apps.chores.models import ChoreInstance
from factories import ChoreFactory, ChoreInstanceFactory, ProfileFactory

pytestmark = pytest.mark.django_db

STALE = timezone.now() - timedelta(days=400)


def _instance(household, *, photos, created_at):
    chore = ChoreFactory(household=household)
    profile = ProfileFactory(household=household)
    inst = ChoreInstanceFactory(
        chore=chore,
        assigned_to=profile,
        status=ChoreInstance.Status.APPROVED,
        photos=photos,
    )
    # created_at is auto_now_add — backdate via queryset update.
    ChoreInstance.objects.filter(pk=inst.pk).update(created_at=created_at)
    return inst


class TestPurgeDeletesPhotos:
    @patch("apps.chores.photo_storage.default_storage")
    def test_stale_instance_photos_deleted_from_storage(self, mock_storage, household):
        keys = [
            f"chores/{household.id}/20250101120000_aaa.jpg",
            f"chores/{household.id}/20250101120001_bbb.jpg",
        ]
        inst = _instance(household, photos=keys, created_at=STALE)

        call_command("purge_old_data", stdout=StringIO())

        assert not ChoreInstance.objects.filter(pk=inst.pk).exists()
        deleted = {call.args[0] for call in mock_storage.delete.call_args_list}
        assert deleted == set(keys)

    @patch("apps.chores.photo_storage.default_storage")
    def test_recent_instance_photos_untouched(self, mock_storage, household):
        key = f"chores/{household.id}/20260601120000_ccc.jpg"
        inst = _instance(household, photos=[key], created_at=timezone.now() - timedelta(days=10))

        call_command("purge_old_data", stdout=StringIO())

        assert ChoreInstance.objects.filter(pk=inst.pk).exists()
        mock_storage.delete.assert_not_called()

    @patch("apps.chores.photo_storage.default_storage")
    def test_dry_run_deletes_nothing(self, mock_storage, household):
        key = f"chores/{household.id}/20250101120000_ddd.jpg"
        inst = _instance(household, photos=[key], created_at=STALE)

        out = StringIO()
        call_command("purge_old_data", "--dry-run", stdout=out)

        assert ChoreInstance.objects.filter(pk=inst.pk).exists()
        mock_storage.delete.assert_not_called()
        # The plan must surface how many photo keys WOULD be erased.
        assert "photo" in out.getvalue().lower()

    @patch("apps.chores.photo_storage.default_storage")
    def test_storage_failure_does_not_block_row_purge(self, mock_storage, household):
        # Best-effort, matching the compliance erasure path: a storage error
        # is logged, the retention delete still completes.
        mock_storage.delete.side_effect = OSError("s3 down")
        key = f"chores/{household.id}/20250101120000_eee.jpg"
        inst = _instance(household, photos=[key], created_at=STALE)

        call_command("purge_old_data", stdout=StringIO())

        assert not ChoreInstance.objects.filter(pk=inst.pk).exists()
