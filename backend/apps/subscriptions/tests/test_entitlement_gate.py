"""T-1 Phase B (Backend P1) — subscription entitlement gate (the 402 backend end).

Counterpart to the mobile 402 `subscription_lapsed` axios interceptor: this
proves what the API actually returns when a household's subscription lapses
mid-session. `IsHouseholdEntitled` raises `SubscriptionLapsed`, and the project
exception handler rewrites it to HTTP 402 + `code: subscription_lapsed` (DRF
would otherwise emit a generic 403). Together with `apiInterceptors.test.ts`
this tests the 402 path at both ends.

The reward viewset (admin-gated create composes
[IsAuthenticated, IsAdminProfile, IsHouseholdEntitled]) is the vehicle: the
admin token is always valid here, so only entitlement varies.
"""

from __future__ import annotations

import pytest

from apps.subscriptions.models import HouseholdSubscription
from apps.users.admin_token import issue_admin_token
from factories import HouseholdSubscriptionFactory, RewardFactory

pytestmark = pytest.mark.django_db

REWARDS_URL = "/api/rewards/"


@pytest.fixture()
def admin_client(api_client, household):
    """Owner JWT + valid admin token — leaves entitlement as the only variable."""
    api_client.force_authenticate(user=household.owner)
    token, _ = issue_admin_token(household)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return api_client


def _create_reward(client):
    return client.post(
        REWARDS_URL, {"name": "Movie Night", "icon": "🎬", "user_pricing": {"__all__": 10}}, format="json"
    )


class TestEntitlementGate402:
    def test_no_subscription_blocks_admin_mutation_with_402(self, admin_client):
        resp = _create_reward(admin_client)
        assert resp.status_code == 402
        assert resp.data["code"] == "subscription_lapsed"

    @pytest.mark.parametrize(
        "status",
        [
            HouseholdSubscription.Status.CANCELED,
            HouseholdSubscription.Status.PAST_DUE,
            HouseholdSubscription.Status.UNPAID,
            HouseholdSubscription.Status.NONE,
        ],
    )
    def test_lapsed_statuses_block_with_402(self, admin_client, household, status):
        HouseholdSubscriptionFactory(household=household, status=status)
        resp = _create_reward(admin_client)
        assert resp.status_code == 402
        assert resp.data["code"] == "subscription_lapsed"

    @pytest.mark.parametrize("trait", ["active", "trialing"])
    def test_entitled_statuses_allow_mutation(self, admin_client, household, trait):
        HouseholdSubscriptionFactory(household=household, **{trait: True})
        resp = _create_reward(admin_client)
        assert resp.status_code == 201

    def test_reads_stay_open_for_a_lapsed_household(self, admin_client, household):
        # Lapsed households keep read access to existing data — only mutations gate.
        HouseholdSubscriptionFactory(household=household, status=HouseholdSubscription.Status.CANCELED)
        RewardFactory(household=household, name="Existing")
        resp = admin_client.get(REWARDS_URL)
        assert resp.status_code == 200
        names = {r["name"] for r in (resp.data["results"] if isinstance(resp.data, dict) else resp.data)}
        assert "Existing" in names
