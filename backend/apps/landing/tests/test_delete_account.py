"""/delete-account/ — the Delete account URL for Google Play's Data safety form.

Play displays this page permanently on the store listing and requires it to
name the app or developer, prominently feature the deletion steps, and state
what is deleted, what is retained, and any additional retention period. These
tests pin each of those requirements, because a silent regression here is a
store-listing compliance failure rather than a broken page.

They also pin the facts against the code they describe: the retention windows
come from ``purge_old_data``, so if that command's constants change and this
page does not, the mismatch fails here rather than on the listing.
"""

from __future__ import annotations

import pytest
from django.test import Client
from django.urls import reverse

from apps.compliance.management.commands.purge_old_data import (
    CHORE_INSTANCE_RETENTION_DAYS,
    NOTIFICATION_RETENTION_DAYS,
    TRANSACTION_RETENTION_DAYS,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def body() -> str:
    resp = Client().get(reverse("landing:delete-account"))
    assert resp.status_code == 200
    return resp.content.decode()


class TestPlayRequirements:
    def test_route_resolves_at_the_published_path(self) -> None:
        # Play stores this exact URL on the listing — renaming it breaks the
        # declaration, so the path is pinned, not just the view name.
        assert reverse("landing:delete-account") == "/delete-account/"

    def test_names_the_app(self, body: str) -> None:
        assert "HouseHeld" in body

    def test_names_the_developer(self, body: str) -> None:
        from django.conf import settings

        assert getattr(settings, "COMPANY_NAME", "HouseHeld LLC") in body

    def test_features_the_deletion_steps(self, body: str) -> None:
        # The tapped path, not a vague reference to "settings".
        for step in ("Household Settings", "Delete Account", "master PIN", "Delete Everything"):
            assert step in body, f"missing deletion step: {step}"

    def test_offers_an_email_route_for_users_who_cannot_open_the_app(self, body: str) -> None:
        assert "privacy@househeld.app" in body

    def test_states_what_is_deleted(self, body: str) -> None:
        assert "What is deleted" in body

    def test_states_what_is_retained_and_for_how_long(self, body: str) -> None:
        assert "What is kept, and for how long" in body
        assert "Retained indefinitely" in body

    def test_discloses_the_personal_data_that_survives_deletion(self, body: str) -> None:
        # ★ DataDeletionRequest keeps actor_email + subject_profile_name, and
        # ConsentAuditEntry keeps ip_address, as plain text after the cascade.
        # Play asks what is retained; burying this would make the declaration
        # inaccurate. See apps/compliance/models.py.
        assert "account email address" in body
        assert "IP address" in body

    def test_covers_partial_deletion(self, body: str) -> None:
        # Play asks separately whether users can delete SOME data without
        # deleting the account.
        assert "Deleting only part of your data" in body
        assert "Delete Profile" in body
        assert "Withdraw" in body


class TestRetentionMatchesTheCode:
    """The additional retention period Play asks about is enforced by
    ``purge_old_data``. If its windows change, this page must change too."""

    def test_states_the_daily_schedule(self, body: str) -> None:
        assert "00:00 UTC" in body

    def test_chore_window_matches_the_command(self, body: str) -> None:
        assert CHORE_INSTANCE_RETENTION_DAYS == 365
        assert "365 days" in body

    def test_notification_window_matches_the_command(self, body: str) -> None:
        assert NOTIFICATION_RETENTION_DAYS == 90
        assert "90 days" in body

    def test_transaction_window_matches_the_command(self, body: str) -> None:
        assert TRANSACTION_RETENTION_DAYS == 365 * 3
        assert "3 years" in body


class TestNoPlaceholdersOrTemplateLeak:
    """★ The multi-line ``{# #}`` leak shipped on a page written this way —
    the short hash form is single-line only and otherwise renders as visible
    page text. Assert nothing raw reached the response."""

    @pytest.mark.parametrize(
        "fragment",
        ["{#", "#}", "{%", "%}", "{{", "}}"],
    )
    def test_no_unrendered_template_syntax(self, body: str, fragment: str) -> None:
        assert fragment not in body, f"unrendered template syntax leaked: {fragment}"

    @pytest.mark.parametrize(
        "placeholder",
        ["TODO", "TBD", "FIXME", "Lorem ipsum", "XXX", "PLACEHOLDER", "Coming soon"],
    )
    def test_no_placeholder_text(self, body: str, placeholder: str) -> None:
        assert placeholder.lower() not in body.lower(), f"placeholder left in page: {placeholder}"

    def test_context_variables_actually_rendered(self, body: str) -> None:
        # A missing context var renders as empty string, not as an error — so
        # assert the values landed rather than trusting the absence of "{{".
        assert "househeld.app" in body


class TestConsistencyWithParentRights:
    """Two pages describing the same rights must not drift apart."""

    @pytest.fixture
    def rights_body(self) -> str:
        resp = Client().get(reverse("landing:parent-rights"))
        assert resp.status_code == 200
        return resp.content.decode()

    def test_parent_rights_no_longer_claims_a_30_day_deletion_sla(self, rights_body: str) -> None:
        # The code deletes synchronously inside one transaction.
        assert "within 30 days" not in rights_body

    def test_parent_rights_no_longer_claims_audit_entries_are_anonymous(self, rights_body: str) -> None:
        # They retain IP address, user agent, and the actor's email address.
        assert "without identifying content" not in rights_body

    def test_parent_rights_uses_the_real_in_app_labels(self, rights_body: str) -> None:
        # "Child Profiles" is not a screen that exists; the section is called
        # "Manage Profiles" and is reached from "Household Settings".
        assert "Child Profiles" not in rights_body
        assert "Household Settings" in rights_body
        assert "Manage Profiles" in rights_body

    def test_the_two_pages_link_to_each_other(self, body: str, rights_body: str) -> None:
        assert reverse("landing:parent-rights") in body
        assert reverse("landing:delete-account") in rights_body

    def test_both_describe_deletion_as_immediate(self, body: str, rights_body: str) -> None:
        assert "immediately" in body
        assert "immediately" in rights_body
