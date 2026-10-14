"""Sweep S-31 — deleting the account must stop Stripe billing.

On staging (×3) the account deletion returned 200 and removed the user,
household and subscription rows, while the Stripe subscription stayed
``active`` and kept renewing — a family billed with no account left to
cancel from. These tests construct exactly that state: a live Stripe-backed
HouseholdSubscription, then the real deletion endpoint behind a fresh parent
token. Stripe itself is mocked; the assertions are on what we ask of it and
on what survives in our database.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest
import stripe

from apps.compliance.models import DataDeletionRequest
from apps.subscriptions.models import HouseholdSubscription
from apps.users.models import Household, User

pytestmark = pytest.mark.django_db

URL = "/api/compliance/account/delete/"


@pytest.fixture()
def live_stripe_sub(household) -> HouseholdSubscription:
    return HouseholdSubscription.objects.create(
        household=household,
        stripe_subscription_id="sub_live",
        stripe_customer_id="cus_live",
        status=HouseholdSubscription.Status.TRIALING,
    )


@pytest.fixture()
def stripe_ready():
    """A real-looking Stripe key, and no S3 writes."""
    with (
        patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False),
        patch("apps.chores.photo_storage.default_storage"),
    ):
        yield


@pytest.mark.usefixtures("stripe_ready")
class TestAccountDeletionStopsStripeBilling:
    @patch("apps.subscriptions.services.stripe.Subscription.cancel")
    @patch("apps.subscriptions.services.stripe.Subscription.retrieve", return_value={"status": "active"})
    def test_deleting_the_account_cancels_the_stripe_subscription(
        self, _retrieve, mock_cancel, parent_client, household, live_stripe_sub
    ):
        owner_id = household.owner_id

        resp = parent_client.post(URL)

        assert resp.status_code == 200, resp.content
        mock_cancel.assert_called_once_with("sub_live")
        assert not User.objects.filter(pk=owner_id).exists()
        req = DataDeletionRequest.objects.get(type=DataDeletionRequest.Type.FULL_ACCOUNT)
        billing = next(s for s in req.deletion_log if s.get("step") == "stripe_cancel")
        assert billing == {"step": "stripe_cancel", "subscription_id": "sub_live", "result": "canceled"}

    @patch("apps.subscriptions.services.stripe.Subscription.cancel")
    @patch("apps.subscriptions.services.stripe.Subscription.retrieve", return_value={"status": "active"})
    def test_a_stripe_failure_stops_the_deletion_with_nothing_deleted(
        self, _retrieve, mock_cancel, parent_client, household, live_stripe_sub
    ):
        mock_cancel.side_effect = stripe.APIConnectionError("upstream unreachable")
        owner_id, household_id = household.owner_id, household.id

        resp = parent_client.post(URL)

        assert resp.status_code == 503
        detail = resp.json()["detail"]
        assert detail and "upstream unreachable" not in detail
        # The whole point: never delete the account while the billing lives on.
        assert User.objects.filter(pk=owner_id).exists()
        assert Household.objects.filter(pk=household_id).exists()
        assert HouseholdSubscription.objects.filter(pk=live_stripe_sub.pk).exists()
        assert not DataDeletionRequest.objects.exists()

    @patch("apps.subscriptions.services.stripe.Subscription.cancel")
    @patch("apps.subscriptions.services.stripe.Subscription.retrieve")
    def test_a_subscription_already_gone_at_stripe_does_not_block_deletion(
        self, mock_retrieve, mock_cancel, parent_client, household, live_stripe_sub
    ):
        mock_retrieve.side_effect = stripe.InvalidRequestError(
            "No such subscription: 'sub_live'", param="id", code="resource_missing"
        )

        resp = parent_client.post(URL)

        assert resp.status_code == 200
        mock_cancel.assert_not_called()
        assert not User.objects.filter(pk=household.owner_id).exists()

    @patch("apps.subscriptions.services.stripe.Subscription.cancel")
    @patch("apps.subscriptions.services.stripe.Subscription.retrieve", return_value={"status": "canceled"})
    def test_an_already_canceled_subscription_is_not_cancelled_again(
        self, _retrieve, mock_cancel, parent_client, household, live_stripe_sub
    ):
        resp = parent_client.post(URL)

        assert resp.status_code == 200
        mock_cancel.assert_not_called()

    @patch("apps.subscriptions.services.stripe.Subscription.cancel")
    @patch("apps.subscriptions.services.stripe.Subscription.retrieve")
    def test_an_apple_billed_household_makes_no_stripe_call(self, mock_retrieve, mock_cancel, parent_client, household):
        HouseholdSubscription.objects.create(
            household=household,
            provider=HouseholdSubscription.Provider.APPLE,
            apple_original_transaction_id="2000000123456789",
            status=HouseholdSubscription.Status.ACTIVE,
        )

        resp = parent_client.post(URL)

        assert resp.status_code == 200
        mock_retrieve.assert_not_called()
        mock_cancel.assert_not_called()

    @patch("apps.subscriptions.services.stripe.Subscription.cancel")
    @patch("apps.subscriptions.services.stripe.Subscription.retrieve")
    def test_no_subscription_at_all_makes_no_stripe_call(self, mock_retrieve, mock_cancel, parent_client):
        resp = parent_client.post(URL)

        assert resp.status_code == 200
        mock_retrieve.assert_not_called()
        mock_cancel.assert_not_called()
