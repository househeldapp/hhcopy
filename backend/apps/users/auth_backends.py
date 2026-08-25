"""Authentication backend: match the login email case-insensitively.

``USERNAME_FIELD`` is a plain ``EmailField``, so stock ``ModelBackend`` does an
exact, case-**sensitive** match on PostgreSQL. Everything else in the codebase
that looks a user up by email already uses ``iexact`` — the signup availability
check (``users/serializers.py``, ``onboarding/serializers.py``), the
``/auth/check-email/`` endpoint and both password-reset lookups
(``users/views.py``) — so authentication was the lone case-sensitive surface.
This backend removes that inconsistency; it does not introduce a new policy.

Why it only ever bit the web build: the login screen sets
``keyboardType="email-address"``, and iOS's email keyboard suppresses
autocapitalisation as a side effect. Desktop browsers have no virtual keyboard,
so a typed capital or a password manager's stored casing reached the server
verbatim and 401'd (BRYSON_FIVE_REPORTS_RECON §3).
"""

from __future__ import annotations

import logging
from typing import Any

from django.contrib.auth import get_user_model
from django.contrib.auth.backends import ModelBackend
from django.http import HttpRequest

logger = logging.getLogger(__name__)


def normalize_login_email(value: str | None) -> str:
    """The one rule for interpreting a typed login email.

    Shared by the backend below and ``LoginView``, which looks the user up a
    second time to attach the ``user`` payload to the token response. If those
    two disagree the endpoint returns 200 with **no** ``user`` key — the client
    then calls ``loadFromApiUser(undefined)`` — so they must normalize
    identically. Covered by the padded-input case in
    ``TestLoginIsCaseInsensitive``.
    """
    return (value or "").strip().lower()


class CaseInsensitiveEmailBackend(ModelBackend):
    """``ModelBackend`` with a case-insensitive username (email) lookup.

    Subclasses rather than replaces ``ModelBackend`` so all permission
    resolution (``has_perm``, ``get_all_permissions``, the ``is_active`` gate)
    is inherited untouched. Only the user lookup changes.
    """

    def authenticate(  # type: ignore[override]
        self,
        _request: HttpRequest | None = None,
        username: str | None = None,
        password: str | None = None,
        **kwargs: Any,
    ):
        # `_request` is unused but positional-first in the backend contract:
        # django.contrib.auth.authenticate() calls
        # `backend.authenticate(request, **credentials)`, so the name is free
        # to carry the underscore that marks it deliberately unused.
        user_model = get_user_model()
        username_field = user_model.USERNAME_FIELD
        if username is None:
            username = kwargs.get(username_field)
        if username is None or password is None:
            return None

        lookup = normalize_login_email(username)
        try:
            user = user_model.objects.get(**{f"{username_field}__iexact": lookup})
        except user_model.DoesNotExist:
            # Run the default hasher once against a throwaway user, exactly as
            # ModelBackend does, so a missing account and a wrong password take
            # the same time. Dropping this would turn the endpoint into an
            # email-enumeration oracle.
            user_model().set_password(password)
            return None
        except user_model.MultipleObjectsReturned:
            # Only reachable if two rows differ solely by case. `email` is
            # unique=True, so the database keeps both and `iexact` matches
            # both. Resolve to the row that is already in canonical form (the
            # all-lowercase one) — that is what every current signup path
            # produces, so it is the account a new login is overwhelmingly
            # likely to mean. Fail closed if even that is absent: picking
            # `.first()` off an arbitrary ordering would let one row shadow
            # another account's credentials, which is a security bug, not a
            # tie-break.
            canonical = user_model.objects.filter(**{username_field: lookup}).first()
            if canonical is None:
                logger.error(
                    "Ambiguous login: %d accounts differ only by case at domain %r and none is in "
                    "canonical lowercase form. Denying.",
                    user_model.objects.filter(**{f"{username_field}__iexact": lookup}).count(),
                    lookup.rpartition("@")[2],
                )
                user_model().set_password(password)
                return None
            logger.warning(
                "Multiple accounts differ only by case at domain %r; resolved to the canonical "
                "lowercase row (user id %s).",
                lookup.rpartition("@")[2],
                canonical.pk,
            )
            user = canonical

        if user.check_password(password) and self.user_can_authenticate(user):
            return user
        return None
