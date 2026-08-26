"""First-set PIN exemption — forced-PIN admin-token gap (FORCED_PIN_TOKEN_GAP_RECON).

The owner's JWT alone may set a PIN on a pinless ADMIN profile in their own
household (empty→set only, `pin` field only). Overwriting an existing PIN
stays admin-token-gated via PATCH — unchanged. These tests are the named
acceptance criteria for the fix; criterion numbers reference the execution
doc.
"""

from __future__ import annotations

from datetime import timedelta

import jwt
import pytest
from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.utils import timezone

from apps.users.admin_token import issue_admin_token
from apps.users.models import Profile
from factories import ProfileFactory, UserFactory

pytestmark = pytest.mark.django_db


def _first_set_url(profile) -> str:
    return f"/api/profiles/{profile.id}/set-initial-pin/"


def _expired_admin_token(household) -> str:
    """A structurally valid admin token whose exp is in the past — the
    24h-expiry trap variant."""
    now = timezone.now() - timedelta(hours=25)
    payload = {
        "user_id": str(household.owner_id),
        "household_id": str(household.id),
        "scope": "admin",
        "atv": household.admin_token_version,
        "exp": int((now + timedelta(hours=24)).timestamp()),
        "iat": int(now.timestamp()),
    }
    return jwt.encode(payload, settings.SIMPLE_JWT["SIGNING_KEY"], algorithm="HS256")


class TestFirstSetSucceedsWithoutAdminToken:
    """Criterion 1 — owner JWT first-sets a PIN on a pinless admin profile
    with NO admin token; the save succeeds (was 403)."""

    def test_owner_jwt_first_sets_pin_on_pinless_admin_without_admin_token(self, auth_client, household):
        admin = ProfileFactory(household=household, admin=True, pin="")
        resp = auth_client.post(_first_set_url(admin), {"pin": "4321"}, format="json")
        assert resp.status_code == 200
        admin.refresh_from_db()
        assert admin.has_pin_set is True
        assert admin.check_pin("4321") is True
        assert resp.json()["has_pin_set"] is True

    def test_first_set_response_never_contains_an_admin_token(self, auth_client, household):
        """Setting a PIN is not proving one — no mint here (#490 discipline)."""
        admin = ProfileFactory(household=household, admin=True, pin="")
        resp = auth_client.post(_first_set_url(admin), {"pin": "4321"}, format="json")
        assert resp.status_code == 200
        assert "admin_token" not in resp.json()


class TestOverwriteStaysAdminGated:
    """Criterion 2 — the exemption is first-set ONLY. Overwriting an
    existing PIN still requires an admin token; there is no general bypass."""

    def test_patch_pin_overwrite_without_admin_token_still_403s(self, auth_client, household):
        admin = ProfileFactory(household=household, admin=True, pin=make_password("1111"))
        resp = auth_client.patch(f"/api/profiles/{admin.id}/", {"pin": "9999"}, format="json")
        assert resp.status_code == 403
        assert resp.json().get("code") == "admin_token_required"
        admin.refresh_from_db()
        assert admin.check_pin("1111") is True  # old PIN untouched

    def test_first_set_endpoint_refuses_when_pin_already_set(self, auth_client, household):
        admin = ProfileFactory(household=household, admin=True, pin=make_password("1111"))
        resp = auth_client.post(_first_set_url(admin), {"pin": "9999"}, format="json")
        assert resp.status_code == 403
        admin.refresh_from_db()
        assert admin.check_pin("1111") is True
        assert admin.check_pin("9999") is False

    def test_patch_pin_overwrite_with_valid_admin_token_still_works(self, api_client, household):
        """The gated overwrite path itself is unchanged by the exemption."""
        api_client.force_authenticate(user=household.owner)
        token, _ = issue_admin_token(household)
        api_client.credentials(HTTP_X_ADMIN_TOKEN=token)
        admin = ProfileFactory(household=household, admin=True, pin=make_password("1111"))
        resp = api_client.patch(f"/api/profiles/{admin.id}/", {"pin": "9999"}, format="json")
        assert resp.status_code == 200
        admin.refresh_from_db()
        assert admin.check_pin("9999") is True

    def test_second_first_set_call_is_refused(self, auth_client, household):
        """empty→set is one-shot: once set, the same endpoint refuses (atomic
        conditional write — also the race guard)."""
        admin = ProfileFactory(household=household, admin=True, pin="")
        first = auth_client.post(_first_set_url(admin), {"pin": "4321"}, format="json")
        assert first.status_code == 200
        second = auth_client.post(_first_set_url(admin), {"pin": "5678"}, format="json")
        assert second.status_code == 403
        admin.refresh_from_db()
        assert admin.check_pin("4321") is True
        assert admin.check_pin("5678") is False


