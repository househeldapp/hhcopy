"""The leaderboard is the SECOND avatar read path and must sign the S3 key.

``leaderboard_for_household`` builds its entry dicts by hand and never touches
ProfileSerializer, so the sign-on-read added there does not cover it. Handing
the raw ``avatars/{household}/…`` key to the client renders a broken image (and
a bare private-bucket URL would 403), so this path signs too. Easy to miss —
hence a dedicated guard.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from apps.gamification.services import leaderboard_for_household
from factories import ProfileFactory

pytestmark = pytest.mark.django_db


class TestLeaderboardAvatarSigning:
    @patch("apps.chores.photo_storage.default_storage")
    def test_signs_the_stored_avatar_key(self, mock_storage, household):
        mock_storage.url.side_effect = lambda k: f"https://signed/{k}?sig=xyz"
        key = f"avatars/{household.id}/20260101000000_ava.jpg"
        ProfileFactory(household=household, name="Mark", avatar_url=key)

        entry = next(e for e in leaderboard_for_household(household, "all") if e["profile_name"] == "Mark")

        # The raw key must never reach the client.
        assert entry["avatar_url"] == f"https://signed/{key}?sig=xyz"
        assert entry["avatar_url"] != key

    def test_empty_avatar_stays_empty_string(self, household):
        """LeaderboardEntrySerializer.avatar_url is CharField(allow_blank=True), not nullable."""
        ProfileFactory(household=household, name="NoPic", avatar_url="")

        entry = next(e for e in leaderboard_for_household(household, "all") if e["profile_name"] == "NoPic")

        assert entry["avatar_url"] == ""

    @patch("apps.chores.photo_storage.default_storage")
    def test_legacy_full_url_passes_through_unsigned(self, mock_storage, household):
        mock_storage.url.side_effect = AssertionError("must not sign a full URL")
        legacy = "https://example.com/legacy.jpg"
        ProfileFactory(household=household, name="Legacy", avatar_url=legacy)

        entry = next(e for e in leaderboard_for_household(household, "all") if e["profile_name"] == "Legacy")

        assert entry["avatar_url"] == legacy
