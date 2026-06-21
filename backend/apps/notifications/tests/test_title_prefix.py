"""Notif refresh (v2) — recipient-name title prefix.

Per-person notifications carry the recipient's name on the TITLE ("[name] -
<label>"). Because notify() runs once per recipient, the prefix renders the
right name for direct sends AND for notify_admins/notify_household fan-outs
(each admin's OWN name). Account-level notices opt out via
prefix_recipient_name=False.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from apps.notifications.models import Notification
from apps.notifications.services import notify, notify_admins
from factories import HouseholdFactory, ProfileFactory

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


def test_notify_prefixes_recipient_name_on_title():
    hh = HouseholdFactory(timezone="UTC")
    kid = ProfileFactory(household=hh, name="Sam")
    n = notify(kid, type=Notification.Type.CHORE_APPROVED, title="Chore Approved", body="b")
    assert n is not None
    assert n.title == "Sam - Chore Approved"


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
