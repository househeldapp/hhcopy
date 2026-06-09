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
