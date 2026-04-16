from __future__ import annotations

from django.shortcuts import get_object_or_404
from rest_framework import viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.users.models import Household

from .models import BADGE_TIERS, BadgeAward, ChoreProgress, XPTransaction
from .serializers import (
    BadgeAwardSerializer,
    ChoreProgressSerializer,
    LeaderboardEntrySerializer,
    XPTransactionSerializer,
)
from .services import leaderboard_for_household


def _household(request):
    return get_object_or_404(Household, owner=request.user)


class ChoreProgressViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = ChoreProgressSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = ChoreProgress.objects.filter(profile__household__owner=self.request.user)
        if (profile_id := self.request.query_params.get("profile")):
            qs = qs.filter(profile_id=profile_id)
        return qs.select_related("chore")


class BadgeAwardViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = BadgeAwardSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = BadgeAward.objects.filter(profile__household__owner=self.request.user)
        if (profile_id := self.request.query_params.get("profile")):
            qs = qs.filter(profile_id=profile_id)
        return qs.select_related("chore")


class XPTransactionViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = XPTransactionSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = XPTransaction.objects.filter(profile__household__owner=self.request.user)
        if (profile_id := self.request.query_params.get("profile")):
            qs = qs.filter(profile_id=profile_id)
        return qs


class LeaderboardView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        household = _household(request)
        period = request.query_params.get("period", "all")
        entries = list(leaderboard_for_household(household, period))
        return Response(LeaderboardEntrySerializer(entries, many=True).data)


class BadgeTiersView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        return Response(
            [
                {"tier": tier, "name": name, "threshold": threshold, "color": color}
                for tier, name, threshold, color in BADGE_TIERS
            ]
        )
