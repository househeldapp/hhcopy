"""The App Review demo household command — created correctly, and idempotent about credentials."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone

from apps.subscriptions.models import HouseholdSubscription
from apps.users.models import Household, Profile, User

pytestmark = pytest.mark.django_db

EMAIL = "review@demo.household"


def _run(*args):
    from io import StringIO

    out = StringIO()
    call_command("create_review_demo_household", *args, stdout=out)
    return out.getvalue()


def _password_from(output: str) -> str:
    for line in output.splitlines():
        if line.strip().startswith("password"):
            return line.split(":", 1)[1].strip()
    raise AssertionError(f"no password line in:\n{output}")


def _pin_from(output: str) -> str:
    for line in output.splitlines():
        if line.strip().startswith("master PIN"):
            return line.split(":", 1)[1].strip()
    raise AssertionError(f"no PIN line in:\n{output}")


class TestCreation:
    def test_creates_an_unentitled_household_the_purchase_screen_will_show(self):
        _run()
        user = User.objects.get(email=EMAIL)
        household = Household.objects.get(owner=user)
        sub = HouseholdSubscription.objects.get(household=household)

        # ★ The whole point: NOT trial/active, so subscribe.tsx renders the plan
        # picker and the Apple button instead of the nothing-to-do branch.
        assert sub.status not in {
            HouseholdSubscription.Status.TRIALING,
            HouseholdSubscription.Status.ACTIVE,
        }
        assert sub.is_entitled is False

    def test_household_is_past_consent_and_onboarding(self):
        """Without these the client routes back into setup and re-demands the $1."""
        _run()
        household = Household.objects.get(owner=User.objects.get(email=EMAIL))
        assert household.coppa_consent_at is not None
        assert household.onboarding_completed_at is not None

    def test_has_an_admin_profile_to_sign_in_as(self):
        _run()
        household = Household.objects.get(owner=User.objects.get(email=EMAIL))
        assert household.profiles.filter(role=Profile.Role.ADMIN).exists()

    def test_printed_credentials_actually_work(self):
        """★ The notes are copied from this output, so it must be the truth."""
        output = _run()
        user = User.objects.get(email=EMAIL)
        household = Household.objects.get(owner=user)

        assert user.check_password(_password_from(output))
        assert household.check_master_pin(_pin_from(output))

    def test_pin_is_never_the_seed_demo_pin(self):
        output = _run()
        assert _pin_from(output) not in {"1234", "1233"}

    def test_does_not_disturb_the_existing_seed_demo_household(self):
        call_command("seed_demo", "--reset")
        before = User.objects.get(email="bryson@demo.household")
        before_sub = HouseholdSubscription.objects.get(household__owner=before)

        _run()

        after = User.objects.get(email="bryson@demo.household")
        after_sub = HouseholdSubscription.objects.get(household__owner=after)
        assert after.pk == before.pk
        assert after.check_password("demoPassword123")
        assert after_sub.status == before_sub.status


class TestIdempotence:
    def test_rerun_does_not_change_credentials(self):
        """★ Same hazard seed_demo --reset was guarded against: the review notes
        carry these values, so a silent rotation breaks review."""
        first = _run()
        password, pin = _password_from(first), _pin_from(first)

        second = _run()

        user = User.objects.get(email=EMAIL)
        household = Household.objects.get(owner=user)
        assert user.check_password(password), "re-run must not rotate the password"
        assert household.check_master_pin(pin), "re-run must not rotate the PIN"
        assert "unchanged" in second

    def test_rerun_repairs_an_entitled_household(self):
        """The state that genuinely drifts — a completed review purchase or a
        reconcile pass can re-entitle it and hide the IAP again."""
        _run()
        sub = HouseholdSubscription.objects.get(household__owner__email=EMAIL)
        sub.status = HouseholdSubscription.Status.ACTIVE
        sub.apple_expires_at = timezone.now() + timedelta(days=30)
        sub.save()
        assert sub.is_entitled is True

        _run()

        sub.refresh_from_db()
        assert sub.is_entitled is False

    def test_rerun_does_not_create_a_second_household(self):
        _run()
        _run()
        assert User.objects.filter(email=EMAIL).count() == 1
        assert Household.objects.filter(owner__email=EMAIL).count() == 1

    def test_rotate_changes_credentials_deliberately(self):
        first = _run()
        old_password = _password_from(first)

        second = _run("--rotate")
        new_password, new_pin = _password_from(second), _pin_from(second)

        assert new_password != old_password
        user = User.objects.get(email=EMAIL)
        household = Household.objects.get(owner=user)
        assert user.check_password(new_password)
        assert household.check_master_pin(new_pin)
        # ★ POSITIVE CONTROL for the idempotence test above: it proves a
        # rotation IS observable, so "credentials unchanged after a re-run"
        # means the re-run left them alone rather than the check being blind.
        # Asserted on the password, not the PIN — a 4-digit PIN can collide by
        # chance and an assertion that can fail at random is worse than none.
        assert not user.check_password(old_password)
