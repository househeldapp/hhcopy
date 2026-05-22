"""CRUD endpoints for AnonymousSession.

Anonymous by design — uses ``AllowAny``. The whole point of the table
is to hold setup state for visitors who don't have a User account yet.
The UUID stored in client-side AsyncStorage is the only authorization
proof; if a visitor loses their UUID, the session is unreachable and
will get reaped by the cron.

PATCH merges the supplied ``data`` shallow-keyed into the existing
``data`` dict — callers only have to send the keys they're updating
on each setup screen, not the whole accumulated payload. Deeper merges
are intentionally avoided so that "remove a member" is just a PATCH
with ``data: {members: [...new list...]}`` rather than requiring a
separate DELETE-from-array endpoint.

Expired and claimed sessions return 404 on retrieve/update so the
client clears its stale UUID and starts fresh. (An attacker who
guesses a UUID can't do anything useful — claimed sessions are
read-only, expired sessions are gone.)
"""

from __future__ import annotations

from rest_framework import status, viewsets
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .models import AnonymousSession
from .serializers import AnonymousSessionSerializer


class AnonymousSessionViewSet(viewsets.ModelViewSet):
    """POST create, GET retrieve, PATCH update (shallow merge), DELETE."""

    queryset = AnonymousSession.objects.all()
    serializer_class = AnonymousSessionSerializer
    permission_classes = [AllowAny]
    http_method_names = ["post", "get", "patch", "delete", "head", "options"]

    def get_object(self) -> AnonymousSession:
        session = super().get_object()
        # Expired or already-claimed sessions are functionally gone —
        # the client should clear its UUID and bounce back to /welcome.
        if session.is_expired or session.is_claimed:
            raise NotFound("Session no longer available.")
        return session

    def create(self, request, *args, **kwargs):
        # Ignore any client-supplied data on POST — fresh sessions
        # always start empty so the setup screens see a known baseline.
        # Subsequent PATCHes add the real state.
        session = AnonymousSession.objects.create()
        serializer = self.get_serializer(session)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        session = self.get_object()
        new_data = request.data.get("data")
        if not isinstance(new_data, dict):
            return Response(
                {"data": "Must be a JSON object."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Shallow merge: top-level keys from the request overwrite
        # existing keys; untouched keys persist. List-valued keys are
        # replaced wholesale by the request (which is what setup
        # screens want — e.g. removing a member means the screen
        # PATCHes the full new members list).
        merged = {**(session.data or {}), **new_data}
        session.data = merged
        session.save(update_fields=["data", "updated_at"])
        serializer = self.get_serializer(session)
        return Response(serializer.data)
