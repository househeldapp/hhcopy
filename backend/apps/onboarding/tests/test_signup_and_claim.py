"""Tests for the signup-and-claim endpoint.

Covers the contract between the setup-first flow and the rest of the
household model:

- Happy path creates User + Household + Profiles + Chores + Rewards +
  AllowanceConfig from session.data, marks the session claimed, and
  returns JWT tokens.
- COPPA fields are stamped (Household + each MEMBER Profile).
- onboarding_completed_at is stamped at claim time.
- No HouseholdSubscription is created (trial-pending until webhook).
- Five+ rejection paths: expired session, already-claimed, email
  taken, weak password, dual consent both required, missing required
  setup keys, no admin in members.
- Atomicity: a mid-transaction failure leaves no half-baked rows.
"""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.utils import timezone
from rest_framework.test import APIClient

from apps.allowance.models import AllowanceConfig
from apps.chores.models import Chore
from apps.onboarding.models import AnonymousSession
from apps.rewards.models import Reward
from apps.users.models import Household, Profile, User

URL = "/api/auth/signup-and-claim/"


def _valid_session_data():
    return {
        "household_name": "Smith Family",
        "master_pin": "1234",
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


def _valid_payload(session_id):
    return {
        "email": "newparent@example.com",
        "password": "Str0ngTestP@ss2026!",
        "anonymous_session_id": str(session_id),
        "coppa_consent": True,
        "parental_disclosure_consent": True,
    }


@pytest.fixture
def client() -> APIClient:
    return APIClient()


@pytest.fixture
def session(db):
    return AnonymousSession.objects.create(data=_valid_session_data())


@pytest.mark.django_db
class TestSignupAndClaimHappyPath:
    def test_creates_user_household_profiles_chores_rewards_allowance(self, client, session):
        resp = client.post(URL, _valid_payload(session.id), format="json")
        assert resp.status_code == 201, resp.data

        body = resp.json()
        assert body["user"]["email"] == "newparent@example.com"
        assert "tokens" in body
        assert body["tokens"]["access"]
        assert body["tokens"]["refresh"]

        user = User.objects.get(email="newparent@example.com")
        household = Household.objects.get(owner=user)
        assert household.name == "Smith Family"
        assert household.coppa_consent_at is not None
        assert household.coppa_consent_method == Profile.VerificationMethod.STRIPE_CHARGE
        assert household.onboarding_completed_at is not None

        profiles = Profile.objects.filter(household=household).order_by("name")
        assert profiles.count() == 3
        emma = profiles.get(name="Emma")
        assert emma.role == Profile.Role.MEMBER
        assert emma.coppa_consent_given is True
        assert emma.coppa_verification_method == Profile.VerificationMethod.STRIPE_CHARGE
        assert emma.coppa_consent_date is not None

        mom = profiles.get(name="Mom")
        assert mom.role == Profile.Role.ADMIN
        # Admins don't get COPPA verification — they're not children.
        assert mom.coppa_consent_given is False

        assert Chore.objects.filter(household=household).count() == 1
        chore = Chore.objects.get(household=household)
        assert chore.name == "Walk the dog"
        assert chore.reward_points == 10

        assert Reward.objects.filter(household=household).count() == 1
        reward = Reward.objects.get(household=household)
        assert reward.name == "Movie Night"
        assert reward.user_pricing == {"__all__": 50}

        config = AllowanceConfig.objects.get(household=household)
        assert config.period == AllowanceConfig.Period.WEEKLY
        # per_user_amounts keys are now Profile UUIDs (resolved from
        # member names at claim time).
        assert config.per_user_amounts == {
            str(emma.id): 200,
            str(profiles.get(name="Jack").id): 150,
        }
        # QA-8: a non-custom allowance carries no custom rules.
        assert config.custom_rules == []

    def test_session_is_claimed_after_signup(self, client, session):
        client.post(URL, _valid_payload(session.id), format="json")
        session.refresh_from_db()
        assert session.is_claimed is True
        assert session.claimed_by_user is not None
        assert session.claimed_by_user.email == "newparent@example.com"

    def test_returned_tokens_authenticate_against_me_endpoint(self, client, session):
        resp = client.post(URL, _valid_payload(session.id), format="json")
        access = resp.json()["tokens"]["access"]

        client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        me = client.get("/api/auth/me/")
        assert me.status_code == 200
        assert me.json()["email"] == "newparent@example.com"

    def test_no_household_subscription_is_created(self, client, session):
        """The Stripe webhook creates HouseholdSubscription, not this
        endpoint. Until the subscription lands, the household is
        trial-pending and IsHouseholdEntitled will reject admin
        mutations with 402."""
        from apps.subscriptions.models import HouseholdSubscription

        client.post(URL, _valid_payload(session.id), format="json")
        user = User.objects.get(email="newparent@example.com")
        household = Household.objects.get(owner=user)
        assert not HouseholdSubscription.objects.filter(household=household).exists()


@pytest.mark.django_db
class TestSignupAndClaimRejections:
    def test_expired_session_is_rejected(self, client, session):
        session.expires_at = timezone.now() - timedelta(seconds=1)
        session.save()
        resp = client.post(URL, _valid_payload(session.id), format="json")
        assert resp.status_code == 400
        assert "anonymous_session_id" in resp.data
        assert User.objects.filter(email="newparent@example.com").count() == 0

    def test_already_claimed_session_is_rejected(self, client, session):
        prior = User.objects.create_user(email="prior@example.com", password="pw")
        session.mark_claimed(prior)
        resp = client.post(URL, _valid_payload(session.id), format="json")
        assert resp.status_code == 400
        assert "anonymous_session_id" in resp.data

    def test_email_already_taken_is_rejected(self, client, session):
        User.objects.create_user(email="newparent@example.com", password="pw")
        resp = client.post(URL, _valid_payload(session.id), format="json")
        assert resp.status_code == 400
        assert "email" in resp.data

    def test_weak_password_rejected_by_django_validators(self, client, session):
        """8-char min passes the DRF serializer; Django's UserAttribute
        + CommonPassword validators catch the rest."""
        payload = _valid_payload(session.id)
        payload["password"] = "password"  # noqa: S105 — in common-password list, intentional test value
        resp = client.post(URL, payload, format="json")
        assert resp.status_code == 400
        assert "password" in resp.data

    def test_missing_required_setup_keys_rejected(self, client):
        bad_session = AnonymousSession.objects.create(
            data={"household_name": "X"}  # no master_pin, no members
        )
        resp = client.post(URL, _valid_payload(bad_session.id), format="json")
        assert resp.status_code == 400
        assert "anonymous_session_id" in resp.data

    def test_no_admin_in_members_is_rejected(self, client):
        bad_data = _valid_session_data()
        for m in bad_data["members"]:
            m["role"] = "member"
        bad_session = AnonymousSession.objects.create(data=bad_data)
        resp = client.post(URL, _valid_payload(bad_session.id), format="json")
        assert resp.status_code == 400
        assert "anonymous_session_id" in resp.data

    def test_coppa_consent_must_be_true(self, client, session):
        payload = _valid_payload(session.id)
        payload["coppa_consent"] = False
        resp = client.post(URL, payload, format="json")
        assert resp.status_code == 400
        assert "coppa_consent" in resp.data

    def test_parental_disclosure_consent_must_be_true(self, client, session):
        payload = _valid_payload(session.id)
        payload["parental_disclosure_consent"] = False
        resp = client.post(URL, payload, format="json")
        assert resp.status_code == 400
        assert "parental_disclosure_consent" in resp.data

    def test_atomicity_rollback_on_member_with_empty_name(self, client):
        """If any model creation step raises, the entire transaction
        rolls back — no orphan User or partial household."""
        bad_data = _valid_session_data()
        bad_data["members"].append({"name": "", "role": "member"})
        bad_session = AnonymousSession.objects.create(data=bad_data)
        resp = client.post(URL, _valid_payload(bad_session.id), format="json")
        assert resp.status_code == 400
        # No user should have been created — the inner ValidationError
        # rolled the whole txn back.
        assert User.objects.filter(email="newparent@example.com").count() == 0
        # Session stays unclaimed so the visitor can retry.
        bad_session.refresh_from_db()
        assert bad_session.is_claimed is False

    def test_malformed_date_of_birth_returns_400_not_500(self, client):
        """Phase 3 hotfix regression guard. A kid DOB sent as "20041806"
        (no dashes) used to crash profile.save() at the DB layer and
        bubble up as a 500. The view now catches the Django
        ValidationError and re-raises it as a DRF 400 with a useful
        detail keyed to the members list.
        """
        bad_data = _valid_session_data()
        # Replace Emma's DOB with the malformation Bryson typed.
        bad_data["members"][1]["date_of_birth"] = "20041806"
        bad_session = AnonymousSession.objects.create(data=bad_data)

        resp = client.post(URL, _valid_payload(bad_session.id), format="json")

        assert resp.status_code == 400, resp.data
        # Error should be keyed to "members" with a human-readable note
        # about the date format expectation.
        assert "members" in resp.data
        assert any("date" in str(m).lower() for m in resp.data["members"])
        # No partial side-effects survived the rollback.
        assert User.objects.filter(email="newparent@example.com").count() == 0
        bad_session.refresh_from_db()
        assert bad_session.is_claimed is False

    def test_malformed_dob_does_not_persist_partial_household(self, client):
        """Tighter assertion on the rollback path: even with valid Mom +
        admin members, a single kid with a bad DOB rolls back the entire
        transaction — no Household, no Profiles, no Chores, no Rewards
        survive. Ensures @transaction.atomic envelopes everything."""
        from apps.chores.models import Chore
        from apps.rewards.models import Reward
        from apps.users.models import Household, Profile

        bad_data = _valid_session_data()
        bad_data["members"][1]["date_of_birth"] = "not-a-date"
        bad_session = AnonymousSession.objects.create(data=bad_data)

        before_h = Household.objects.count()
        before_p = Profile.objects.count()
        before_c = Chore.objects.count()
        before_r = Reward.objects.count()

        resp = client.post(URL, _valid_payload(bad_session.id), format="json")
        assert resp.status_code == 400

        assert Household.objects.count() == before_h
        assert Profile.objects.count() == before_p
        assert Chore.objects.count() == before_c
        assert Reward.objects.count() == before_r


def _enriched_chore_session_data():
    """QA-7: a chore exercising full in-app parity — extended recurrence
    fields, a checklist, and name-keyed assignees."""
    data = _valid_session_data()
    data["chores"] = [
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
    return data


@pytest.mark.django_db
class TestSignupAndClaimChoreParity:
    """QA-7 — the claim migration carries the full in-app chore field set:
    extended recurrence, checklist rows, and assignees resolved from member
    NAME to Profile UUID (mirroring the allowance per_user_amounts pattern),
    then generates instances so assigned chores are live post-signup."""

    def test_chore_carries_full_recurrence_checklist_and_assignments(self, client):
        from apps.chores.models import ChoreInstance

        session = AnonymousSession.objects.create(data=_enriched_chore_session_data())
        resp = client.post(URL, _valid_payload(session.id), format="json")
        assert resp.status_code == 201, resp.data

        household = Household.objects.get(owner__email="newparent@example.com")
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

    def test_unknown_assignee_name_is_skipped_not_fatal(self, client):
        data = _enriched_chore_session_data()
        data["chores"][0]["assignments"].append({"name": "Ghost", "rotation_order": 2})
        session = AnonymousSession.objects.create(data=data)

        resp = client.post(URL, _valid_payload(session.id), format="json")
        assert resp.status_code == 201, resp.data

        household = Household.objects.get(owner__email="newparent@example.com")
        chore = Chore.objects.get(household=household, name="Make bed")
        # "Ghost" resolves to no Profile and is skipped — only the two real
        # assignees land, and the claim does not fail.
        assert chore.assignments.count() == 2

    def test_legacy_chore_without_new_keys_still_claims(self, client):
        """Backward compatibility: a session created by an older app build
        (no checklist / assignments / extended recurrence keys) still claims,
        with model defaults applied for the absent fields."""
        session = AnonymousSession.objects.create(data=_valid_session_data())

        resp = client.post(URL, _valid_payload(session.id), format="json")
        assert resp.status_code == 201, resp.data

        household = Household.objects.get(owner__email="newparent@example.com")
        chore = Chore.objects.get(household=household, name="Walk the dog")
        assert chore.checklist_items.count() == 0
        assert chore.assignments.count() == 0
        assert chore.recurrence_interval == 1
        assert chore.never_recur is False


def _per_user_reward_session_data():
    """QA-7: a reward exercising per-user pricing + limit type."""
    data = _valid_session_data()
    data["rewards"] = [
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
    return data


@pytest.mark.django_db
class TestSignupAndClaimRewardParity:
    """QA-7 — the claim migration resolves per-user reward pricing from
    member NAME to Profile UUID and carries limit_type, while All-Users
    rewards keep the __all__ pricing key (backward-compatible)."""

    def test_per_user_pricing_resolves_and_limit_type_carries(self, client):
        session = AnonymousSession.objects.create(data=_per_user_reward_session_data())
        resp = client.post(URL, _valid_payload(session.id), format="json")
        assert resp.status_code == 201, resp.data

        household = Household.objects.get(owner__email="newparent@example.com")
        reward = Reward.objects.get(household=household, name="Extra screen time")
        emma = Profile.objects.get(household=household, name="Emma")
        jack = Profile.objects.get(household=household, name="Jack")

        assert reward.limit_type == Reward.LimitType.PER_HOUSEHOLD
        assert set(reward.assigned_users) == {str(emma.id), str(jack.id)}
        assert reward.user_pricing == {str(emma.id): 30, str(jack.id): 45}

    def test_all_users_reward_still_uses_all_key(self, client):
        # The default reward has no assigned_users → stays an All-Users reward
        # priced via the __all__ key (unchanged from pre-QA-7).
        session = AnonymousSession.objects.create(data=_valid_session_data())
        resp = client.post(URL, _valid_payload(session.id), format="json")
        assert resp.status_code == 201, resp.data

        household = Household.objects.get(owner__email="newparent@example.com")
        reward = Reward.objects.get(household=household, name="Movie Night")
        assert reward.user_pricing == {"__all__": 50}
        assert reward.assigned_users == []


@pytest.mark.django_db
class TestSignupAndClaimRewardImageMigration:
    """QA-7 PR-C — a reward uploaded during setup (setup/{session}/ key) is
    migrated to a permanent rewards/{household}/ key at claim, the temp
    object is deleted, and a missing key degrades gracefully (no image, no
    failure). Uses real FileSystemStorage with explicit cleanup."""

    def test_setup_image_migrates_to_household_key(self, client):
        session = AnonymousSession.objects.create()
        data = _valid_session_data()
        setup_key = f"setup/{session.id}/test.jpg"
        data["rewards"] = [{"name": "Ice cream", "price": 30, "limit_period": "unlimited", "image_key": setup_key}]
        session.data = data
        session.save()
        default_storage.save(setup_key, ContentFile(b"img-bytes"))

        new_key = None
        try:
            resp = client.post(URL, _valid_payload(session.id), format="json")
            assert resp.status_code == 201, resp.data

            household = Household.objects.get(owner__email="newparent@example.com")
            reward = Reward.objects.get(household=household, name="Ice cream")
            new_key = reward.image_url
            assert new_key.startswith(f"rewards/{household.id}/")
            assert default_storage.exists(new_key)
            # Temp setup object cleaned up after the copy.
            assert not default_storage.exists(setup_key)
        finally:
            for k in (new_key, setup_key):
                if k and default_storage.exists(k):
                    default_storage.delete(k)

    def test_missing_setup_image_claims_without_image(self, client):
        session = AnonymousSession.objects.create()
        data = _valid_session_data()
        # image_key points at a file that was never actually uploaded.
        data["rewards"] = [{"name": "Ghost img", "price": 10, "image_key": f"setup/{session.id}/missing.jpg"}]
        session.data = data
        session.save()

        resp = client.post(URL, _valid_payload(session.id), format="json")
        assert resp.status_code == 201, resp.data

        household = Household.objects.get(owner__email="newparent@example.com")
        reward = Reward.objects.get(household=household, name="Ghost img")
        assert reward.image_url == ""  # graceful — claim succeeds imageless


@pytest.mark.django_db
class TestSignupAndClaimAllowanceCustom:
    """QA-8 — a custom-period allowance carries its ordinal×weekday rules to
    AllowanceConfig.custom_rules at claim (column exists → no migration)."""

    def test_custom_period_carries_rules(self, client):
        data = _valid_session_data()
        data["allowance"] = {
            "period": "custom",
            "auto_payout": True,
            "per_user_amounts": {"Emma": 100},
            "custom_rules": [{"ordinal": 2, "dayOfWeek": 1}],
        }
        session = AnonymousSession.objects.create(data=data)

        resp = client.post(URL, _valid_payload(session.id), format="json")
        assert resp.status_code == 201, resp.data

        household = Household.objects.get(owner__email="newparent@example.com")
        config = AllowanceConfig.objects.get(household=household)
        emma = Profile.objects.get(household=household, name="Emma")

        assert config.period == AllowanceConfig.Period.CUSTOM
        assert config.custom_rules == [{"ordinal": 2, "dayOfWeek": 1}]
        assert config.per_user_amounts == {str(emma.id): 100}
