from __future__ import annotations

from django.contrib import admin

from .models import Redemption, Reward


@admin.register(Reward)
class RewardAdmin(admin.ModelAdmin):
    list_display = ("name", "household", "limit_period", "requires_approval", "is_active")
    list_filter = ("limit_type", "limit_period", "is_active")
    search_fields = ("name",)


@admin.register(Redemption)
class RedemptionAdmin(admin.ModelAdmin):
    list_display = ("reward", "profile", "points_spent", "status", "created_at")
    list_filter = ("status",)
