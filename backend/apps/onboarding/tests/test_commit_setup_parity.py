"""Setup-payload parity through the LIVE commit-setup endpoint.

These cases used to run through `POST /api/auth/signup-and-claim/`, removed in
R3 #2b for stamping COPPA consent before the $1 charge. The behaviour they
cover is not legacy — it lives in the shared `commit_setup` service that the
live endpoint calls — so the tests were retargeted rather than deleted:

- QA-7 chore parity: extended recurrence, checklist rows, and assignees
  resolved from member NAME to Profile UUID, plus instance generation.
- QA-7 reward parity: per-user pricing / assigned_users resolved name → UUID,
  limit_type carried, All-Users rewards keep the `__all__` pricing key.
- QA-8 allowance: per_user_amounts resolved name → UUID; custom-period rules
  carried; a non-custom period carries no rules.
- Member COPPA stamping (members yes, admins no).
- The malformed-DOB 400-not-500 regression guard.
- The removed route is really gone (404).

Consent gating, idempotency, atomic rollback and the admin-token mint are
covered in test_r1_signup_rearch.py.
"""

from __future__ import annotations

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.allowance.models import AllowanceConfig
from apps.chores.models import Chore
from apps.rewards.models import Reward
from apps.users.models import Household, Profile, User

pytestmark = pytest.mark.django_db

COMMIT_URL = "/api/onboarding/commit-setup/"
REMOVED_CLAIM_URL = "/api/auth/signup-and-claim/"


def _setup_payload():
    """The wizard payload the old signup-and-claim tests used, minus the
    account/session fields commit-setup takes from the authenticated user."""
    return {
        "members": [
            {"name": "Mom", "role": "admin", "avatar_color": "#FF6347"},
            {"name": "Emma", "role": "member", "date_of_birth": "2014-05-10"},
            {"name": "Jack", "role": "member", "date_of_birth": "2017-08-20"},
        ],
        "chores": [
            {
                "name": "Walk the dog",
                "icon": "🐕",
                "reward_points": 10,
                "effort_level": 1,
                "schedule_type": "recurring",
                "recurrence_pattern": "daily",
            },
        ],
        "rewards": [
            {
                "name": "Movie Night",
                "icon": "🎬",
                "description": "Pick the family movie.",
                "price": 50,
                "limit_period": "monthly",
                "limit_count": 4,
            },
        ],
        "allowance": {
            "period": "weekly",
            "auto_payout": False,
            "per_user_amounts": {"Emma": 200, "Jack": 150},
        },
    }


@pytest.fixture
def household(db) -> Household:
    """A household in the state commit-setup requires: owner authenticated,
    consent already verified by the $1 invoice.paid webhook."""
    user = User.objects.create_user(email="newparent@example.com", password="Str0ngTestP@ss2026!")
    hh = Household(owner=user, name="Smith Family")
    hh.set_master_pin("1234")
    hh.coppa_consent_at = timezone.now()
    hh.coppa_consent_method = Profile.VerificationMethod.STRIPE_CHARGE
    hh.coppa_verification_ref = "pi_real_charge_123"
    hh.save()
    return hh


@pytest.fixture
def client(household) -> APIClient:
    c = APIClient()
    c.force_authenticate(user=household.owner)
    return c


class TestLegacyClaimRouteRemoved:
    """R3 #2b acceptance: the pre-charge consent-stamping endpoint is gone at
    the URL level, so no client (or scanner) can reach it at all."""

    def test_signup_and_claim_route_is_404(self):
        # Unauthenticated, exactly as the legacy AllowAny endpoint was hit.
        resp = APIClient().post(REMOVED_CLAIM_URL, {}, format="json")
        assert resp.status_code == 404

    def test_signup_and_claim_route_is_404_for_every_method(self):
        anon = APIClient()
        for method in (anon.get, anon.put, anon.patch, anon.delete):
            assert method(REMOVED_CLAIM_URL).status_code == 404


