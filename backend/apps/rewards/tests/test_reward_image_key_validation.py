"""COPPA sweep #5 — reward image_key writes must be household-scoped.

Parity with the chore-photo fix (PR-SEC-1): a write may only reference an S3
key under the caller's own `rewards/{household_id}/` segment. Without this an
admin could PATCH their reward's image_key to another household's key and have
it signed on read, disclosing another family's image.
"""

from __future__ import annotations

import pytest

from apps.rewards.models import Reward
from apps.users.admin_token import issue_admin_token
from factories import HouseholdFactory, HouseholdSubscriptionFactory, RewardFactory

pytestmark = pytest.mark.django_db

REWARDS_URL = "/api/rewards/"


@pytest.fixture()
def admin_client(api_client, household):
    """Owner JWT + admin token + active subscription (admin writes)."""
    HouseholdSubscriptionFactory(household=household, active=True)
    api_client.force_authenticate(user=household.owner)
    token, _ = issue_admin_token(household)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return api_client


class TestRewardImageKeyValidation:
    def test_accepts_own_household_key(self, admin_client, household):
        reward = RewardFactory(household=household)
        own_key = f"rewards/{household.id}/20260101000000_abc.jpg"

        resp = admin_client.patch(f"{REWARDS_URL}{reward.id}/", {"image_key": own_key}, format="json")

        assert resp.status_code == 200
        reward.refresh_from_db()
        assert reward.image_url == own_key

    def test_rejects_cross_household_key(self, admin_client, household):
        reward = RewardFactory(household=household)
        other = HouseholdFactory()
        foreign_key = f"rewards/{other.id}/20260101000000_abc.jpg"

        resp = admin_client.patch(f"{REWARDS_URL}{reward.id}/", {"image_key": foreign_key}, format="json")

        assert resp.status_code == 400
        assert "image_key" in resp.data
        reward.refresh_from_db()
        assert reward.image_url != foreign_key

    def test_rejects_foreign_prefix_key(self, admin_client, household):
        reward = RewardFactory(household=household)
        # A chore-photo key or an arbitrary bucket path is not a reward key.
        for bad in (f"chores/{household.id}/x.jpg", "other-bucket/x.jpg"):
            resp = admin_client.patch(f"{REWARDS_URL}{reward.id}/", {"image_key": bad}, format="json")
            assert resp.status_code == 400, bad

    def test_blank_key_clears_image(self, admin_client, household):
        reward = RewardFactory(household=household, image_url=f"rewards/{household.id}/old.jpg")

        resp = admin_client.patch(f"{REWARDS_URL}{reward.id}/", {"image_key": ""}, format="json")

        assert resp.status_code == 200
        reward.refresh_from_db()
        assert reward.image_url == ""

    def test_create_rejects_cross_household_key(self, admin_client, household):
        other = HouseholdFactory()
        payload = {
            "name": "Cross-key reward",
            "user_pricing": {"__all__": 50},
            "image_key": f"rewards/{other.id}/20260101000000_abc.jpg",
        }
        resp = admin_client.post(REWARDS_URL, payload, format="json")
        assert resp.status_code == 400
        assert not Reward.objects.filter(name="Cross-key reward").exists()
