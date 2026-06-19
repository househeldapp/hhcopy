"""Tests for QA Wave 3 Phase 3 B4: Stripe checkout extension +
trial_will_end notification.

Stripe is mocked at the SDK boundary so tests run hermetically — no
network, no Stripe test mode required to pass CI.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, patch

import pytest

from apps.notifications.models import Notification
from apps.subscriptions.models import HouseholdSubscription, SubscriptionPlan
from apps.subscriptions.services import create_checkout_session, handle_webhook_event
from apps.users.models import Household, Profile, User


@pytest.fixture
def household_with_admin(db):
    user = User.objects.create_user(email="trial-tester@example.com", password="pw")
    household = Household(owner=user, name="Trial Test Family")
    household.set_master_pin("1234")
    household.save()
    Profile.objects.create(household=household, name="Mom", role=Profile.Role.ADMIN)
    Profile.objects.create(household=household, name="Dad", role=Profile.Role.ADMIN)
    Profile.objects.create(household=household, name="Emma", role=Profile.Role.MEMBER)
    return household


@pytest.fixture
def plan(db):
    return SubscriptionPlan.objects.create(
        stripe_price_id="price_monthly_799",
        stripe_product_id="prod_houseHeldFamily",
        name="HouseHeld Family",
        amount_cents=799,
        currency="USD",
        interval=SubscriptionPlan.Interval.MONTHLY,
        is_active=True,
    )


# A test-shaped Stripe key — looks real enough to bypass the placeholder
# check in services.py without actually being a valid Stripe credential.
TEST_STRIPE_KEY = "sk_test_51TXMhwFakeKeyForUnitTestsOnly_PLACEHOLDER1234"


@pytest.mark.django_db
class TestCreateCheckoutSessionWithTrialFee:
    @patch("apps.subscriptions.services.stripe.checkout.Session.create")
    @patch("apps.subscriptions.services.stripe.Customer.create")
    @patch("apps.subscriptions.services.settings")
    def test_with_trial_fee_id_includes_two_line_items(
        self, mock_settings, mock_customer, mock_session, household_with_admin, plan
    ):
        mock_settings.STRIPE_SECRET_KEY = TEST_STRIPE_KEY
        mock_customer.return_value = MagicMock(id="cus_test123")
        mock_session.return_value = MagicMock(id="cs_test123", url="https://checkout.example/abc")

        result = create_checkout_session(
            household=household_with_admin,
            plan=plan,
            success_url="househeld://setup/complete",
            cancel_url="househeld://setup/payment",
            trial_days=7,
            trial_fee_price_id="price_trial_fee_100",
        )

        assert result == {"session_id": "cs_test123", "url": "https://checkout.example/abc"}
        # Verify the Stripe API call carried both line items + trial_period_days.
        call_kwargs = mock_session.call_args.kwargs
        line_items = call_kwargs["line_items"]
        assert len(line_items) == 2
        price_ids = [item["price"] for item in line_items]
        assert "price_monthly_799" in price_ids
        assert "price_trial_fee_100" in price_ids
        assert call_kwargs["subscription_data"]["trial_period_days"] == 7

    @patch("apps.subscriptions.services.stripe.checkout.Session.create")
    @patch("apps.subscriptions.services.stripe.Customer.create")
    @patch("apps.subscriptions.services.settings")
    def test_without_trial_fee_id_keeps_single_line_item(
        self, mock_settings, mock_customer, mock_session, household_with_admin, plan
    ):
        """Backward compat: callers that don't pass trial_fee_price_id
        still get the legacy single-line-item checkout."""
        mock_settings.STRIPE_SECRET_KEY = TEST_STRIPE_KEY
        mock_customer.return_value = MagicMock(id="cus_test123")
        mock_session.return_value = MagicMock(id="cs_test123", url="https://checkout.example/abc")

        create_checkout_session(
            household=household_with_admin,
            plan=plan,
            success_url="x",
            cancel_url="y",
            trial_days=7,
        )

        line_items = mock_session.call_args.kwargs["line_items"]
        assert len(line_items) == 1
        assert line_items[0]["price"] == "price_monthly_799"

    @patch("apps.subscriptions.services.stripe.checkout.Session.create")
    @patch("apps.subscriptions.services.stripe.Customer.create")
    @patch("apps.subscriptions.services.settings")
    def test_no_trial_days_omits_trial_period_days(
        self, mock_settings, mock_customer, mock_session, household_with_admin, plan
    ):
        mock_settings.STRIPE_SECRET_KEY = TEST_STRIPE_KEY
        mock_customer.return_value = MagicMock(id="cus_test123")
        mock_session.return_value = MagicMock(id="cs_test123", url="https://checkout.example/abc")

        create_checkout_session(
            household=household_with_admin,
            plan=plan,
            success_url="x",
            cancel_url="y",
        )

        sub_data = mock_session.call_args.kwargs["subscription_data"]
        assert "trial_period_days" not in sub_data


@pytest.mark.django_db
class TestCheckoutEndpointWithTrialFee:
    """B6 supplement: the public CheckoutSessionView passes
    settings.STRIPE_PRICE_ID_TRIAL_FEE through to the service when
    the request body has with_trial_fee=true.
    """

    def _login(self, client, household):
        client.force_authenticate(user=household.owner)
        return client

    @patch("apps.subscriptions.services.stripe.checkout.Session.create")
    @patch("apps.subscriptions.services.stripe.Customer.create")
    @patch("apps.subscriptions.services.settings")
    @patch("apps.subscriptions.views.settings")
    def test_with_trial_fee_true_passes_configured_price_id(
        self,
        mock_view_settings,
        mock_service_settings,
        mock_customer,
        mock_session,
        household_with_admin,
        plan,
    ):
        from rest_framework.test import APIClient

        mock_view_settings.STRIPE_PRICE_ID_TRIAL_FEE = "price_trial_fee_100_configured"
        mock_view_settings.PAYMENT_WEBSITE_URL = "https://app.example"
        mock_service_settings.STRIPE_SECRET_KEY = TEST_STRIPE_KEY
        mock_customer.return_value = MagicMock(id="cus_test123")
        mock_session.return_value = MagicMock(id="cs_test_with_fee", url="https://checkout.example/with_fee")

        client = self._login(APIClient(), household_with_admin)
        resp = client.post(
            "/api/subscriptions/checkout/",
            {
                "stripe_price_id": "price_monthly_799",
                "trial_days": 7,
                "with_trial_fee": True,
                "success_url": "https://app.example/success",
                "cancel_url": "https://app.example/cancel",
            },
            format="json",
        )

        assert resp.status_code == 200, resp.data
        # Verify the Stripe API call had both line items.
        line_items = mock_session.call_args.kwargs["line_items"]
        assert len(line_items) == 2
        price_ids = [item["price"] for item in line_items]
        assert "price_monthly_799" in price_ids
        assert "price_trial_fee_100_configured" in price_ids

    @patch("apps.subscriptions.services.stripe.checkout.Session.create")
    @patch("apps.subscriptions.services.stripe.Customer.create")
    @patch("apps.subscriptions.services.settings")
    @patch("apps.subscriptions.views.settings")
    def test_with_trial_fee_default_false_uses_legacy_single_item(
        self,
        mock_view_settings,
        mock_service_settings,
        mock_customer,
        mock_session,
        household_with_admin,
        plan,
    ):
        """R1 server-owned policy: a re-subscribe (a household that has subscribed
        before — started_at set) gets the single-line-item checkout with NO trial
        fee, regardless of any client with_trial_fee/trial_days. The client flags
        are ignored; subscription history decides."""
        from django.utils import timezone
        from rest_framework.test import APIClient

        from apps.subscriptions.models import HouseholdSubscription

        mock_view_settings.STRIPE_PRICE_ID_TRIAL_FEE = "price_trial_fee_100_configured"
        mock_view_settings.PAYMENT_WEBSITE_URL = "https://app.example"
        mock_service_settings.STRIPE_SECRET_KEY = TEST_STRIPE_KEY
        mock_customer.return_value = MagicMock(id="cus_test123")
        mock_session.return_value = MagicMock(id="cs_test_no_fee", url="https://checkout.example/no_fee")

        # Previously subscribed (then canceled) → not a new household → no fee.
        HouseholdSubscription.objects.create(
            household=household_with_admin,
            status=HouseholdSubscription.Status.CANCELED,
            started_at=timezone.now(),
        )

        client = self._login(APIClient(), household_with_admin)
        resp = client.post(
            "/api/subscriptions/checkout/",
            {
                "stripe_price_id": "price_monthly_799",
                # Client still sends trial intent; server ignores it on re-subscribe.
                "trial_days": 7,
                "with_trial_fee": True,
                "success_url": "https://app.example/success",
                "cancel_url": "https://app.example/cancel",
            },
            format="json",
        )

        assert resp.status_code == 200, resp.data
        line_items = mock_session.call_args.kwargs["line_items"]
        assert len(line_items) == 1
        assert line_items[0]["price"] == "price_monthly_799"

    @patch("apps.subscriptions.services.stripe.checkout.Session.create")
    @patch("apps.subscriptions.services.stripe.Customer.create")
    @patch("apps.subscriptions.services.settings")
    @patch("apps.subscriptions.views.settings")
    def test_with_trial_fee_true_but_env_unset_returns_400(
        self,
        mock_view_settings,
        mock_service_settings,
        mock_customer,
        mock_session,
        household_with_admin,
        plan,
    ):
        """Defensive: if a caller asks for the trial fee but the server
        wasn't configured with STRIPE_PRICE_ID_TRIAL_FEE, return a 400
        rather than silently creating a misshapen checkout."""
        from rest_framework.test import APIClient

        mock_view_settings.STRIPE_PRICE_ID_TRIAL_FEE = ""
        mock_view_settings.PAYMENT_WEBSITE_URL = "https://app.example"
        mock_service_settings.STRIPE_SECRET_KEY = TEST_STRIPE_KEY

        client = self._login(APIClient(), household_with_admin)
        resp = client.post(
            "/api/subscriptions/checkout/",
            {
                "stripe_price_id": "price_monthly_799",
                "trial_days": 7,
                "with_trial_fee": True,
                "success_url": "https://app.example/success",
                "cancel_url": "https://app.example/cancel",
            },
            format="json",
        )

        assert resp.status_code == 400
        assert "Trial fee price is not configured" in str(resp.data)
        # No Stripe call should have happened.
        mock_session.assert_not_called()


@pytest.mark.django_db
class TestTrialWillEndNotifies:
    def _event(self, household):
        sub, _ = HouseholdSubscription.objects.get_or_create(household=household)
        sub.stripe_subscription_id = "sub_trial_will_end_test"
        sub.save(update_fields=["stripe_subscription_id"])

        trial_end = datetime.now(UTC) + timedelta(days=3)
        return {
            "id": "evt_trial_warn_1",
            "type": "customer.subscription.trial_will_end",
            "created": int(datetime.now(UTC).timestamp()),
            "data": {
                "object": {
                    "id": "sub_trial_will_end_test",
                    "customer": "cus_trial_will_end",
                    "trial_end": int(trial_end.timestamp()),
                    "metadata": {"household_id": str(household.id)},
                }
            },
        }

    def test_trial_will_end_creates_notification_per_admin(
        self, household_with_admin, django_capture_on_commit_callbacks
    ):
        event = self._event(household_with_admin)
        with django_capture_on_commit_callbacks(execute=True):
            handle_webhook_event(event)

        notifications = Notification.objects.filter(
            type=Notification.Type.TRIAL_ENDING,
            profile__household=household_with_admin,
        )
        # Two admins on the household → two notifications.
        assert notifications.count() == 2
        admins = set(notifications.values_list("profile__name", flat=True))
        assert admins == {"Mom", "Dad"}
        # Body mentions the trial wrap-up.
        assert any("trial" in n.body.lower() or "Trial" in n.title for n in notifications)

    def test_trial_will_end_does_not_notify_members(self, household_with_admin, django_capture_on_commit_callbacks):
        """Only admins get the trial-ending nudge — kids don't manage
        the subscription so they don't need the push."""
        with django_capture_on_commit_callbacks(execute=True):
            handle_webhook_event(self._event(household_with_admin))
        member_notifications = Notification.objects.filter(
            type=Notification.Type.TRIAL_ENDING,
            profile__role=Profile.Role.MEMBER,
        )
        assert member_notifications.count() == 0

    def test_duplicate_event_does_not_create_duplicate_notifications(
        self, household_with_admin, django_capture_on_commit_callbacks
    ):
        """notify() dedupes on dedupe_key so Stripe retries don't spam.

        Note: the SubscriptionEvent log dedupes on stripe_event_id; this
        test changes the event_id but keeps the same trial_end so the
        notification dedupe_key collides — exercising the notification
        layer's idempotency, not the event-log layer's."""
        event_a = self._event(household_with_admin)
        event_b = self._event(household_with_admin)
        event_b["id"] = "evt_trial_warn_2"  # different event, same trial_end

        with django_capture_on_commit_callbacks(execute=True):
            handle_webhook_event(event_a)
        with django_capture_on_commit_callbacks(execute=True):
            handle_webhook_event(event_b)

        notifications = Notification.objects.filter(
            type=Notification.Type.TRIAL_ENDING,
            profile__household=household_with_admin,
        )
        # Still 2 (one per admin), not 4.
        assert notifications.count() == 2
