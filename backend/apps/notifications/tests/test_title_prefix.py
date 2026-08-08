"""Notif refresh (v2) — recipient-name title prefix, and the Kids 1.3 carve-out.

Per-person notifications carry the recipient's name on the TITLE ("[name] -
<label>"). Because notify() runs once per recipient, the prefix renders the
right name for direct sends AND for notify_admins/notify_household fan-outs
(each admin's OWN name). Account-level notices opt out via
prefix_recipient_name=False.

APPLE_KIDS_1_3 §B2 narrows that to PARENT (admin) recipients only. A title
transits Expo's push service in cleartext, so a child's name on a title bound
for that child's own device informs nobody but Expo — a third party under
Apple Guideline 1.3. Kid-bound titles therefore render bare, via the same
opt-out path. Parent-facing BODIES are deliberately untouched (a parent with
three kids needs to know which one) — that is a separate product decision.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from apps.notifications.models import Notification
from apps.notifications.services import notify, notify_admins, notify_household
from factories import HouseholdFactory, ProfileFactory

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


def test_notify_prefixes_admin_recipient_name_on_title():
    hh = HouseholdFactory(timezone="UTC")
    parent = ProfileFactory(household=hh, admin=True, name="Mom")
    n = notify(parent, type=Notification.Type.CHORE_PENDING, title="Chore Awaiting Approval", body="b")
    assert n is not None
    assert n.title == "Mom - Chore Awaiting Approval"


def test_notify_omits_child_name_from_kid_bound_title():
    # Kids 1.3: no child name may reach Expo on the title.
    hh = HouseholdFactory(timezone="UTC")
    kid = ProfileFactory(household=hh, name="Sam")
    n = notify(kid, type=Notification.Type.CHORE_APPROVED, title="Chore Approved", body="b")
    assert n is not None
    assert n.title == "Chore Approved"
    assert "Sam" not in n.title


def test_household_fanout_names_parents_only():
    # One send, mixed audience: the parent's title carries their name, the
    # kid's does not.
    hh = HouseholdFactory(timezone="UTC")
    parent = ProfileFactory(household=hh, admin=True, name="Mom")
    kid = ProfileFactory(household=hh, name="Sam")
    notify_household(hh, type=Notification.Type.DAILY_OVERVIEW, title="Daily Check-In", body="b")
    assert Notification.objects.get(profile=parent).title == "Mom - Daily Check-In"
    assert Notification.objects.get(profile=kid).title == "Daily Check-In"


def test_notify_admins_uses_each_admins_own_name():
    hh = HouseholdFactory(timezone="UTC")
    mom = ProfileFactory(household=hh, admin=True, name="Mom")
    dad = ProfileFactory(household=hh, admin=True, name="Dad")
    notify_admins(hh, type=Notification.Type.CHORE_PENDING, title="Chore Awaiting Approval", body="b")
    titles = {
        Notification.objects.get(profile=mom).title,
        Notification.objects.get(profile=dad).title,
    }
    # Each parent sees their OWN name on the title — not one static title.
    assert titles == {"Mom - Chore Awaiting Approval", "Dad - Chore Awaiting Approval"}


def test_prefix_opt_out_leaves_title_bare():
    # Account-level notice (e.g. "Trial Ends In 3 Days") stays prefix-less.
    hh = HouseholdFactory(timezone="UTC")
    parent = ProfileFactory(household=hh, admin=True, name="Mom")
    notify_admins(
        hh,
        type=Notification.Type.TRIAL_ENDING,
        title="Trial Ends In 3 Days",
        body="b",
        prefix_recipient_name=False,
    )
    assert Notification.objects.get(profile=parent).title == "Trial Ends In 3 Days"
