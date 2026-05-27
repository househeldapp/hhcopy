"""factory-boy factories for the users app (User, Household, Profile)."""

from __future__ import annotations

import factory
from django.contrib.auth.hashers import make_password

from apps.users.models import Household, Profile, User


class UserFactory(factory.django.DjangoModelFactory):
    """Account owner. Password defaults to 'testpass123' (hashed via the
    manager's create_user so login + check_password work in tests)."""

    class Meta:
        model = User

    email = factory.Sequence(lambda n: f"user{n}@example.com")

    @classmethod
    def _create(cls, model_class, *args, **kwargs):
        # Route through create_user so the password gets hashed. The default
        # DjangoModelFactory _create calls Model.objects.create(), which would
        # store the raw password unhashed.
        password = kwargs.pop("password", "testpass123")
        return model_class.objects.create_user(*args, password=password, **kwargs)


class HouseholdFactory(factory.django.DjangoModelFactory):
    """Top-level container. master_pin defaults to a hashed '1234' so
    check_master_pin('1234') passes."""

    class Meta:
        model = Household

    owner = factory.SubFactory(UserFactory)
    name = factory.Sequence(lambda n: f"Household {n}")
    master_pin = factory.LazyFunction(lambda: make_password("1234"))


class ProfileFactory(factory.django.DjangoModelFactory):
    """A person in a household. Defaults to a child (member) profile.

    Use the `admin=True` trait for a parent/admin profile:
        ProfileFactory(admin=True)
    """

    class Meta:
        model = Profile

    household = factory.SubFactory(HouseholdFactory)
    name = factory.Sequence(lambda n: f"Kid {n}")
    role = Profile.Role.MEMBER

    class Params:
        admin = factory.Trait(
            role=Profile.Role.ADMIN,
            name=factory.Sequence(lambda n: f"Parent {n}"),
        )
