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
