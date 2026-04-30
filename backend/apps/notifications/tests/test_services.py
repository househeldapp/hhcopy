"""Verifies the notify() gate respects Profile.notifications_enabled."""

from __future__ import annotations

from django.test import TestCase

from apps.notifications.models import Notification
from apps.notifications.services import notify
from apps.users.models import Household, Profile, User


class NotifyGateTests(TestCase):
    def setUp(self) -> None:
        self.user = User.objects.create_user(
            email="parent@example.com",
            password="testpass123",
        )
        self.household = Household.objects.create(owner=self.user, name="Test Household")
        self.household.set_master_pin("1234")
        self.household.save()

    def _create_profile(self, *, notifications_enabled: bool) -> Profile:
        return Profile.objects.create(
            household=self.household,
            name="Jack",
            role=Profile.Role.MEMBER,
            notifications_enabled=notifications_enabled,
        )

    def test_notify_drops_when_recipient_disabled(self) -> None:
        disabled = self._create_profile(notifications_enabled=False)

        result = notify(
            disabled,
            type=Notification.Type.CHORE_APPROVED,
            title="Chore approved!",
            body="You earned 10 pts",
        )

        self.assertIsNone(result)
        self.assertEqual(Notification.objects.filter(profile=disabled).count(), 0)

    def test_notify_creates_when_recipient_enabled(self) -> None:
        enabled = self._create_profile(notifications_enabled=True)

        result = notify(
            enabled,
            type=Notification.Type.CHORE_APPROVED,
            title="Chore approved!",
            body="You earned 10 pts",
        )

        self.assertIsNotNone(result)
        self.assertEqual(Notification.objects.filter(profile=enabled).count(), 1)
