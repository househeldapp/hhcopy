from django.contrib import admin

from .models import AnonymousSession


@admin.register(AnonymousSession)
class AnonymousSessionAdmin(admin.ModelAdmin):
    list_display = ("id", "created_at", "expires_at", "claimed_by_user", "claimed_at")
    list_filter = ("claimed_by_user",)
    readonly_fields = ("id", "created_at", "updated_at", "claimed_at")
    search_fields = ("id", "claimed_by_user__email")
