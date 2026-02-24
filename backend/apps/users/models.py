from __future__ import annotations

import uuid

from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models


class UserManager(BaseUserManager["User"]):
    """Custom manager for User model with email as the unique identifier."""

    def create_user(self, email: str, password: str | None = None, **extra_fields) -> User:
        if not email:
            raise ValueError("Email is required")
        email = self.normalize_email(email)
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email: str, password: str | None = None, **extra_fields) -> User:
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("role", User.Role.PARENT)
        return self.create_user(email, password, **extra_fields)


class User(AbstractUser):
    """Custom user model with UUID primary key and email-based authentication."""

    class Role(models.TextChoices):
        PARENT = "parent", "Parent"
        CHILD = "child", "Child"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True)
    username = None  # type: ignore[assignment]
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.CHILD)
    display_name = models.CharField(max_length=100, blank=True)
    avatar_url = models.URLField(blank=True)
    expo_push_token = models.CharField(max_length=255, blank=True)
    family = models.ForeignKey(
        "Family",
        on_delete=models.CASCADE,
        related_name="members",
        null=True,
        blank=True,
    )

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS: list[str] = []  # type: ignore[misc]

    objects: UserManager = UserManager()  # type: ignore[misc,assignment]

    class Meta:
        db_table = "users"

    def __str__(self) -> str:
        return self.display_name or self.email


class Family(models.Model):
    """A family group that users belong to."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=100)
    invite_code = models.CharField(max_length=20, unique=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="created_families",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "families"
        verbose_name_plural = "families"

    def __str__(self) -> str:
        return self.name
