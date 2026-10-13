"""Security hotfix — a kid's session must not be able to act as a parent.

The real condition, which every test here constructs:

* Every profile on a device shares ONE login — the household owner's JWT.
  The server cannot tell which profile is tapping the screen from the JWT.
* The only parent proof is the ``X-Admin-Token``, minted when a parent enters
  a PIN. It is household-wide, lives 24 h, and the installed app attaches it
  to EVERY request while it is cached — including after a kid's profile is
  entered (sweep S-06: Mia promoted herself with the cached token of a parent
  who had entered a PIN earlier).

So "a member attempting X" is one of:

* ``kid_session``  — owner JWT, NO admin token (a kid on a device where no
  parent has entered a PIN, or the token expired);
* ``stale_session`` — owner JWT + an admin token issued 10 minutes ago (the
  cached-parent-token case — what the installed app actually sends);
* ``acting_member`` — owner JWT + a FRESH admin token + ``X-Acting-Profile``
  naming a member (what the updated client sends while a kid is active).

Each guard below fails on the pre-hotfix code (asserted 403 where it returned
2xx) and has a parent positive control (fresh token) where one applies.
"""

from __future__ import annotations

from datetime import timedelta
from unittest import mock

import pytest
from django.utils import timezone

from apps.chores.models import ChoreInstance
from apps.users.admin_token import issue_admin_token
from apps.users.models import Household, Profile
from factories import ChoreFactory, ChoreInstanceFactory, ProfileFactory

pytestmark = pytest.mark.django_db


# ---------------------------------------------------------------------------
# session builders
# ---------------------------------------------------------------------------


def _stale_token(household, minutes: int = 10) -> str:
    """An admin token issued ``minutes`` ago — valid (24 h TTL), not fresh."""
    past = timezone.now() - timedelta(minutes=minutes)
    with mock.patch("apps.users.admin_token.timezone.now", return_value=past):
        token, _ = issue_admin_token(household)
    return token


def _kid_session(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _stale_session(api_client, household):
    api_client.force_authenticate(user=household.owner)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=_stale_token(household))
    return api_client


def _fresh_parent(api_client, household):
    api_client.force_authenticate(user=household.owner)
    token, _ = issue_admin_token(household)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return api_client


def _acting(api_client, household, profile, *, fresh_token: bool = True):
    api_client.force_authenticate(user=household.owner)
    creds = {"HTTP_X_ACTING_PROFILE": str(profile.id)}
    if fresh_token:
        creds["HTTP_X_ADMIN_TOKEN"] = issue_admin_token(household)[0]
    api_client.credentials(**creds)
    return api_client


def _is_pin_reprompt(resp) -> bool:
    """403 with the code the installed client turns into the master-PIN prompt."""
    return bool(resp.status_code == 403 and resp.json().get("code") == "admin_token_required")


# ---------------------------------------------------------------------------
# S-06 — role changes
# ---------------------------------------------------------------------------


