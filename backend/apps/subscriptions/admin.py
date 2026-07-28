from django.contrib import admin

from .models import HouseholdSubscription, SubscriptionEvent, SubscriptionPlan


@admin.register(SubscriptionPlan)
class SubscriptionPlanAdmin(admin.ModelAdmin):
    list_display = ("name", "interval", "amount_cents", "currency", "is_active", "sort_order")
    list_filter = ("interval", "is_active")
    search_fields = ("name", "stripe_price_id", "stripe_product_id")


@admin.register(HouseholdSubscription)
class HouseholdSubscriptionAdmin(admin.ModelAdmin):
    list_display = (
        "household",
        "plan",
        "billing_interval",
        "status",
        "cancel_at_period_end",
        "current_period_end",
        "pending_plan",
        "pending_plan_effective_at",
        "trial_ends_at",
    )
    list_filter = ("status", "cancel_at_period_end", "billing_interval")
    search_fields = (
        "household__name",
        "household__owner__email",
        "stripe_customer_id",
        "stripe_subscription_id",
    )
    readonly_fields = ("created_at", "updated_at")


@admin.register(SubscriptionEvent)
class SubscriptionEventAdmin(admin.ModelAdmin):
    list_display = ("household", "type", "status", "amount_cents", "occurred_at")
    list_filter = ("type", "status")
    search_fields = (
        "household__name",
        "stripe_event_id",
        "stripe_invoice_id",
        "description",
    )
    readonly_fields = ("created_at",)
