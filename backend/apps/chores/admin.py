from __future__ import annotations

from django.contrib import admin

from .models import ChecklistItem, Chore, ChoreAssignment, ChoreInstance


class ChecklistItemInline(admin.TabularInline):
    model = ChecklistItem
    extra = 0


class ChoreAssignmentInline(admin.TabularInline):
    model = ChoreAssignment
    extra = 0


@admin.register(Chore)
class ChoreAdmin(admin.ModelAdmin):
    list_display = ("name", "household", "schedule_type", "reward_points", "is_active")
    list_filter = ("schedule_type", "is_active")
    search_fields = ("name", "household__name")
    inlines = [ChecklistItemInline, ChoreAssignmentInline]


@admin.register(ChoreInstance)
class ChoreInstanceAdmin(admin.ModelAdmin):
    list_display = ("chore", "assigned_to", "due_date", "status", "xp_awarded")
    list_filter = ("status", "due_date")
    search_fields = ("chore__name", "assigned_to__name")
