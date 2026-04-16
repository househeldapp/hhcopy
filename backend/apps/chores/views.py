from __future__ import annotations

from datetime import datetime, timezone

from django.shortcuts import get_object_or_404
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from apps.allowance.models import PointTransaction
from apps.gamification.services import award_for_chore_completion
from apps.notifications.models import Notification
from apps.notifications.services import notify, notify_admins
from apps.users.models import Household, Profile

from .models import Chore, ChoreAssignment, ChoreInstance


def _log_chore_reward(profile, chore, instance) -> None:
    PointTransaction.objects.create(
        profile=profile,
        type=PointTransaction.Type.CHORE_REWARD,
        description=f"Completed: {chore.name}",
        amount=chore.reward_points,
        reference_id=instance.id,
    )
from .serializers import (
    ChoreInstanceSerializer,
    ChoreSerializer,
    CompleteInstanceSerializer,
    GenerateOnRequestSerializer,
    RejectInstanceSerializer,
)


def _household_for(request):
    return get_object_or_404(Household, owner=request.user)


class ChoreViewSet(viewsets.ModelViewSet):
    serializer_class = ChoreSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        if not self.request.user.is_authenticated:
            return Chore.objects.none()
        return (
            Chore.objects.filter(household__owner=self.request.user)
            .prefetch_related("checklist_items", "assignments")
        )

    def perform_create(self, serializer):
        household = _household_for(self.request)
        serializer.save(household=household)

    @action(detail=True, methods=["post"], url_path="generate-on-request")
    def generate_on_request(self, request: Request, pk=None) -> Response:
        """For an on_request chore, create one ChoreInstance per assignee on a given date."""
        chore = self.get_object()
        if chore.schedule_type != Chore.ScheduleType.ON_REQUEST:
            raise ValidationError("Chore is not an on_request chore.")
        serializer = GenerateOnRequestSerializer(data={"chore_id": chore.id, **request.data})
        serializer.is_valid(raise_exception=True)
        due_date = serializer.validated_data["due_date"]

        created = []
        for assignment in chore.assignments.all():
            instance = ChoreInstance.objects.create(
                chore=chore,
                assigned_to=assignment.profile,
                due_date=due_date,
                due_time=chore.complete_by_time,
                status=ChoreInstance.Status.INCOMPLETE,
            )
            assignment.times_assigned += 1
            assignment.last_assigned = datetime.now(timezone.utc)
            assignment.save(update_fields=["times_assigned", "last_assigned"])
            created.append(instance)

        return Response(
            ChoreInstanceSerializer(created, many=True).data, status=status.HTTP_201_CREATED
        )


