"""Feedback endpoint — forwards user-submitted feedback to Benmore's QA webhook.

The QA bearer token stays server-side (env var), never shipped in the mobile
bundle. The mobile feedback button posts `{body, page_url, app_url}` here; we
enrich with the authenticated user's email/name and POST to client.benmore.tech.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime

import httpx
from django.conf import settings
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

logger = logging.getLogger(__name__)


class FeedbackSerializer(serializers.Serializer):
    body = serializers.CharField(max_length=5000)
    page_url = serializers.CharField(max_length=2048, required=False, allow_blank=True)
    app_url = serializers.CharField(max_length=2048, required=False, allow_blank=True)
    element_selector = serializers.CharField(max_length=2048, required=False, allow_blank=True)


class FeedbackView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = FeedbackSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        token = settings.QA_WEBHOOK_TOKEN
        url = settings.QA_WEBHOOK_URL
        project_code = settings.QA_PROJECT_CODE

        if not token:
            logger.warning("QA_WEBHOOK_TOKEN not configured; rejecting feedback submission.")
            return Response(
                {"detail": "Feedback service is not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        user = request.user
        household = getattr(user, "household", None)
        reporter_name = household.name if household else (user.email or "")

        payload = {
            "external_id": project_code,
            "body": serializer.validated_data["body"],
            "visitor_email": user.email or "",
            "visitor_name": reporter_name,
            "page_url": serializer.validated_data.get("page_url", ""),
            "app_url": serializer.validated_data.get("app_url", ""),
            "element_selector": serializer.validated_data.get("element_selector", ""),
            "app_id": "househeld-mobile",
            "timestamp": datetime.now(UTC).isoformat(),
        }

        try:
            resp = httpx.post(
                url,
                json=payload,
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/json",
                },
                timeout=10.0,
            )
        except httpx.HTTPError as e:
            logger.exception("QA webhook post failed: %s", e)
            return Response(
                {"detail": "Could not reach feedback service."},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        if resp.status_code >= 400:
            logger.error("QA webhook returned %s: %s", resp.status_code, resp.text[:500])
            return Response(
                {"detail": f"Feedback service returned {resp.status_code}."},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        try:
            data = resp.json()
        except ValueError:
            data = {}
        return Response(
            {"status": "ok", "qa_log_id": data.get("qa_log_id")},
            status=status.HTTP_201_CREATED,
        )
