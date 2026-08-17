"""current_period_start/end must mirror from the subscription ITEM.

Stripe moved both fields off the Subscription object and onto each
subscription item in API version **2025-03-31.basil**. That predates both
versions in play — the code pin (``2026-01-28.clover``) and the live webhook
endpoint (``2026-04-22.dahlia``) — so `_apply_subscription_state` read an
absent top-level key and mirrored NULL on every real payload. Verified on the
live wire: the `customer.subscription.created` event and
`stripe.Subscription.retrieve` both deliver `items.data[0]` fully expanded
with both fields present, and neither carries them at the top level.

Because the absent key was assigned unconditionally, the bug was silent — the
mirror looked synced (status, plan and interval were all correct) while the
renewal date was NULL. These tests pin the shape, not just the value.

Named criteria:
  criterion 1: a post-basil payload (periods on items[0], absent at the top
               level) mirrors both fields — the actual regression
  criterion 2: a pre-basil payload (periods at the top level only) still
               mirrors, so an older-version endpoint or a replayed event does
               not regress
  criterion 3: a payload carrying periods in NEITHER place leaves an already
               stored value intact — the unconditional assignment is what
               nulled these fields, and a re-null would undo the backfill
  criterion 4: the backfill command fills NULL rows from items[0], never
               overwrites a populated value (seed_demo's demo household), and
               reports 404s (dead test-mode rows) instead of raising
"""

from __future__ import annotations

from datetime import UTC, datetime
from io import StringIO
from unittest.mock import patch

import pytest
import stripe
from django.core.management import call_command

from apps.subscriptions.models import HouseholdSubscription, SubscriptionPlan
from apps.subscriptions.services import handle_webhook_event
from factories import SubscriptionPlanFactory

pytestmark = pytest.mark.django_db

PERIOD_START = 1_786_843_838
PERIOD_END = 1_787_448_638

EXPECTED_START = datetime.fromtimestamp(PERIOD_START, tz=UTC)
EXPECTED_END = datetime.fromtimestamp(PERIOD_END, tz=UTC)


@pytest.fixture()
def monthly_plan() -> SubscriptionPlan:
    return SubscriptionPlanFactory(name="Monthly", interval=SubscriptionPlan.Interval.MONTHLY, amount_cents=799)


def _item(plan: SubscriptionPlan, *, with_periods: bool) -> dict:
    """One subscription item. `with_periods` toggles the post-basil shape."""
    item: dict = {"id": "si_1", "price": {"id": plan.stripe_price_id, "recurring": {"interval": "month"}}}
    if with_periods:
        item["current_period_start"] = PERIOD_START
        item["current_period_end"] = PERIOD_END
    return item


def _event(household, plan, *, item_periods: bool, top_level_periods: bool) -> dict:
    obj: dict = {
        "id": "sub_live",
        "status": "trialing",
        "metadata": {"household_id": str(household.id)},
        "items": {"data": [_item(plan, with_periods=item_periods)]},
    }
    if top_level_periods:
        obj["current_period_start"] = PERIOD_START
        obj["current_period_end"] = PERIOD_END
    return {
        "id": "evt_period_shape",
        "type": "customer.subscription.created",
        "created": PERIOD_START,
        "data": {"object": obj},
    }


class TestPeriodMirrorReadsTheItem:
    def test_criterion_1_post_basil_payload_mirrors_from_items(self, household, monthly_plan):
        """The live shape: periods on items[0], absent at the top level."""
        handle_webhook_event(_event(household, monthly_plan, item_periods=True, top_level_periods=False))

        sub = HouseholdSubscription.objects.get(household=household)
        assert sub.current_period_start == EXPECTED_START
        assert sub.current_period_end == EXPECTED_END
        # The fields that always worked must keep working — this payload is the
        # one that produced a correct-looking mirror with NULL dates.
        assert sub.status == HouseholdSubscription.Status.TRIALING
        assert sub.billing_interval == SubscriptionPlan.Interval.MONTHLY

    def test_criterion_2_pre_basil_top_level_payload_still_mirrors(self, household, monthly_plan):
        handle_webhook_event(_event(household, monthly_plan, item_periods=False, top_level_periods=True))

        sub = HouseholdSubscription.objects.get(household=household)
        assert sub.current_period_start == EXPECTED_START
        assert sub.current_period_end == EXPECTED_END

    def test_criterion_3_absent_in_both_places_preserves_stored_value(self, household, monthly_plan):
        HouseholdSubscription.objects.create(
            household=household,
            stripe_subscription_id="sub_live",
            status=HouseholdSubscription.Status.ACTIVE,
            plan=monthly_plan,
            billing_interval=monthly_plan.interval,
            current_period_start=EXPECTED_START,
            current_period_end=EXPECTED_END,
        )

        handle_webhook_event(_event(household, monthly_plan, item_periods=False, top_level_periods=False))

        sub = HouseholdSubscription.objects.get(household=household)
        assert sub.current_period_start == EXPECTED_START, "a period-less payload must not null a good value"
        assert sub.current_period_end == EXPECTED_END


