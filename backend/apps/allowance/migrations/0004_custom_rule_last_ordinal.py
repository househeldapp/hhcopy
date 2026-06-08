"""Migrate legacy "Last" allowance custom rules from ordinal 5 → -1.

Same fix as chores migration 0006: the period UI labelled `ordinal: 5` as
"Last" but the shared recurrence evaluator treated 5 literally, so a "Last"
rule silently never fired in a 4-occurrence month. `ordinal: -1` now means a
true "Last". Every stored 5 came from the "Last" picker, so 5 → -1 is faithful.
"""

from __future__ import annotations

from django.db import migrations


def _remap(custom_rules, frm, to):
    changed = False
    for rule in custom_rules or []:
        if isinstance(rule, dict) and rule.get("ordinal") == frm:
            rule["ordinal"] = to
            changed = True
    return changed


def last_5_to_neg1(apps, schema_editor):
    AllowanceConfig = apps.get_model("allowance", "AllowanceConfig")
    for cfg in AllowanceConfig.objects.iterator():
        if _remap(cfg.custom_rules, 5, -1):
            cfg.save(update_fields=["custom_rules"])


def neg1_to_5(apps, schema_editor):
    AllowanceConfig = apps.get_model("allowance", "AllowanceConfig")
    for cfg in AllowanceConfig.objects.iterator():
        if _remap(cfg.custom_rules, -1, 5):
            cfg.save(update_fields=["custom_rules"])


class Migration(migrations.Migration):
    dependencies = [("allowance", "0003_idempotency_keys")]
    operations = [migrations.RunPython(last_5_to_neg1, neg1_to_5)]