class TestRoleChangeNeedsFreshParent:
    def test_kid_with_cached_parent_token_cannot_promote_itself(self, api_client, household, member_profile):
        resp = _stale_session(api_client, household).patch(
            f"/api/profiles/{member_profile.id}/", {"role": "admin"}, format="json"
        )
        assert _is_pin_reprompt(resp), resp.content
        member_profile.refresh_from_db()
        assert member_profile.role == Profile.Role.MEMBER

    def test_acting_member_cannot_change_any_role_even_with_fresh_token(
        self, api_client, household, member_profile, admin_profile
    ):
        sibling = ProfileFactory(household=household)
        for target, new_role in ((member_profile, "admin"), (sibling, "admin"), (admin_profile, "member")):
            resp = _acting(api_client, household, member_profile).patch(
                f"/api/profiles/{target.id}/", {"role": new_role}, format="json"
            )
            assert resp.status_code == 403, (target.name, resp.content)
            target.refresh_from_db()
            assert target.role != new_role

    def test_kid_with_cached_token_cannot_create_a_parent_profile(self, api_client, household):
        resp = _stale_session(api_client, household).post(
            "/api/profiles/", {"name": "Sneaky", "role": "admin", "pin": "4321"}, format="json"
        )
        assert _is_pin_reprompt(resp), resp.content
        assert not Profile.objects.filter(household=household, name="Sneaky").exists()

    def test_parent_with_fresh_proof_can_change_role(self, api_client, household, member_profile, admin_profile):
        resp = _fresh_parent(api_client, household).patch(
            f"/api/profiles/{member_profile.id}/", {"role": "admin"}, format="json"
        )
        assert resp.status_code == 200, resp.content
        member_profile.refresh_from_db()
        assert member_profile.role == Profile.Role.ADMIN

    def test_non_role_edit_with_cached_token_unchanged(self, api_client, household, member_profile):
        # Control: the step-up applies to role changes only — renaming with a
        # cached token behaves exactly as before the hotfix.
        resp = _stale_session(api_client, household).patch(
            f"/api/profiles/{member_profile.id}/", {"name": "Renamed"}, format="json"
        )
        assert resp.status_code == 200, resp.content

    def test_same_role_in_payload_is_not_a_role_change(self, api_client, household, member_profile):
        # The edit screen re-sends the current role on every save.
        resp = _stale_session(api_client, household).patch(
            f"/api/profiles/{member_profile.id}/", {"name": "Same", "role": "member"}, format="json"
        )
        assert resp.status_code == 200, resp.content


# ---------------------------------------------------------------------------
# S-10 — deleting profiles (every path that deletes one)
# ---------------------------------------------------------------------------


class TestProfileDeletionNeedsFreshParent:
    def test_rest_delete_with_cached_token_reprompts(self, api_client, household, member_profile, admin_profile):
        resp = _stale_session(api_client, household).delete(f"/api/profiles/{member_profile.id}/")
        assert _is_pin_reprompt(resp), resp.content
        assert Profile.objects.filter(pk=member_profile.pk).exists()

    def test_compliance_delete_without_any_token_forbidden(self, api_client, household, member_profile, admin_profile):
        resp = _kid_session(api_client, household).post(f"/api/compliance/profiles/{member_profile.id}/delete/")
        assert resp.status_code == 403, resp.content
        assert Profile.objects.filter(pk=member_profile.pk).exists()

    def test_compliance_delete_with_cached_token_reprompts(self, api_client, household, member_profile, admin_profile):
        resp = _stale_session(api_client, household).post(f"/api/compliance/profiles/{member_profile.id}/delete/")
        assert _is_pin_reprompt(resp), resp.content
        assert Profile.objects.filter(pk=member_profile.pk).exists()

    def test_withdraw_consent_without_any_token_forbidden(self, api_client, household, member_profile, admin_profile):
        resp = _kid_session(api_client, household).post(
            f"/api/compliance/profiles/{member_profile.id}/withdraw-consent/"
        )
        assert resp.status_code == 403, resp.content
        assert Profile.objects.filter(pk=member_profile.pk).exists()

    def test_acting_member_cannot_delete_itself(self, api_client, household, member_profile, admin_profile):
        resp = _acting(api_client, household, member_profile).delete(f"/api/profiles/{member_profile.id}/")
        assert resp.status_code == 403, resp.content
        assert Profile.objects.filter(pk=member_profile.pk).exists()

    def test_account_deletion_with_cached_token_reprompts(self, api_client, household, admin_profile):
        resp = _stale_session(api_client, household).post("/api/compliance/account/delete/")
        assert _is_pin_reprompt(resp), resp.content
        assert Household.objects.filter(pk=household.pk).exists()

    def test_parent_with_fresh_proof_can_delete_child(self, api_client, household, member_profile, admin_profile):
        resp = _fresh_parent(api_client, household).delete(f"/api/profiles/{member_profile.id}/")
        assert resp.status_code in (200, 204), resp.content
        assert not Profile.objects.filter(pk=member_profile.pk).exists()


