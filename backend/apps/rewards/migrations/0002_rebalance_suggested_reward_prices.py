"""Rebalance suggested-reward default prices per Bryson #3.

Updates each suggested reward's `user_pricing["__all__"]` from the original
seeded value to the new rebalanced value. Designed to be:

- **Idempotent** — re-running is a no-op (we only change rows whose current
  `__all__` matches the original "from" value, not rows already at the new
  "to" value).
- **Reversible** — the reverse function restores the original prices for
  any rows currently at the new value.
- **Conservative** — admin-customized prices (anything other than the
  exact seeded "from" value) are left untouched. Per-profile overrides
  inside `user_pricing` (keys other than `"__all__"`) are also preserved.
"""

from __future__ import annotations

from django.db import migrations

# name -> (original_seeded_price, new_rebalanced_price)
PRICE_REBALANCE: dict[str, tuple[int, int]] = {
    "$10 Cash": (1000, 100),
    "$5 Cash": (500, 50),
    "Friend Sleepover": (250, 80),
    "Ice Cream Trip": (150, 40),
    "Movie Night Pick": (50, 20),
    "New Book": (150, 60),
    "New Toy": (1500, 120),
    "Pick Dinner": (80, 30),
    "Stay Up Late (30m)": (20, 15),
}


def _rebalance(apps, *, from_index: int, to_index: int) -> None:
    Reward = apps.get_model("rewards", "Reward")
    for name, prices in PRICE_REBALANCE.items():
        from_price = prices[from_index]
        to_price = prices[to_index]
        for reward in Reward.objects.filter(name__iexact=name):
            pricing = dict(reward.user_pricing or {})
            if pricing.get("__all__") != from_price:
                # Admin has customized this row, or it's already at the
                # target value — leave it alone.
                continue
            pricing["__all__"] = to_price
            reward.user_pricing = pricing
            reward.save(update_fields=["user_pricing"])


def forward(apps, schema_editor):  # noqa: ARG001
    _rebalance(apps, from_index=0, to_index=1)


def reverse(apps, schema_editor):  # noqa: ARG001
    _rebalance(apps, from_index=1, to_index=0)


class Migration(migrations.Migration):
    dependencies = [
        ("rewards", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(forward, reverse),
    ]
