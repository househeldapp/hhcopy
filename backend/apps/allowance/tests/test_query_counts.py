"""N+1 regression guard for the point-adjustment list endpoint (PR-PERF-1).

`PointAdjustmentSerializer` reads `profile.name` per row; the queryset must
`select_related("profile")` so the count stays flat as adjustments grow.
"""

from __future__ import annotations

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.allowance.models import PointAdjustment
from factories import ProfileFactory

pytestmark = pytest.mark.django_db

ADJUSTMENTS_URL = "/api/allowance/adjustments/"


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _count(client, url):
    with CaptureQueriesContext(connection) as ctx:
        resp = client.get(url)
        assert resp.status_code == 200, resp.content
    return len(ctx.captured_queries)


class TestPointAdjustmentListQueryCount:
    def test_adjustment_list_does_not_scale_with_row_count(self, owner_client, household):
        PointAdjustment.objects.create(profile=ProfileFactory(household=household), amount=5)
        baseline = _count(owner_client, ADJUSTMENTS_URL)

        for _ in range(3):
            PointAdjustment.objects.create(profile=ProfileFactory(household=household), amount=5)
        scaled = _count(owner_client, ADJUSTMENTS_URL)

        assert scaled == baseline, (
            f"adjustment list query count scaled with rows ({baseline} → {scaled}); "
            "profile FK is firing per-row queries (N+1)"
        )