# ---------------------------------------------------------------------------
# Found by the audit — master PIN takeover via household PATCH
# ---------------------------------------------------------------------------


class TestHouseholdPatchNeedsParent:
    def test_setting_master_pin_without_any_token_forbidden(self, api_client, household):
        resp = _kid_session(api_client, household).patch("/api/household/", {"master_pin": "0000"}, format="json")
        assert resp.status_code == 403, resp.content
        assert "admin_token" not in resp.json()
        household.refresh_from_db()
        assert household.check_master_pin("1234")  # unchanged

    def test_setting_master_pin_with_cached_token_reprompts(self, api_client, household):
        resp = _stale_session(api_client, household).patch("/api/household/", {"master_pin": "0000"}, format="json")
        assert _is_pin_reprompt(resp), resp.content
        household.refresh_from_db()
        assert household.check_master_pin("1234")

    def test_parent_with_fresh_proof_can_set_master_pin(self, api_client, household):
        resp = _fresh_parent(api_client, household).patch("/api/household/", {"master_pin": "5555"}, format="json")
        assert resp.status_code == 200, resp.content
        household.refresh_from_db()
        assert household.check_master_pin("5555")

    def test_rename_without_any_token_forbidden(self, api_client, household):
        resp = _kid_session(api_client, household).patch("/api/household/", {"name": "Hacked"}, format="json")
        assert resp.status_code == 403, resp.content
        household.refresh_from_db()
        assert household.name != "Hacked"

    def test_rename_with_cached_token_still_works(self, api_client, household):
        # Control: rename/timezone/check-in need a parent token, not a FRESH one.
        resp = _stale_session(api_client, household).patch("/api/household/", {"name": "Renamed"}, format="json")
        assert resp.status_code == 200, resp.content


# ---------------------------------------------------------------------------
# Found by the audit — parent-only mutations with no admin gate
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("method", "path_fmt", "payload"),
    [
        ("post", "/api/notifications/send/", {"title": "Hi"}),
        ("post", "/api/subscriptions/cancel/", {}),
        ("post", "/api/subscriptions/resume/", {}),
        ("post", "/api/subscriptions/switch-plan/", {"plan_id": "x"}),
        ("post", "/api/subscriptions/cancel-plan-change/", {}),
        ("post", "/api/compliance/profiles/{member}/third-party-disclosure/", {"consent": False}),
        ("post", "/api/compliance/profiles/{member}/data-export/", {}),
        ("post", "/api/chores/instances/", {}),
    ],
)
def test_parent_only_mutations_refuse_a_kid_session(api_client, household, member_profile, method, path_fmt, payload):
    path = path_fmt.format(member=member_profile.id)
    resp = getattr(_kid_session(api_client, household), method)(path, payload, format="json")
    assert resp.status_code == 403, (path, resp.status_code, resp.content)


def test_allowance_payment_edit_refuses_a_kid_session(api_client, household, member_profile):
    from apps.allowance.models import AllowancePayment

    payment = AllowancePayment.objects.create(profile=member_profile, amount=50)
    client = _kid_session(api_client, household)
    assert client.patch(f"/api/allowance/payments/{payment.id}/", {"amount": 5000}, format="json").status_code == 403
    assert client.delete(f"/api/allowance/payments/{payment.id}/").status_code == 403
    payment.refresh_from_db()
    assert payment.amount == 50


def test_point_adjustment_edit_refuses_a_kid_session(api_client, household, member_profile):
    from apps.allowance.models import PointAdjustment

    adj = PointAdjustment.objects.create(profile=member_profile, amount=-30, reason="penalty")
    client = _kid_session(api_client, household)
    assert client.patch(f"/api/allowance/adjustments/{adj.id}/", {"amount": 300}, format="json").status_code == 403
    assert client.delete(f"/api/allowance/adjustments/{adj.id}/").status_code == 403
    assert PointAdjustment.objects.filter(pk=adj.pk, amount=-30).exists()