class ChoreInstanceViewSet(viewsets.ModelViewSet):
    serializer_class = ChoreInstanceSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "patch", "delete", "head", "options", "post"]

    def get_queryset(self):
        if not self.request.user.is_authenticated:
            return ChoreInstance.objects.none()
        qs = ChoreInstance.objects.filter(
            chore__household__owner=self.request.user
        ).select_related("chore", "assigned_to", "approved_by")

        params = self.request.query_params
        if (profile_id := params.get("profile")):
            qs = qs.filter(assigned_to_id=profile_id)
        if (status_f := params.get("status")):
            qs = qs.filter(status=status_f)
        if (start := params.get("start")):
            qs = qs.filter(due_date__gte=start)
        if (end := params.get("end")):
            qs = qs.filter(due_date__lte=end)
        if (due := params.get("due_date")):
            qs = qs.filter(due_date=due)
        return qs

    def _profile_in_household(self, profile_id):
        return get_object_or_404(
            Profile, pk=profile_id, household__owner=self.request.user
        )

    @action(detail=True, methods=["post"])
    def complete(self, request: Request, pk=None) -> Response:
        instance = self.get_object()
        serializer = CompleteInstanceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        now = datetime.now(timezone.utc)
        instance.checklist_completed = serializer.validated_data["checklist_completed"]
        instance.photos = serializer.validated_data["photos"]
        instance.completed_at = now
        if instance.chore.requires_approval:
            instance.status = ChoreInstance.Status.AWAITING_APPROVAL
            instance.save()
            notify_admins(
                instance.chore.household,
                type=Notification.Type.CHORE_PENDING,
                title="Chore awaiting approval",
                body=f"{instance.assigned_to.name} completed '{instance.chore.name}'",
                data={"chore_instance_id": str(instance.id)},
            )
        else:
            instance.status = ChoreInstance.Status.APPROVED
            instance.approved_at = now
            instance.xp_awarded = instance.chore.reward_points
            instance.save()
            profile = instance.assigned_to
            profile.points_balance += instance.chore.reward_points
            profile.total_xp += instance.chore.reward_points
            profile.save(update_fields=["points_balance", "total_xp"])
            summary = award_for_chore_completion(
                profile, instance.chore, instance.chore.reward_points,
                completion_date=now.date(), reference_id=instance.id,
            )
            instance.current_streak = summary["current_streak"]
            instance.save(update_fields=["current_streak"])
            _log_chore_reward(profile, instance.chore, instance)
        return Response(ChoreInstanceSerializer(instance).data)

    @action(detail=True, methods=["post"], url_path="mark-incomplete")
    def mark_incomplete(self, request: Request, pk=None) -> Response:
        instance = self.get_object()
        instance.status = ChoreInstance.Status.INCOMPLETE
        instance.completed_at = None
        instance.approved_at = None
        instance.approved_by = None
        instance.xp_awarded = 0
        instance.rejection_feedback = ""
        instance.save()
        return Response(ChoreInstanceSerializer(instance).data)

    @action(detail=True, methods=["post"])
    def unmark(self, request: Request, pk=None) -> Response:
        return self.mark_incomplete(request, pk)

    @action(detail=True, methods=["post"])
    def redo(self, request: Request, pk=None) -> Response:
        instance = self.get_object()
        instance.status = ChoreInstance.Status.INCOMPLETE
        instance.rejection_feedback = ""
        instance.save()
        return Response(ChoreInstanceSerializer(instance).data)

    @action(detail=True, methods=["post"])
    def approve(self, request: Request, pk=None) -> Response:
        instance = self.get_object()
        if instance.status not in (
            ChoreInstance.Status.AWAITING_APPROVAL,
            ChoreInstance.Status.REJECTED,
        ):
            raise ValidationError("Only awaiting_approval/rejected instances can be approved.")
        approver_id = request.data.get("approver_profile_id")
        approver = None
        if approver_id:
            approver = self._profile_in_household(approver_id)
            if not approver.is_admin:
                raise PermissionDenied("Only admin profiles can approve chores.")
        now = datetime.now(timezone.utc)
        instance.status = ChoreInstance.Status.APPROVED
        instance.approved_at = now
        instance.approved_by = approver
        instance.xp_awarded = instance.chore.reward_points
        instance.save()
        profile = instance.assigned_to
        profile.points_balance += instance.chore.reward_points
        profile.total_xp += instance.chore.reward_points
        profile.save(update_fields=["points_balance", "total_xp"])
        summary = award_for_chore_completion(
            profile, instance.chore, instance.chore.reward_points,
            completion_date=now.date(), reference_id=instance.id,
        )
        instance.current_streak = summary["current_streak"]
        instance.save(update_fields=["current_streak"])
        _log_chore_reward(profile, instance.chore, instance)
        notify(
            profile,
            type=Notification.Type.CHORE_APPROVED,
            title="Chore approved!",
            body=f"You earned {instance.xp_awarded} pts for {instance.chore.name}",
            data={"chore_instance_id": str(instance.id)},
        )
        if summary.get("tier_reached"):
            notify(
                profile,
                type=Notification.Type.BADGE_EARNED,
                title="New badge!",
                body=f"You earned a tier {summary['tier_reached']} badge on {instance.chore.name}",
                data={"chore_id": str(instance.chore.id), "tier": summary["tier_reached"]},
            )
        if summary.get("level_up"):
            notify(
                profile,
                type=Notification.Type.LEVEL_UP,
                title="Level up!",
                body=f"You reached level {summary['new_level']}",
                data={"level": summary["new_level"]},
            )
        return Response(ChoreInstanceSerializer(instance).data)

    @action(detail=True, methods=["post"])
    def reject(self, request: Request, pk=None) -> Response:
        instance = self.get_object()
        serializer = RejectInstanceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        instance.status = ChoreInstance.Status.REJECTED
        instance.rejection_feedback = serializer.validated_data.get("feedback", "")
        instance.save()
        notify(
            instance.assigned_to,
            type=Notification.Type.CHORE_REJECTED,
            title="Chore needs redo",
            body=instance.rejection_feedback or f"{instance.chore.name} was rejected",
            data={"chore_instance_id": str(instance.id)},
        )
        return Response(ChoreInstanceSerializer(instance).data)