class TestAuthzScope:
    """Criterion 3 — owner-scoped, own-household, admin-profile,
    pin-field-only."""

    def test_cannot_first_set_on_profile_in_another_household(self, auth_client, household):
        other_admin = ProfileFactory(admin=True, pin="")  # different household
        resp = auth_client.post(_first_set_url(other_admin), {"pin": "4321"}, format="json")
        assert resp.status_code == 404  # queryset scoping: not visible at all
        other_admin.refresh_from_db()
        assert other_admin.has_pin_set is False

    def test_non_owner_cannot_use_the_exemption(self, api_client, household):
        admin = ProfileFactory(household=household, admin=True, pin="")
        stranger = UserFactory()  # authenticated, but owns no household with this profile
        api_client.force_authenticate(user=stranger)
        resp = api_client.post(_first_set_url(admin), {"pin": "4321"}, format="json")
        assert resp.status_code == 404
        admin.refresh_from_db()
        assert admin.has_pin_set is False

    def test_member_profile_is_not_eligible(self, auth_client, household):
        kid = ProfileFactory(household=household, pin="")  # role=member
        resp = auth_client.post(_first_set_url(kid), {"pin": "4321"}, format="json")
        assert resp.status_code == 403
        kid.refresh_from_db()
        assert kid.has_pin_set is False

    def test_only_the_pin_field_is_writable(self, auth_client, household):
        """Extra fields in the payload are ignored — no role/name elevation
        through the exemption."""
        admin = ProfileFactory(household=household, admin=True, pin="", name="Sarah")
        resp = auth_client.post(
            _first_set_url(admin),
            {"pin": "4321", "role": "member", "name": "Hacked", "notifications_enabled": False},
            format="json",
        )
        assert resp.status_code == 200
        admin.refresh_from_db()
        assert admin.name == "Sarah"
        assert admin.role == Profile.Role.ADMIN
        assert admin.check_pin("4321") is True

    def test_unauthenticated_is_rejected(self, api_client, household):
        admin = ProfileFactory(household=household, admin=True, pin="")
        resp = api_client.post(_first_set_url(admin), {"pin": "4321"}, format="json")
        assert resp.status_code == 401

    @pytest.mark.parametrize("bad_pin", ["12", "12345", "abcd", "12a4", ""])
    def test_invalid_pin_format_is_a_400(self, auth_client, household, bad_pin):
        admin = ProfileFactory(household=household, admin=True, pin="")
        resp = auth_client.post(_first_set_url(admin), {"pin": bad_pin}, format="json")
        assert resp.status_code == 400
        admin.refresh_from_db()
        assert admin.has_pin_set is False


class TestTrapVariantsResolve:
    """Criterion 4 — all four trap variants complete first-set. Server-side
    the variants collapse to 'no valid admin token is presented': pre-#500 /
    logged-out / new-device send NO header; the 24h-expiry variant sends an
    EXPIRED one. Neither blocks the exemption."""

    def test_no_admin_token_header_succeeds(self, auth_client, household):
        # pre-#500 account, post-logout wipe, and new-device/reinstall all
        # arrive with no X-Admin-Token at all.
        admin = ProfileFactory(household=household, admin=True, pin="")
        resp = auth_client.post(_first_set_url(admin), {"pin": "4321"}, format="json")
        assert resp.status_code == 200

    def test_expired_admin_token_header_succeeds(self, api_client, household):
        # 24h-expiry variant: a stale header may still be attached by the
        # client; the exemption must not choke on it.
        api_client.force_authenticate(user=household.owner)
        api_client.credentials(HTTP_X_ADMIN_TOKEN=_expired_admin_token(household))
        admin = ProfileFactory(household=household, admin=True, pin="")
        resp = api_client.post(_first_set_url(admin), {"pin": "4321"}, format="json")
        assert resp.status_code == 200
        admin.refresh_from_db()
        assert admin.check_pin("4321") is True

    def test_garbage_admin_token_header_succeeds(self, api_client, household):
        api_client.force_authenticate(user=household.owner)
        api_client.credentials(HTTP_X_ADMIN_TOKEN="not-a-jwt")
        admin = ProfileFactory(household=household, admin=True, pin="")
        resp = api_client.post(_first_set_url(admin), {"pin": "4321"}, format="json")
        assert resp.status_code == 200


