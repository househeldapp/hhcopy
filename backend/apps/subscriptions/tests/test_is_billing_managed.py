"""``is_billing_managed`` — the flag that stops a dead billing control rendering.

★ Why this exists. HouseHeld's third Apple 3.1.1 rejection was caused by a
priced "Switch to Annual" button that a reviewer could tap and that could only
fail. Two independent defects lined up:

  1. ``seed_demo`` creates the demo household's subscription ``status=ACTIVE``
     with no plan FK and no Stripe ids (correct — admin writes must not 402),
     and left ``billing_interval`` blank. ``resolved_billing_interval`` then
     returned "", and the CLIENT's ``resolveBillingCycle`` fell through to a
     ``'monthly'`` default — so the upgrade affordance rendered.
  2. Nothing in the API told the client that the row had no Stripe
     subscription behind it, so every billing action was offered and every one
     would raise.

This module pins the server half of the fix. The client half (text instead of
a control, and the native link-out) is pinned by
mobile/__tests__/screens/SubscriptionNativeLinkOut.test.tsx.

Named criteria:
  criterion 1: the property is True only when a real Stripe subscription id is
               present, and False for blank — the exact condition every
               billing service call requires
  criterion 2: /subscriptions/me/ exposes it, so the client never has to infer
               it from plan/interval shape (the inference that produced the bug)
  criterion 3: the Stripe identifiers themselves are NEVER serialized — the
               flag is a boolean precisely so ids stay server-side
  criterion 4: the seeded demo household is representable: is_billing_managed
               False AND a non-blank interval, so neither half of the original
               defect can recur
"""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.subscriptions.models import HouseholdSubscription, SubscriptionPlan
from apps.subscriptions.serializers import HouseholdSubscriptionSerializer

pytestmark = pytest.mark.django_db


def _sub(household, **kwargs) -> HouseholdSubscription:
    defaults = {
        "status": HouseholdSubscription.Status.ACTIVE,
        "current_period_end": timezone.now() + timedelta(days=30),
    }
    defaults.update(kwargs)
    return HouseholdSubscription.objects.create(household=household, **defaults)


class TestIsBillingManagedProperty:
    """criterion 1."""

    def test_true_with_a_stripe_subscription_id(self, household):
        sub = _sub(household, stripe_subscription_id="sub_live_123")
        assert sub.is_billing_managed is True

    def test_false_when_blank(self, household):
        # The demo household's shape. Every billing service call
        # (cancel/resume/switch) needs stripe_subscription_id and raises
        # without it, so an actionable control here can only error.
        sub = _sub(household)
        assert sub.is_billing_managed is False

    def test_a_customer_id_alone_is_not_enough(self, household):
        # A customer can exist with no subscription (abandoned checkout). The
        # flag tracks the SUBSCRIPTION, because that is what the billing calls
        # operate on — gating on the customer id would re-open the bug.
        sub = _sub(household, stripe_customer_id="cus_123")
        assert sub.is_billing_managed is False


class TestSerializerExposure:
    """criteria 2 + 3."""

    def test_me_endpoint_exposes_the_flag(self, auth_client, household):
        _sub(household, stripe_subscription_id="sub_live_123")

        resp = auth_client.get("/api/subscriptions/me/")

        assert resp.status_code == 200
        assert resp.data["is_billing_managed"] is True

    def test_me_endpoint_reports_false_for_an_unbacked_row(self, auth_client, household):
        _sub(household)

        resp = auth_client.get("/api/subscriptions/me/")

        assert resp.status_code == 200
        assert resp.data["is_billing_managed"] is False

    def test_stripe_identifiers_are_never_serialized(self, household):
        # criterion 3. The flag exists so the client can gate without ever
        # receiving an id. A regression that "helpfully" adds the id to the
        # payload would leak billing identifiers to every household member's
        # device.
        sub = _sub(household, stripe_subscription_id="sub_live_123", stripe_customer_id="cus_123")

        data = HouseholdSubscriptionSerializer(sub).data

        assert "is_billing_managed" in data
        assert "stripe_subscription_id" not in data
        assert "stripe_customer_id" not in data
        assert "sub_live_123" not in str(data)
        assert "cus_123" not in str(data)


class TestSeededDemoHouseholdIsRepresentable:
    """criterion 4 — both halves of the original defect, together."""

    def test_demo_subscription_is_unmanaged_and_has_a_concrete_interval(self):
        from django.core.management import call_command

        call_command("seed_demo", verbosity=0)

        sub = HouseholdSubscription.objects.exclude(household__owner=None).first()
        assert sub is not None

        # Half 1: no Stripe subscription → no actionable billing control.
        assert sub.is_billing_managed is False
        # Half 2: a concrete interval, so the client's resolveBillingCycle
        # never has to fall through to its 'monthly' default and offer the
        # wrong affordance. Yearly matches the year-long current_period_end.
        assert sub.resolved_billing_interval == SubscriptionPlan.Interval.YEARLY
        assert sub.billing_interval != ""
