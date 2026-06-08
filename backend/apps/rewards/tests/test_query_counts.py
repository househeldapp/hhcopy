"""N+1 regression guard for the redemption list endpoint (PR-PERF-1).

`RedemptionSerializer` reads `reward.name`/`reward.icon` per row; the queryset
must `select_related("reward")` so the count stays flat as redemptions grow.
"""

from __future__ import annotations

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from factories import RedemptionFactory, RewardFactory

pytestmark = pytest.mark.django_db


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _count(client, url):
    with CaptureQueriesContext(connection) as ctx:
        resp = client.get(url)
        assert resp.status_code == 200, resp.content
    return len(ctx.captured_queries)


class TestRedemptionListQueryCount:
    def test_redemption_list_does_not_scale_with_row_count(self, owner_client, household):
        reward = RewardFactory(household=household)
        RedemptionFactory(reward=reward)
        baseline = _count(owner_client, "/api/rewards/redemptions/")

        for _ in range(3):
            RedemptionFactory(reward=RewardFactory(household=household))
        scaled = _count(owner_client, "/api/rewards/redemptions/")

        assert scaled == baseline, (
            f"redemption list query count scaled with rows ({baseline} → {scaled}); "
            "reward FK is firing per-row queries (N+1)"
        )
