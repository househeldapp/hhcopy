from __future__ import annotations

from django.db import transaction
from rest_framework import serializers

from apps.users.models import Household, Profile

from .models import ChecklistItem, Chore, ChoreAssignment, ChoreInstance


class ChecklistItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = ChecklistItem
        fields = ["id", "description", "order"]


class ChoreAssignmentSerializer(serializers.ModelSerializer):
    profile_id = serializers.PrimaryKeyRelatedField(source="profile", queryset=Profile.objects.all(), write_only=True)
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
    status_summary = serializers.ReadOnlyField()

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
            "default_request_points",
            "requires_photo",
            "requires_approval",
            "schedule_type",
            "recurrence_pattern",
            "recurrence_days",
            "monthly_days",
            "monthly_rules",
            "recurrence_interval",
            "start_date",
            "never_recur",
            "complete_by_time",
            "one_time_date",
            "reminder_interval",
            "last_on_request_reminder",
            "room",
            "category",
            "is_active",
            "created_at",
            "checklist",
            "assignments",
            "status_summary",
        ]
        read_only_fields = ["id", "household", "created_at", "last_on_request_reminder"]

    def validate_name(self, value):
        # Surface a clean 400 before the DB-level partial unique constraint
        # raises IntegrityError. On update, exclude self so renaming a chore
        # to its own current name doesn't trip the check.
        request = self.context.get("request")
        if request is None or not request.user.is_authenticated:
            return value
        household = Household.objects.filter(owner=request.user).first()
        if household is None:
            return value
        qs = Chore.objects.filter(household=household, name=value, is_active=True)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A chore with this name already exists in your household.")
        return value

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
    # Photos are stored as private S3 keys; mint fresh signed URLs on every
    # read so they never expire at rest (admins approve well after the 1h
    # signed-URL window). See apps/chores/photo_storage.py.
    photos = serializers.SerializerMethodField()

    def get_photos(self, obj) -> list[str]:
        from .photo_storage import signed_photo_url

        return [signed_photo_url(key) for key in (obj.photos or [])]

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
            "per_instance_reward_points",
            "requested_by",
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
            "per_instance_reward_points",
            "requested_by",
        ]


class CompleteInstanceSerializer(serializers.Serializer):
    checklist_completed = serializers.DictField(child=serializers.BooleanField(), required=False, default=dict)
    # Photos arrive as S3 keys from /chores/upload-photo/, OR as signed URLs the
    # serializer previously handed back (sign-on-read) when the client re-submits
    # a prior completion's photos — e.g. unmark → re-complete. validate_photos
    # normalizes each ref to its canonical key (rejecting anything not under our
    # prefix) so the instance always persists keys and completion is idempotent.
    photos = serializers.ListField(
        child=serializers.CharField(),
        required=False,
        default=list,
    )

    def validate_photos(self, value: list[str]) -> list[str]:
        from .photo_storage import is_household_photo_key, normalize_photo_ref

        # PR-SEC-1: keys must sit under the *requesting instance's* household
        # segment, not merely our prefix — fail closed if the view didn't
        # supply household_id in context.
        household_id = self.context.get("household_id")
        normalized: list[str] = []
        for ref in value:
            key = normalize_photo_ref(ref)
            if key is None or household_id is None or not is_household_photo_key(key, household_id):
                raise serializers.ValidationError("Invalid photo reference.")
            normalized.append(key)
        return normalized


class RejectInstanceSerializer(serializers.Serializer):
    feedback = serializers.CharField(allow_blank=True, required=False, default="")


class BulkCompleteSerializer(serializers.Serializer):
    """PR-CATCHUP — payload for the catch-up bulk endpoints (parent
    bulk-complete and the kid bulk-submit share the shape).

    Capped at 100: an overdue group is bounded by the instance-generation
    horizon, so the cap is a request-sanity guard, not a pagination scheme.
    """

    instance_ids = serializers.ListField(
        child=serializers.UUIDField(),
        min_length=1,
        max_length=100,
    )


class BulkApproveSerializer(serializers.Serializer):
    """CATCHUP-BATCH Part 3 — payload for the parent "Approve all N" batch.

    approver_profile_id mirrors approve()'s optional field; the view
    validates household membership + admin role exactly like approve().
    """

    instance_ids = serializers.ListField(
        child=serializers.UUIDField(),
        min_length=1,
        max_length=100,
    )
    approver_profile_id = serializers.UUIDField(required=False, allow_null=True)


class GenerateOnRequestSerializer(serializers.Serializer):
    chore_id = serializers.UUIDField()
    due_date = serializers.DateField()


class RequestAssignmentSerializer(serializers.Serializer):
    """Parent-initiated on-request chore assignment."""

    assignee_ids = serializers.ListField(child=serializers.UUIDField(), min_length=1)
    due_date = serializers.DateField()
    due_time = serializers.TimeField(required=False, allow_null=True)
    reward_points = serializers.IntegerField(required=False, min_value=0, allow_null=True)


class KidChoreRequestSerializer(serializers.Serializer):
    """Kid-initiated: 'can I do this chore?'"""

    profile_id = serializers.UUIDField()


class SelfCancelInstanceSerializer(serializers.Serializer):
    """Kid-initiated cancel of their own PENDING_REQUEST instance.

    The household JWT alone isn't enough to identify which Profile in the
    household is acting (all profiles share one user/JWT). Caller passes
    their active profile_id; the view verifies the profile belongs to
    the instance's household AND that it matches instance.assigned_to
    AND that the instance is still PENDING_REQUEST before deleting.
    """

    profile_id = serializers.UUIDField()
