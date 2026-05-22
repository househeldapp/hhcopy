"""Backfill ``Household.onboarding_completed_at`` for any pre-Phase-3
household that's still on the old onboarding flow.

The setup-first rebuild deletes the post-signup ``(onboarding)/*``
screens. Existing households created before Phase 3 land may have
``onboarding_completed_at IS NULL`` because they never finished the
old flow. With the (onboarding) gate gone, those households would
otherwise be stuck in a "the gate's checking a flag that nothing can
ever stamp" state.

This migration stamps ``onboarding_completed_at = created_at`` on
every household where it's still NULL. Idempotent — re-runs are
no-ops because the WHERE clause excludes already-stamped rows.

Migration 0005 originally added the column. This is a separate
data-only migration so the schema change history stays clean.
"""

from __future__ import annotations

from django.db import migrations


def backfill(apps, schema_editor):
    Household = apps.get_model("users", "Household")
    qs = Household.objects.filter(onboarding_completed_at__isnull=True)
    for household in qs:
        household.onboarding_completed_at = household.created_at
        household.save(update_fields=["onboarding_completed_at", "updated_at"])


def reverse(apps, schema_editor):  # noqa: ARG001
    """Reverse intentionally a no-op.

    Reverting the stamp would put households back into the "needs
    onboarding" state the new flow no longer supports — they'd land
    on a deleted route. Leaving the stamp on rollback is safe
    (idempotent forward, lossless reverse).
    """


class Migration(migrations.Migration):
    dependencies = [
        ("users", "0008_notification_dedupe_key_and_profile_prompt_count"),
    ]

    operations = [
        migrations.RunPython(backfill, reverse),
    ]
