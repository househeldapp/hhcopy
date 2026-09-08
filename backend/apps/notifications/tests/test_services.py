"""notify()'s recipient gate, plus where and when the Expo push is dispatched."""

from __future__ import annotations

from unittest.mock import patch

from django.db import transaction
from django.test import TestCase

from apps.notifications.models import DeviceToken, Notification
from apps.notifications.push import PUSH_TIMEOUT, send_expo_push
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


class PushDispatchOutsideTransactionTests(TestCase):
    """The Expo send must not run inside a caller's transaction.

    11 request paths call notify() from inside @transaction.atomic, and
    approve()/bulk_approve() do it holding select_for_update locks. A blocking
    HTTP call there held Postgres rows open and pushed the request past
    Heroku's 30s router, which killed the response while the worker committed —
    a parent saw a failure for an approval that had landed.
    See docs/sweeps/PUSH_INSIDE_TRANSACTION_RECON.md.
    """

    def setUp(self) -> None:
        self.user = User.objects.create_user(email="p@example.com", password="testpass123")
        self.household = Household.objects.create(owner=self.user, name="H")
        self.household.set_master_pin("1234")
        self.household.save()
        self.profile = Profile.objects.create(
            household=self.household,
            name="Kid",
            role=Profile.Role.MEMBER,
            notifications_enabled=True,
        )

    def _notify(self) -> None:
        notify(
            self.profile,
            type=Notification.Type.CHORE_APPROVED,
            title="Chore approved!",
            body="You earned 10 pts",
        )

    def test_send_is_deferred_until_after_the_transaction_commits(self) -> None:
        with (
            patch("apps.notifications.services.send_expo_push", return_value=True) as push,
            self.captureOnCommitCallbacks(execute=True) as callbacks,
        ):
            with transaction.atomic():
                self._notify()
            # ★ The assertion that matters: still zero. Before this change the
            # send had already happened by here, inside the atomic block, with
            # any row locks the caller held still open. The atomic block above
            # is deliberately NOT merged into the `with` group — it has to
            # close before this line for the assertion to mean anything.
            self.assertEqual(push.call_count, 0)

        # Positive control — it is deferred, not dropped. Without this the test
        # above would pass just as happily if the push were removed entirely.
        self.assertEqual(len(callbacks), 1)
        self.assertEqual(push.call_count, 1)

    def test_no_push_goes_out_for_work_that_rolled_back(self) -> None:
        """A property the old ordering could not offer: a rolled-back approve
        could still have told the kid "Chore Approved" before the
        IntegrityError, because the push had already left.
        """

        class RollbackError(Exception):
            pass

        # One group is fine here (unlike the test above): nothing is asserted
        # between the inner and outer exits, and the unwind order is the same
        # either way — atomic rolls back, assertRaises swallows, then the
        # callback capture runs with nothing queued.
        with (
            patch("apps.notifications.services.send_expo_push", return_value=True) as push,
            self.captureOnCommitCallbacks(execute=True),
            self.assertRaises(RollbackError),
            transaction.atomic(),
        ):
            self._notify()
            raise RollbackError

        self.assertEqual(push.call_count, 0)
        self.assertEqual(Notification.objects.filter(profile=self.profile).count(), 0)


class PushTimeoutTests(TestCase):
    """Every Expo call must carry an explicit timeout.

    The SDK reads `timeout` from **kwargs and otherwise leaves it None, which
    reaches `requests` and blocks FOREVER. That matters most on the Scheduler
    commands, where no HTTP router bounds the call and a hung send stalls the
    whole job while the next tick piles up behind it.
    """

    def test_send_expo_push_passes_an_explicit_timeout(self) -> None:
        user = User.objects.create_user(email="t@example.com", password="testpass123")
        household = Household.objects.create(owner=user, name="H")
        household.set_master_pin("1234")
        household.save()
        profile = Profile.objects.create(household=household, name="Kid", role=Profile.Role.MEMBER)
        DeviceToken.objects.create(
            profile=profile,
            token="ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]",
            platform=DeviceToken.Platform.IOS,
            is_active=True,
        )
        notification = Notification.objects.create(
            profile=profile,
            type=Notification.Type.CHORE_APPROVED,
            title="T",
            body="B",
        )

        with patch("apps.notifications.push.PushClient") as client:
            client.is_exponent_push_token.return_value = True
            client.return_value.publish_multiple.return_value = []
            send_expo_push(notification)

        # Constructed WITH a timeout — a bare PushClient() would regress the
        # unbounded hang, and no other assertion in the suite would notice.
        self.assertEqual(client.call_args.kwargs.get("timeout"), PUSH_TIMEOUT)
        connect, read = PUSH_TIMEOUT
        self.assertGreater(connect, 0)
        self.assertGreater(read, 0)
