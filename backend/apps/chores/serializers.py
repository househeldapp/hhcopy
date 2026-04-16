from __future__ import annotations

from django.db import transaction
from rest_framework import serializers

from apps.users.models import Profile

from .models import ChecklistItem, Chore, ChoreAssignment, ChoreInstance


class ChecklistItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = ChecklistItem
        fields = ["id", "description", "order"]


class ChoreAssignmentSerializer(serializers.ModelSerializer):
    profile_id = serializers.PrimaryKeyRelatedField(
        source="profile", queryset=Profile.objects.all(), write_only=True
    )
    profile = serializers.UUIDField(source="profile_id", read_only=True)

    class Meta:
        model = ChoreAssignment
        fields = [
            "id",
            "profile",
            "profile_id",
            "rotation_order",
            "times_assigned",
            "last_assigned",
        ]
        read_only_fields = ["id", "times_assigned", "last_assigned"]


class ChoreSerializer(serializers.ModelSerializer):
    checklist = ChecklistItemSerializer(source="checklist_items", many=True, required=False)
    assignments = ChoreAssignmentSerializer(many=True, required=False)

    class Meta:
        model = Chore
        fields = [
            "id",
            "household",
            "name",
            "description",
            "icon",
            "effort_level",
            "reward_points",
            "requires_photo",
            "requires_approval",
            "schedule_type",
            "recurrence_pattern",
            "recurrence_days",
            "monthly_days",
            "monthly_rules",
            "recurrence_interval",
            "complete_by_time",
            "one_time_date",
            "room",
            "category",
            "is_active",
            "created_at",
            "checklist",
            "assignments",
        ]
        read_only_fields = ["id", "household", "created_at"]

    @transaction.atomic
    def create(self, validated_data):
        checklist_data = validated_data.pop("checklist_items", [])
        assignments_data = validated_data.pop("assignments", [])
        chore = Chore.objects.create(**validated_data)
        for order, item in enumerate(checklist_data):
            ChecklistItem.objects.create(chore=chore, order=item.get("order", order), description=item["description"])
        household = chore.household
        for i, assignment in enumerate(assignments_data):
            profile = assignment["profile"]
            if profile.household_id != household.id:
                raise serializers.ValidationError("Assigned profile must belong to same household.")
            ChoreAssignment.objects.create(
                chore=chore,
                profile=profile,
                rotation_order=assignment.get("rotation_order", i),
            )
        return chore

    @transaction.atomic
    def update(self, instance, validated_data):
        checklist_data = validated_data.pop("checklist_items", None)
        assignments_data = validated_data.pop("assignments", None)
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()
        if checklist_data is not None:
            instance.checklist_items.all().delete()
            for order, item in enumerate(checklist_data):
                ChecklistItem.objects.create(
                    chore=instance, order=item.get("order", order), description=item["description"]
                )
        if assignments_data is not None:
            instance.assignments.all().delete()
            for i, assignment in enumerate(assignments_data):
                profile = assignment["profile"]
                if profile.household_id != instance.household_id:
                    raise serializers.ValidationError("Assigned profile must belong to same household.")
                ChoreAssignment.objects.create(
                    chore=instance, profile=profile, rotation_order=assignment.get("rotation_order", i)
                )
        return instance


class ChoreInstanceSerializer(serializers.ModelSerializer):
    chore_name = serializers.CharField(source="chore.name", read_only=True)
    chore_description = serializers.CharField(source="chore.description", read_only=True)
    icon = serializers.CharField(source="chore.icon", read_only=True)
    effort_level = serializers.IntegerField(source="chore.effort_level", read_only=True)
    reward_points = serializers.IntegerField(source="chore.reward_points", read_only=True)
    requires_photo = serializers.BooleanField(source="chore.requires_photo", read_only=True)
    requires_approval = serializers.BooleanField(source="chore.requires_approval", read_only=True)
    room = serializers.CharField(source="chore.room", read_only=True)
    category = serializers.CharField(source="chore.category", read_only=True)
    checklist = ChecklistItemSerializer(source="chore.checklist_items", many=True, read_only=True)

    class Meta:
        model = ChoreInstance
        fields = [
            "id",
            "chore",
            "chore_name",
            "chore_description",
            "icon",
            "effort_level",
            "reward_points",
            "requires_photo",
            "requires_approval",
            "assigned_to",
            "due_date",
            "due_time",
            "status",
            "started_at",
            "completed_at",
            "approved_at",
            "approved_by",
            "checklist",
            "checklist_completed",
            "photos",
            "rejection_feedback",
            "xp_awarded",
            "current_streak",
            "room",
            "category",
            "created_at",
        ]
        read_only_fields = [
            "id",
            "status",
            "started_at",
            "completed_at",
            "approved_at",
            "approved_by",
            "xp_awarded",
            "current_streak",
            "created_at",
        ]


class CompleteInstanceSerializer(serializers.Serializer):
    checklist_completed = serializers.DictField(child=serializers.BooleanField(), required=False, default=dict)
    photos = serializers.ListField(child=serializers.URLField(), required=False, default=list)


class RejectInstanceSerializer(serializers.Serializer):
    feedback = serializers.CharField(allow_blank=True, required=False, default="")


class GenerateOnRequestSerializer(serializers.Serializer):
    chore_id = serializers.UUIDField()
    due_date = serializers.DateField()