class TestExistingInvariantsIntact:
    """Criterion 5 — #7/#490 model untouched: the pinless pass-through on
    verify_pin still never mints, and a member PIN never mints. (The core
    files are additionally verified unchanged by md5 in the PR.)"""

    def test_pinless_passthrough_still_never_mints(self, auth_client, household):
        admin = ProfileFactory(household=household, admin=True, pin="")
        resp = auth_client.post(f"/api/profiles/{admin.id}/verify_pin/", {"pin": "0000"}, format="json")
        assert resp.status_code == 200
        body = resp.json()
        assert body["valid"] is True  # pinless pass-through
        assert "admin_token" not in body  # nothing proven → no mint

    def test_verify_pin_with_just_first_set_pin_mints(self, auth_client, household):
        """The legitimate post-first-set mint path: prove the new PIN via
        verify_pin → admin token. This is the follow-up mint discipline the
        exemption relies on instead of minting itself."""
        admin = ProfileFactory(household=household, admin=True, pin="")
        set_resp = auth_client.post(_first_set_url(admin), {"pin": "4321"}, format="json")
        assert set_resp.status_code == 200
        verify = auth_client.post(f"/api/profiles/{admin.id}/verify_pin/", {"pin": "4321"}, format="json")
        assert verify.status_code == 200
        body = verify.json()
        assert body["valid"] is True
        assert "admin_token" in body  # proven admin credential → mint (#490)

    def test_member_pin_still_never_mints(self, auth_client, household):
        kid = ProfileFactory(household=household, pin=make_password("2222"))
        resp = auth_client.post(f"/api/profiles/{kid.id}/verify_pin/", {"pin": "2222"}, format="json")
        assert resp.status_code == 200
        body = resp.json()
        assert body["valid"] is True
        assert "admin_token" not in body


class TestAdminTokenDetailIsNotInternal:
    """ERROR_MESSAGE_SWEEP #1 — the 403 body must not leak the internal
    admin-token diagnostics.

    The mobile client surfaces DRF's `detail` verbatim through apiErrorAlert,
    so forwarding AdminTokenInvalidError's message showed a parent the phrase
    "Admin token required." on a routine PIN-prompt CANCEL. The seven variants
    ("expired", "revoked", "scope mismatch", …) still go to the log and a
    Sentry breadcrumb; only the response body is generic.

    Lives here because this module already owns the admin-token trap
    fixtures (`_expired_admin_token`) and the PATCH-stays-gated invariant
    these assertions ride on.
    """

    def _patch_url(self, profile) -> str:
        return f"/api/profiles/{profile.id}/"

    def test_missing_token_returns_generic_detail_and_the_structured_code(self, auth_client, household):
        admin = ProfileFactory(household=household, admin=True, pin=make_password("1234"))

        resp = auth_client.patch(self._patch_url(admin), {"name": "Nope"}, format="json")

        assert resp.status_code == 403
        assert resp.data["detail"] == "Admin verification required."
        # ★ The interceptor keys on `code`, never on the free-text detail —
        # changing the detail must not disturb the PIN re-prompt contract.
        assert resp.data["code"] == "admin_token_required"

    def test_no_variant_of_the_internal_phrase_reaches_the_body(self, api_client, household):
        """Guard the class, not just one variant: no 403 from this gate may
        contain the words the sweep flagged, whichever way the token fails."""
        api_client.force_authenticate(user=household.owner)
        admin = ProfileFactory(household=household, admin=True, pin=make_password("1234"))

        for label, header in (
            ("missing", None),
            ("garbage", "not-a-jwt"),
            ("expired", _expired_admin_token(household)),
        ):
            if header is None:
                api_client.credentials()
            else:
                api_client.credentials(HTTP_X_ADMIN_TOKEN=header)

            resp = api_client.patch(self._patch_url(admin), {"name": "Nope"}, format="json")

            assert resp.status_code == 403, label
            assert resp.data["code"] == "admin_token_required", label
            body = str(resp.data["detail"]).lower()
            assert "admin token" not in body, f"internal phrase leaked on the {label} variant"