def test_redemption_edit_refuses_a_kid_session(api_client, household, member_profile):
    from factories import RedemptionFactory, RewardFactory

    redemption = RedemptionFactory(reward=RewardFactory(household=household), profile=member_profile)
    resp = _kid_session(api_client, household).patch(
        f"/api/rewards/redemptions/{redemption.id}/", {"status": "fulfilled"}, format="json"
    )
    assert resp.status_code == 403, resp.content


# ---------------------------------------------------------------------------
# S-21 — a member completes only its own chores
# ---------------------------------------------------------------------------


class TestActingMemberOwnInstancesOnly:
    @pytest.fixture()
    def siblings(self, household):
        mia = ProfileFactory(household=household, name="Mia")
        leo = ProfileFactory(household=household, name="Leo")
        chore = ChoreFactory(household=household, reward_points=0, requires_approval=False)
        leos = ChoreInstanceFactory(chore=chore, assigned_to=leo, status=ChoreInstance.Status.INCOMPLETE)
        mias = ChoreInstanceFactory(chore=chore, assigned_to=mia, status=ChoreInstance.Status.INCOMPLETE)
        return mia, leo, leos, mias

    def test_member_cannot_complete_a_siblings_chore(self, api_client, household, siblings):
        mia, _leo, leos, _mias = siblings
        resp = _acting(api_client, household, mia, fresh_token=False).post(
            f"/api/chores/instances/{leos.id}/complete/", {}, format="json"
        )
        assert resp.status_code == 403, resp.content
        leos.refresh_from_db()
        assert leos.status == ChoreInstance.Status.INCOMPLETE

    def test_member_cannot_complete_a_siblings_chore_even_with_cached_token(self, api_client, household, siblings):
        mia, _leo, leos, _mias = siblings
        resp = _acting(api_client, household, mia, fresh_token=True).post(
            f"/api/chores/instances/{leos.id}/complete/", {}, format="json"
        )
        assert resp.status_code == 403, resp.content

    def test_member_completes_its_own_chore(self, api_client, household, siblings):
        mia, _leo, _leos, mias = siblings
        resp = _acting(api_client, household, mia, fresh_token=False).post(
            f"/api/chores/instances/{mias.id}/complete/", {}, format="json"
        )
        assert resp.status_code == 200, resp.content

    def test_member_cannot_bulk_submit_a_siblings_chores(self, api_client, household, siblings):
        mia, _leo, leos, _mias = siblings
        resp = _acting(api_client, household, mia, fresh_token=False).post(
            "/api/chores/instances/bulk-submit/", {"instance_ids": [str(leos.id)]}, format="json"
        )
        assert resp.status_code == 403, resp.content

    def test_parent_acting_profile_completes_anyones_chore(self, api_client, household, siblings, admin_profile):
        _mia, _leo, leos, _mias = siblings
        resp = _acting(api_client, household, admin_profile, fresh_token=True).post(
            f"/api/chores/instances/{leos.id}/complete/", {}, format="json"
        )
        assert resp.status_code == 200, resp.content

    def test_acting_header_for_another_household_is_rejected(self, api_client, household, siblings):
        _mia, _leo, leos, _mias = siblings
        stranger = ProfileFactory()  # different household
        resp = _acting(api_client, household, stranger, fresh_token=False).post(
            f"/api/chores/instances/{leos.id}/complete/", {}, format="json"
        )
        assert resp.status_code == 403, resp.content

    def test_no_acting_header_is_the_installed_client_and_is_unchanged(self, api_client, household, siblings):
        # Documented limitation, asserted so it can't silently change: the
        # installed app sends no acting profile, and the server cannot tell
        # which kid is tapping. Enforcement applies once the client sends
        # X-Acting-Profile (batch OTA).
        _mia, _leo, leos, _mias = siblings
        resp = _kid_session(api_client, household).post(f"/api/chores/instances/{leos.id}/complete/", {}, format="json")
        assert resp.status_code == 200, resp.content
