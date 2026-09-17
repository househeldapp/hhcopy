"""The household that reaches ``(setup)/payment`` in its consented state.

★ Three invariants, and the command is worthless if any one of them slips —
each puts the household on a DIFFERENT screen, and all three failures look like
"the walk is broken" rather than "the fixture is wrong":

  * ZERO profiles          → otherwise `onboardingGate` sends it to /profile-select
  * coppa_consent_at set   → otherwise `payment.tsx` demands the $1 charge
  * NOT entitled           → otherwise the `consented` step never renders
"""

from __future__ import annotations

import pytest
from django.core.management import call_command

from apps.subscriptions.models import HouseholdSubscription
from apps.users.models import Household, Profile, User

pytestmark = pytest.mark.django_db

EMAIL = "setupwalk@demo.household"


def _household() -> Household:
    return Household.objects.get(owner__email=EMAIL)


class TestTheWalkableState:
    def test_creates_a_household_with_no_profiles(self):
        call_command("create_setup_walk_household")

        # Bound to a name so the repo's two ruff versions (pre-commit's and uv's)
        # cannot disagree about how to wrap an assert message.
        why = "any profile routes the login to /profile-select, never into the setup funnel"
        assert Profile.objects.filter(household=_household()).count() == 0, why

    def test_consent_is_stamped_so_the_dollar_charge_is_not_demanded(self):
        call_command("create_setup_walk_household")

        assert _household().coppa_consent_at is not None

    def test_the_household_is_not_entitled(self):
        call_command("create_setup_walk_household")

        sub = HouseholdSubscription.objects.get(household=_household())
        assert sub.is_entitled is False, "entitled means the consented step never renders"

    def test_the_owner_can_actually_log_in(self):
        """★ The credentials are printed once and never recoverable, so a
        password that does not authenticate would strand the walk with no
        diagnosis. Verified rather than assumed."""
        out = _run_and_capture()
        password = _field(out, "password")

        user = User.objects.get(email=EMAIL)
        assert user.check_password(password) is True
        assert user.check_password(password + "x") is False


class TestReWalking:
    """★ Completing the walk runs commit-setup, which creates the admin profile.
    One profile is enough to make the setup funnel unreachable, so --reset must
    remove it — otherwise a second walk silently lands on /profile-select."""

    def test_reset_deletes_profiles_created_by_a_completed_walk(self):
        call_command("create_setup_walk_household")
        household = _household()
        Profile.objects.create(household=household, name="Dad", role=Profile.Role.ADMIN, avatar_color="#2563EB")
        assert Profile.objects.filter(household=household).count() == 1

        call_command("create_setup_walk_household", "--reset")

        assert Profile.objects.filter(household=household).count() == 0

    def test_reset_clears_entitlement_gained_during_the_walk(self):
        call_command("create_setup_walk_household")
        sub = HouseholdSubscription.objects.get(household=_household())
        sub.apple_original_transaction_id = "2000009999999999"
        sub.apple_expires_at = __import__("django.utils.timezone", fromlist=["timezone"]).now()
        sub.save()

        call_command("create_setup_walk_household", "--reset")

        sub.refresh_from_db()
        assert sub.is_entitled is False
        assert sub.apple_original_transaction_id == ""

    def test_a_plain_rerun_does_not_rotate_credentials(self):
        """★ The negative control on idempotency. A re-run that silently changed
        the password would strand whoever is mid-walk with no way back."""
        out = _run_and_capture()
        password = _field(out, "password")

        call_command("create_setup_walk_household")

        assert User.objects.get(email=EMAIL).check_password(password) is True

    def test_rotate_does_change_them(self):
        """Positive control for the assertion above — otherwise it would pass
        against a command that could never change a password at all."""
        out = _run_and_capture()
        first = _field(out, "password")

        out2 = _run_and_capture("--rotate")
        second = _field(out2, "password")

        assert second != first
        assert User.objects.get(email=EMAIL).check_password(second) is True
        assert User.objects.get(email=EMAIL).check_password(first) is False


# --- helpers ---------------------------------------------------------------


def _run_and_capture(*args: str) -> str:
    from io import StringIO

    buf = StringIO()
    call_command("create_setup_walk_household", *args, stdout=buf)
    return buf.getvalue()


def _field(out: str, label: str) -> str:
    for line in out.splitlines():
        if line.strip().startswith(label):
            return line.split(":", 1)[1].strip()
    raise AssertionError(f"{label!r} not found in command output:\n{out}")