@patch("apps.subscriptions.management.commands.backfill_subscription_periods._stripe_key_is_placeholder")
@patch("apps.subscriptions.management.commands.backfill_subscription_periods.stripe.Subscription.retrieve")
class TestBackfillCommand:
    def _null_row(self, household, plan, sub_id="sub_live") -> HouseholdSubscription:
        return HouseholdSubscription.objects.create(
            household=household,
            stripe_subscription_id=sub_id,
            status=HouseholdSubscription.Status.ACTIVE,
            plan=plan,
            billing_interval=plan.interval,
        )

    def test_criterion_4a_fills_null_row_from_items(self, mock_retrieve, mock_key, household, monthly_plan):
        mock_key.return_value = False
        row = self._null_row(household, monthly_plan)
        assert row.current_period_end is None
        mock_retrieve.return_value = {
            "id": "sub_live",
            "status": "active",
            "items": {"data": [_item(monthly_plan, with_periods=True)]},
        }

        out = StringIO()
        call_command("backfill_subscription_periods", stdout=out)

        row.refresh_from_db()
        assert row.current_period_start == EXPECTED_START
        assert row.current_period_end == EXPECTED_END
        assert "updated 1 subscription(s)" in out.getvalue()

    def test_criterion_4b_dry_run_writes_nothing(self, mock_retrieve, mock_key, household, monthly_plan):
        mock_key.return_value = False
        row = self._null_row(household, monthly_plan)
        mock_retrieve.return_value = {
            "id": "sub_live",
            "status": "active",
            "items": {"data": [_item(monthly_plan, with_periods=True)]},
        }

        call_command("backfill_subscription_periods", "--dry-run", stdout=StringIO())

        row.refresh_from_db()
        assert row.current_period_end is None

    def test_criterion_4c_populated_row_is_never_touched(self, mock_retrieve, mock_key, household, monthly_plan):
        """seed_demo's demo household writes these directly — they must survive."""
        mock_key.return_value = False
        seeded_start = datetime(2027, 5, 18, 20, 48, 49, tzinfo=UTC)
        seeded_end = datetime(2028, 5, 18, 20, 48, 49, tzinfo=UTC)
        row = HouseholdSubscription.objects.create(
            household=household,
            stripe_subscription_id="sub_live",
            status=HouseholdSubscription.Status.ACTIVE,
            plan=monthly_plan,
            billing_interval=monthly_plan.interval,
            current_period_start=seeded_start,
            current_period_end=seeded_end,
        )

        out = StringIO()
        call_command("backfill_subscription_periods", stdout=out)

        row.refresh_from_db()
        assert row.current_period_start == seeded_start
        assert row.current_period_end == seeded_end
        # A fully populated row must not even be fetched from Stripe.
        mock_retrieve.assert_not_called()
        assert "1 skipped as already populated" in out.getvalue()

    def test_criterion_4d_stripe_404_is_reported_not_raised(self, mock_retrieve, mock_key, household, monthly_plan):
        """Legacy test-mode rows 404 under the live key; they must not block the run."""
        mock_key.return_value = False
        row = self._null_row(household, monthly_plan, sub_id="sub_test_mode_legacy")
        mock_retrieve.side_effect = stripe.InvalidRequestError(
            "No such subscription: 'sub_test_mode_legacy'", param="id", http_status=404
        )

        out = StringIO()
        call_command("backfill_subscription_periods", stdout=out)

        row.refresh_from_db()
        assert row.current_period_end is None
        assert "1 not found at Stripe (404)" in out.getvalue()
        assert "updated 0 subscription(s)" in out.getvalue()

    def test_criterion_4e_rerun_after_success_is_a_noop(self, mock_retrieve, mock_key, household, monthly_plan):
        mock_key.return_value = False
        self._null_row(household, monthly_plan)
        mock_retrieve.return_value = {
            "id": "sub_live",
            "status": "active",
            "items": {"data": [_item(monthly_plan, with_periods=True)]},
        }
        call_command("backfill_subscription_periods", stdout=StringIO())

        mock_retrieve.reset_mock()
        out = StringIO()
        call_command("backfill_subscription_periods", stdout=out)

        assert "updated 0 subscription(s)" in out.getvalue()
        mock_retrieve.assert_not_called()
