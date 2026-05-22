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

    def test_trial_will_end_creates_notification_per_admin(self, household_with_admin):
        event = self._event(household_with_admin)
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

    def test_trial_will_end_does_not_notify_members(self, household_with_admin):
        """Only admins get the trial-ending nudge — kids don't manage
        the subscription so they don't need the push."""
        handle_webhook_event(self._event(household_with_admin))
        member_notifications = Notification.objects.filter(
            type=Notification.Type.TRIAL_ENDING,
            profile__role=Profile.Role.MEMBER,
        )
        assert member_notifications.count() == 0

    def test_duplicate_event_does_not_create_duplicate_notifications(self, household_with_admin):
        """notify() dedupes on dedupe_key so Stripe retries don't spam.

        Note: the SubscriptionEvent log dedupes on stripe_event_id; this
        test changes the event_id but keeps the same trial_end so the
        notification dedupe_key collides — exercising the notification
        layer's idempotency, not the event-log layer's."""
        event_a = self._event(household_with_admin)
        event_b = self._event(household_with_admin)
        event_b["id"] = "evt_trial_warn_2"  # different event, same trial_end

        handle_webhook_event(event_a)
        handle_webhook_event(event_b)

        notifications = Notification.objects.filter(
            type=Notification.Type.TRIAL_ENDING,
            profile__household=household_with_admin,
        )
        # Still 2 (one per admin), not 4.
        assert notifications.count() == 2
