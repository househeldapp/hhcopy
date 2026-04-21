from __future__ import annotations

from django.contrib import admin

from .models import ConsentAuditEntry, DataDeletionRequest, DataExportRequest


@admin.register(ConsentAuditEntry)
class ConsentAuditEntryAdmin(admin.ModelAdmin):
    list_display = ("created_at", "action", "subject_profile", "actor")
    list_filter = ("action", "created_at")
    search_fields = ("actor__email", "subject_profile__name")
    readonly_fields = tuple(f.name for f in ConsentAuditEntry._meta.fields)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(DataDeletionRequest)
class DataDeletionRequestAdmin(admin.ModelAdmin):
    list_display = ("requested_at", "type", "status", "subject_profile_name", "actor_email")
    list_filter = ("type", "status")
    readonly_fields = ("id", "requested_at", "completed_at")


@admin.register(DataExportRequest)
class DataExportRequestAdmin(admin.ModelAdmin):
    list_display = ("requested_at", "status", "subject_profile", "actor", "expires_at")
    list_filter = ("status",)
    readonly_fields = ("id", "requested_at", "completed_at", "payload")
