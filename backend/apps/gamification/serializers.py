from __future__ import annotations

from rest_framework import serializers

from .models import BADGE_TIERS, BadgeAward, ChoreProgress, XPTransaction


_TIER_LOOKUP = {tier: (name, color) for tier, name, _threshold, color in BADGE_TIERS}


class ChoreProgressSerializer(serializers.ModelSerializer):
    chore_name = serializers.CharField(source="chore.name", read_only=True)
    room = serializers.CharField(source="chore.room", read_only=True)

    class Meta:
        model = ChoreProgress
        fields = [
            "id",
            "profile",
            "chore",
            "chore_name",
            "room",
            "completion_count",
            "current_tier",
            "current_streak",
            "longest_streak",
            "last_completed_date",
        ]
        read_only_fields = fields


class BadgeAwardSerializer(serializers.ModelSerializer):
    chore_name = serializers.CharField(source="chore.name", read_only=True)
    tier_name = serializers.SerializerMethodField()
    tier_color = serializers.SerializerMethodField()

    class Meta:
        model = BadgeAward
        fields = [
            "id",
            "profile",
            "chore",
            "chore_name",
            "tier",
            "tier_name",
            "tier_color",
            "awarded_at",
        ]
        read_only_fields = fields

    def get_tier_name(self, obj) -> str:
        return _TIER_LOOKUP.get(obj.tier, ("", ""))[0]

    def get_tier_color(self, obj) -> str:
        return _TIER_LOOKUP.get(obj.tier, ("", ""))[1]


class XPTransactionSerializer(serializers.ModelSerializer):
    class Meta:
        model = XPTransaction
        fields = [
            "id",
            "profile",
            "amount",
            "source",
            "reference_id",
            "description",
            "created_at",
        ]
        read_only_fields = fields


class LeaderboardEntrySerializer(serializers.Serializer):
    profile_id = serializers.UUIDField()
    profile_name = serializers.CharField()
    avatar_url = serializers.CharField(allow_blank=True)
    avatar_color = serializers.CharField(allow_blank=True)
    role = serializers.CharField()
    total_xp = serializers.IntegerField()
    current_level = serializers.IntegerField()
    rank = serializers.IntegerField()
