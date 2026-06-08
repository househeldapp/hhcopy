"""Migrate legacy "Last" custom rules from ordinal 5 → -1.

The schedule UI labelled `ordinal: 5` as "Last", but the generator treated 5
literally (the 5th occurrence), so a "Last" rule silently never fired in a
4-occurrence month. `ordinal: -1` now means a true "Last" (resolves to the 4th
or 5th per month). Every stored `5` came from the "Last" picker — the UI never
offered a literal "5th" — so rewriting 5 → -1 is a faithful, safe correction.
"""

from __future__ import annotations

from django.db import migrations


def _remap(monthly_rules, frm, to):
    changed = False
    for rule in monthly_rules or []:
        if isinstance(rule, dict) and rule.get("ordinal") == frm:
            rule["ordinal"] = to
            changed = True
    return changed


def last_5_to_neg1(apps, schema_editor):
    Chore = apps.get_model("chores", "Chore")
    for chore in Chore.objects.iterator():
        if _remap(chore.monthly_rules, 5, -1):
            chore.save(update_fields=["monthly_rules"])


def neg1_to_5(apps, schema_editor):
    Chore = apps.get_model("chores", "Chore")
    for chore in Chore.objects.iterator():
        if _remap(chore.monthly_rules, -1, 5):
            chore.save(update_fields=["monthly_rules"])


class Migration(migrations.Migration):
    dependencies = [("chores", "0005_delta_3_recurrence_and_start_date")]
    operations = [migrations.RunPython(last_5_to_neg1, neg1_to_5)]
