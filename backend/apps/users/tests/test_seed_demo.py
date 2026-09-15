import pytest
from django.core.management import call_command
from django.utils import timezone

from apps.chores.models import ChoreInstance


@pytest.mark.django_db
def test_seed_stages_overdue_walk_the_dog_for_emma():
    call_command("seed_demo", "--reset")
    today = timezone.now().date()
    overdue = ChoreInstance.objects.filter(
        chore__name="Walk the Dog",
        assigned_to__name="Emma",
        status=ChoreInstance.Status.INCOMPLETE,
        due_date__lt=today,
    )
    assert overdue.count() >= 3


@pytest.mark.django_db
def test_reset_is_refused_when_demo_credentials_were_rotated():
    """★ The guard that stops a --reset silently invalidating the App Store review notes.

    Production's demo account has BOTH its password and its master PIN rotated
    away from this file's defaults, and the review notes carry the rotated
    values. A --reset would restore the seed defaults and a reviewer following
    the notes could no longer sign in or pass the master-PIN gate.
    """
    from django.core.management.base import CommandError

    from apps.users.models import Household, User

    call_command("seed_demo", "--reset")

    # Rotate exactly what production rotated.
    user = User.objects.get(email="bryson@demo.household")
    user.set_password("a-rotated-production-password")
    user.save(update_fields=["password"])
    household = Household.objects.get(owner=user)
    household.set_master_pin("1233")
    household.save(update_fields=["master_pin"])

    with pytest.raises(CommandError) as exc:
        call_command("seed_demo", "--reset")

    message = str(exc.value)
    assert "Refusing to reset" in message
    assert "password differs" in message
    assert "master PIN differs" in message
    # The account must still be intact — a refusal that deleted first is no refusal.
    assert User.objects.filter(email="bryson@demo.household").exists()
    assert Household.objects.get(owner=User.objects.get(email="bryson@demo.household")).check_master_pin("1233")


@pytest.mark.django_db
def test_reset_is_allowed_when_credentials_still_match_the_seed_defaults():
    """★ POSITIVE CONTROL — the guard must NOT fire on a normal dev/staging reseed.

    Without this, a guard that refused unconditionally would look identical to
    a working one in the test above.
    """
    from apps.users.models import User

    call_command("seed_demo", "--reset")
    first_id = User.objects.get(email="bryson@demo.household").pk

    call_command("seed_demo", "--reset")  # must not raise
    assert User.objects.get(email="bryson@demo.household").pk != first_id


@pytest.mark.django_db
def test_force_reset_overrides_the_rotation_guard():
    from apps.users.models import Household, User

    call_command("seed_demo", "--reset")
    user = User.objects.get(email="bryson@demo.household")
    user.set_password("a-rotated-production-password")
    user.save(update_fields=["password"])
    Household.objects.get(owner=user).set_master_pin("1233")

    call_command("seed_demo", "--force-reset")  # must not raise

    restored = User.objects.get(email="bryson@demo.household")
    assert restored.check_password("demoPassword123")
    assert Household.objects.get(owner=restored).check_master_pin("1234")