class TestCommitSetupCoreParity:
    def test_creates_profiles_chores_rewards_allowance(self, client, household):
        resp = client.post(COMMIT_URL, _setup_payload(), format="json")
        assert resp.status_code == 201, resp.data

        profiles = Profile.objects.filter(household=household)
        assert profiles.count() == 3

        chore = Chore.objects.get(household=household)
        assert chore.name == "Walk the dog"
        assert chore.reward_points == 10

        reward = Reward.objects.get(household=household)
        assert reward.name == "Movie Night"
        assert reward.user_pricing == {"__all__": 50}

        emma = profiles.get(name="Emma")
        jack = profiles.get(name="Jack")
        config = AllowanceConfig.objects.get(household=household)
        assert config.period == AllowanceConfig.Period.WEEKLY
        # per_user_amounts keys are Profile UUIDs, resolved from member names.
        assert config.per_user_amounts == {str(emma.id): 200, str(jack.id): 150}
        # QA-8: a non-custom allowance carries no custom rules.
        assert config.custom_rules == []

    def test_members_are_coppa_stamped_and_admins_are_not(self, client, household):
        resp = client.post(COMMIT_URL, _setup_payload(), format="json")
        assert resp.status_code == 201, resp.data

        emma = Profile.objects.get(household=household, name="Emma")
        assert emma.role == Profile.Role.MEMBER
        assert emma.coppa_consent_given is True
        assert emma.coppa_verification_method == Profile.VerificationMethod.STRIPE_CHARGE
        assert emma.coppa_consent_date is not None

        mom = Profile.objects.get(household=household, name="Mom")
        assert mom.role == Profile.Role.ADMIN
        # Admins don't get COPPA verification — they're not children.
        assert mom.coppa_consent_given is False

    def test_no_household_subscription_is_created(self, client, household):
        """The Stripe webhook owns HouseholdSubscription, not this endpoint."""
        from apps.subscriptions.models import HouseholdSubscription

        client.post(COMMIT_URL, _setup_payload(), format="json")
        assert not HouseholdSubscription.objects.filter(household=household).exists()

    def test_no_admin_in_members_is_rejected(self, client, household):
        payload = _setup_payload()
        for m in payload["members"]:
            m["role"] = "member"
        resp = client.post(COMMIT_URL, payload, format="json")
        assert resp.status_code == 400
        assert household.profiles.count() == 0

    def test_malformed_date_of_birth_returns_400_not_500(self, client, household):
        """Phase 3 hotfix regression guard. A kid DOB sent as "20041806" (no
        dashes) used to crash profile.save() at the DB layer and bubble up as a
        500. The view catches the Django ValidationError and re-raises it as a
        DRF 400 with a detail keyed to the members list."""
        payload = _setup_payload()
        payload["members"][1]["date_of_birth"] = "20041806"

        resp = client.post(COMMIT_URL, payload, format="json")

        assert resp.status_code == 400, resp.data
        assert "members" in resp.data
        assert any("date" in str(m).lower() for m in resp.data["members"])
        # Rolled back fully — no partial household content survived.
        assert household.profiles.count() == 0
        assert Chore.objects.filter(household=household).count() == 0
        assert Reward.objects.filter(household=household).count() == 0


def _enriched_chore_payload():
    """QA-7: a chore exercising full in-app parity — extended recurrence
    fields, a checklist, and name-keyed assignees."""
    payload = _setup_payload()
    payload["chores"] = [
        {
            "name": "Make bed",
            "icon": "🛏️",
            "reward_points": 5,
            "effort_level": 2,
            "schedule_type": "recurring",
            "recurrence_pattern": "daily",
            "recurrence_interval": 2,
            "start_date": "2026-01-01",
            "never_recur": False,
            "complete_by_time": "18:00",
            "requires_photo": True,
            "checklist": [
                {"description": "Straighten sheets", "order": 0},
                {"description": "Fluff pillows", "order": 1},
            ],
            "assignments": [
                {"name": "Emma", "rotation_order": 0},
                {"name": "Jack", "rotation_order": 1},
            ],
        }
    ]
    return payload


