"""Adjust suggested-reward prices + insert missing presets per Bryson QA Wave 3.

Forward operations:

1. Update **Friend Sleepover** ``__all__`` price from 80 → 120 (only rows
   currently at the original 80; admin-customized rows are left alone).
2. Update **New Toy** ``__all__`` price from 120 → 80 (same conservative rule).
3. Insert three missing reward presets into demo-seeded households:
   - Clothing Item (150)
   - Savings Deposit (350)
   - Skip One Chore (100)

A household is treated as "demo-seeded" only if it has **all four** of
``$5 Cash``, ``$10 Cash``, ``Extra Screen Time (30m)`` and ``Stay Up Late
(30m)`` as active rewards — a strong signature unlikely to match a
manually-curated customer household. For each such household, the three new
rewards are created via ``get_or_create``; if the admin has already created
a custom reward with the same name, the existing row is left untouched.

Idempotent + reversible, following the pattern established by migration
0002_rebalance_suggested_reward_prices.
"""

from __future__ import annotations

from django.db import migrations

# name -> (current_price, new_price)
PRICE_ADJUSTMENTS: dict[str, tuple[int, int]] = {
    "Friend Sleepover": (80, 120),
    "New Toy": (120, 80),
}

# (name, icon, description, price, limit_count); limit_period is always "monthly".
MISSING_REWARDS: list[tuple[str, str, str, int, int]] = [
    ("Clothing Item", "👕", "Tangible. Monthly cap.", 150, 1),
    ("Savings Deposit", "🏦", "Saved to your bank. 10 pts = $1.", 350, 2),
    ("Skip One Chore", "⏭️", "Skip one chore this week.", 100, 2),
]

DEMO_SIGNATURE_NAMES: tuple[str, ...] = (
    "$5 Cash",
    "$10 Cash",
    "Extra Screen Time (30m)",
    "Stay Up Late (30m)",
)


def _adjust_prices(apps, *, from_idx: int, to_idx: int) -> None:
    Reward = apps.get_model("rewards", "Reward")
    for name, prices in PRICE_ADJUSTMENTS.items():
        from_price = prices[from_idx]
        to_price = prices[to_idx]
        for reward in Reward.objects.filter(name__iexact=name):
            pricing = dict(reward.user_pricing or {})
            if pricing.get("__all__") != from_price:
                continue
            pricing["__all__"] = to_price
            reward.user_pricing = pricing
            reward.save(update_fields=["user_pricing"])


def _insert_missing(apps) -> None:
    Reward = apps.get_model("rewards", "Reward")
    Household = apps.get_model("users", "Household")

    for household in Household.objects.all():
        signature_matches = Reward.objects.filter(
            household=household,
            name__in=DEMO_SIGNATURE_NAMES,
            is_active=True,
        ).count()
        if signature_matches < len(DEMO_SIGNATURE_NAMES):
            continue

        for name, icon, description, price, limit_count in MISSING_REWARDS:
            Reward.objects.get_or_create(
                household=household,
                name=name,
                is_active=True,
                defaults={
                    "icon": icon,
                    "description": description,
                    "user_pricing": {"__all__": price},
                    "limit_period": "monthly",
                    "limit_count": limit_count,
                    "requires_approval": True,
                    "requires_scheduling": False,
                },
            )


def _remove_missing(apps) -> None:
    Reward = apps.get_model("rewards", "Reward")
    for name, _icon, _desc, price, _limit in MISSING_REWARDS:
        for reward in Reward.objects.filter(name__iexact=name, is_active=True):
            pricing = reward.user_pricing or {}
            if pricing.get("__all__") == price:
                reward.is_active = False
                reward.save(update_fields=["is_active"])


def forward(apps, schema_editor):  # noqa: ARG001
    _adjust_prices(apps, from_idx=0, to_idx=1)
    _insert_missing(apps)


def reverse(apps, schema_editor):  # noqa: ARG001
    _adjust_prices(apps, from_idx=1, to_idx=0)
    _remove_missing(apps)


class Migration(migrations.Migration):
    dependencies = [
        ("rewards", "0003_dedupe_rewards_and_add_uniqueness"),
    ]

    operations = [
        migrations.RunPython(forward, reverse),
    ]