class TestCommitSetupChoreParity:
    """QA-7 — the setup commit carries the full in-app chore field set:
    extended recurrence, checklist rows, and assignees resolved from member
    NAME to Profile UUID (mirroring the allowance per_user_amounts pattern),
    then generates instances so assigned chores are live post-signup."""

    def test_chore_carries_full_recurrence_checklist_and_assignments(self, client, household):
        from apps.chores.models import ChoreInstance

        resp = client.post(COMMIT_URL, _enriched_chore_payload(), format="json")
        assert resp.status_code == 201, resp.data

        chore = Chore.objects.get(household=household, name="Make bed")

        # Extended recurrence fields persisted (were dropped pre-QA-7).
        assert chore.recurrence_interval == 2
        assert str(chore.complete_by_time).startswith("18:00")
        assert chore.never_recur is False
        assert chore.requires_photo is True

        # Checklist steps → ChecklistItem rows, order preserved.
        items = list(chore.checklist_items.order_by("order"))
        assert [i.description for i in items] == ["Straighten sheets", "Fluff pillows"]

        # Assignees resolved name → Profile UUID, rotation order preserved.
        emma = Profile.objects.get(household=household, name="Emma")
        jack = Profile.objects.get(household=household, name="Jack")
        assignments = {a.profile_id: a.rotation_order for a in chore.assignments.all()}
        assert assignments == {emma.id: 0, jack.id: 1}

        # Instances generated for the next 14 days (daily, both assignees).
        assert ChoreInstance.objects.filter(chore=chore, assigned_to=emma).exists()
        assert ChoreInstance.objects.filter(chore=chore, assigned_to=jack).exists()

    def test_unknown_assignee_name_is_skipped_not_fatal(self, client, household):
        payload = _enriched_chore_payload()
        payload["chores"][0]["assignments"].append({"name": "Ghost", "rotation_order": 2})

        resp = client.post(COMMIT_URL, payload, format="json")
        assert resp.status_code == 201, resp.data

        chore = Chore.objects.get(household=household, name="Make bed")
        # "Ghost" resolves to no Profile and is skipped — only the two real
        # assignees land, and the commit does not fail (it runs post-payment).
        assert chore.assignments.count() == 2

    def test_chore_without_new_keys_still_commits(self, client, household):
        """Backward compatibility: a payload with no checklist / assignments /
        extended recurrence keys still commits, with model defaults applied for
        the absent fields."""
        resp = client.post(COMMIT_URL, _setup_payload(), format="json")
        assert resp.status_code == 201, resp.data

        chore = Chore.objects.get(household=household, name="Walk the dog")
        assert chore.checklist_items.count() == 0
        assert chore.assignments.count() == 0
        assert chore.recurrence_interval == 1
        assert chore.never_recur is False
        # Repair guard: a recurring chore with no assignees can never generate
        # an instance, so it commits paused rather than stranded-but-active.
        assert chore.is_active is False


class TestCommitSetupRewardParity:
    """QA-7 — per-user reward pricing resolves from member NAME to Profile
    UUID and limit_type carries, while All-Users rewards keep the __all__
    pricing key (backward-compatible)."""

    def test_per_user_pricing_resolves_and_limit_type_carries(self, client, household):
        payload = _setup_payload()
        payload["rewards"] = [
            {
                "name": "Extra screen time",
                "price": 40,
                "limit_type": "per_household",
                "limit_period": "weekly",
                "limit_count": 2,
                "requires_scheduling": False,
                "requires_approval": True,
                "assigned_users": ["Emma", "Jack"],
                "user_pricing": {"Emma": 30, "Jack": 45},
            }
        ]

        resp = client.post(COMMIT_URL, payload, format="json")
        assert resp.status_code == 201, resp.data

        reward = Reward.objects.get(household=household, name="Extra screen time")
        emma = Profile.objects.get(household=household, name="Emma")
        jack = Profile.objects.get(household=household, name="Jack")

        assert reward.limit_type == Reward.LimitType.PER_HOUSEHOLD
        assert set(reward.assigned_users) == {str(emma.id), str(jack.id)}
        assert reward.user_pricing == {str(emma.id): 30, str(jack.id): 45}

    def test_all_users_reward_still_uses_all_key(self, client, household):
        # The default reward has no assigned_users → stays an All-Users reward
        # priced via the __all__ key (unchanged from pre-QA-7).
        resp = client.post(COMMIT_URL, _setup_payload(), format="json")
        assert resp.status_code == 201, resp.data

        reward = Reward.objects.get(household=household, name="Movie Night")
        assert reward.user_pricing == {"__all__": 50}
        assert reward.assigned_users == []


class TestCommitSetupAllowanceCustom:
    """QA-8 — a custom-period allowance carries its ordinal×weekday rules to
    AllowanceConfig.custom_rules (column exists → no migration)."""

    def test_custom_period_carries_rules(self, client, household):
        payload = _setup_payload()
        payload["allowance"] = {
            "period": "custom",
            "auto_payout": True,
            "per_user_amounts": {"Emma": 100},
            "custom_rules": [{"ordinal": 2, "dayOfWeek": 1}],
        }

        resp = client.post(COMMIT_URL, payload, format="json")
        assert resp.status_code == 201, resp.data

        config = AllowanceConfig.objects.get(household=household)
        emma = Profile.objects.get(household=household, name="Emma")

        assert config.period == AllowanceConfig.Period.CUSTOM
        assert config.custom_rules == [{"ordinal": 2, "dayOfWeek": 1}]
        assert config.per_user_amounts == {str(emma.id): 100}
