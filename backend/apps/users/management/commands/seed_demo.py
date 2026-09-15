"""Seed a realistic demo Household with rich, multi-feature sample data.

Usage:  uv run python manage.py seed_demo [--reset]

Creates:
  - 1 household (The Johnson Family)
  - 5 profiles (2 admins + 3 kids of varied ages)
  - 12 chores (mix of recurring + on-request, varied patterns)
  - ~90 chore instances across 14 past days + today + 7 upcoming days
    (approved, awaiting_approval, rejected, pending_request, upcoming)
  - 13 rewards spanning the full pricing curve (10 pts = $1)
  - 8 redemptions (pending, approved, denied)
  - Allowance config + history
  - Notifications + XP transactions + badges for the recent history

Creds:
  email:      bryson@demo.household
  password:   demoPassword123
  master PIN: 1234
"""

from __future__ import annotations

import random
from datetime import UTC, date, datetime, time, timedelta

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone as djtz

from apps.allowance.models import (
    AllowanceConfig,
    AllowancePayment,
    PointAdjustment,
    PointTransaction,
)
from apps.chores.models import ChecklistItem, Chore, ChoreAssignment, ChoreInstance
from apps.gamification.models import BadgeAward, ChoreProgress, XPTransaction
from apps.gamification.services import level_for_xp
from apps.notifications.models import Notification
from apps.rewards.models import Redemption, Reward
from apps.scheduling.recurrence import js_weekday, matches_custom_rules
from apps.subscriptions.models import HouseholdSubscription, SubscriptionPlan
from apps.users.models import Household, Profile, User

DEMO_EMAIL = "bryson@demo.household"
DEMO_PASSWORD = "demoPassword123"
MASTER_PIN = "1234"

random.seed(42)  # deterministic


def _rotated_credentials(user: User) -> list[str]:
    """Which demo credentials differ from this file's defaults.

    ★ The guard this feeds is deliberately keyed on credential drift rather
    than on "is this production". There is no reliable production marker here —
    prod and staging both load ``config.settings.prod`` — and an environment
    check would answer the wrong question anyway. The harm is not "ran on
    production", it is "silently overwrote credentials that something external
    depends on". Drift detects exactly that, on any box, and a machine whose
    demo account still matches these defaults has nothing to lose.

    Verified 2026-09-15: production's demo account had BOTH rotated (the App
    Store review notes carry the rotated password and master PIN 1233, not the
    1234 in this file), while staging's freshly seeded copy matched. So this
    guard fires on production and stays silent on staging — the two cases it
    exists to tell apart.
    """
    drift: list[str] = []
    if not user.check_password(DEMO_PASSWORD):
        drift.append("password differs from DEMO_PASSWORD in this file")
    household = Household.objects.filter(owner=user).first()
    if household and household.master_pin and not household.check_master_pin(MASTER_PIN):
        drift.append(f"household master PIN differs from MASTER_PIN ({MASTER_PIN}) in this file")
    return drift


# `current_level` is deliberately NOT specified here — it is derived from
# `total_xp` via level_for_xp at create time. The hardcoded values this
# replaced were authored against the old client-only triangular curve (Emma
# 1240 XP → 4) and disagreed with the server curve that actually computes
# levels (1240 XP → 13), so a freshly seeded demo household started out
# already inconsistent with its own XP.
PROFILES = [
    {
        "name": "Mom",
        "role": Profile.Role.ADMIN,
        "avatar_color": "#eb2563",
        "date_of_birth": date(1988, 3, 15),
        "pin": "5678",
        "total_xp": 420,
        "points_balance": 0,
    },
    {
        "name": "Dad",
        "role": Profile.Role.ADMIN,
        "avatar_color": "#2563EB",
        "date_of_birth": date(1986, 7, 22),
        "pin": "2345",
        "total_xp": 310,
        "points_balance": 0,
    },
    {
        "name": "Emma",
        "role": Profile.Role.MEMBER,
        "avatar_color": "#ebad25",
        "date_of_birth": date(2014, 5, 10),
        "pin": "1111",
        "total_xp": 1240,
        "points_balance": 285,
        "coppa_consent_given": True,
        "coppa_verification_method": "stripe_charge",
    },
    {
        "name": "Jack",
        "role": Profile.Role.MEMBER,
        "avatar_color": "#6b95f1",
        "date_of_birth": date(2012, 11, 28),
        "pin": None,
        "total_xp": 820,
        "points_balance": 150,
        # Jack was the only member spec missing these, which left him at the
        # model default `none`. Combined with a then-under-13 DOB that made him
        # the single profile in all of prod that ever satisfied the old
        # needsVPC gate — he aged out of it on 2025-11-28 rather than being
        # fixed. The gate is gone now, but a seed child must not be the thing
        # that decides whether a consent branch is reachable.
        "coppa_consent_given": True,
        "coppa_verification_method": "stripe_charge",
    },
    {
        "name": "Lily",
        "role": Profile.Role.MEMBER,
        "avatar_color": "#25eb4a",
        "date_of_birth": date(2019, 8, 3),
        "pin": None,
        "total_xp": 180,
        "points_balance": 60,
        # Consent satisfied at household setup — no per-profile gate needed.
        "coppa_consent_given": True,
        "coppa_verification_method": "stripe_charge",
    },
]

CHORES = [
    {
        "name": "Make Bed",
        "icon": "🛏️",
        "description": "Pull sheets up, arrange pillows.",
        "effort_level": 1,
        "reward_points": 5,
        "requires_approval": False,
        "schedule_type": Chore.ScheduleType.RECURRING,
        "recurrence_pattern": Chore.RecurrencePattern.DAILY,
        "complete_by_time": "09:00",
        "room": "Bedroom",
        "category": "Morning Routine",
        "assignees": ["Emma", "Jack", "Lily"],
    },
    {
        "name": "Brush Teeth (AM)",
        "icon": "🦷",
        "description": "Two minutes, twice daily.",
        "effort_level": 1,
        "reward_points": 5,
        "requires_approval": False,
        "schedule_type": Chore.ScheduleType.RECURRING,
        "recurrence_pattern": Chore.RecurrencePattern.DAILY,
        "complete_by_time": "08:30",
        "room": "Bathroom",
        "category": "Hygiene",
        "assignees": ["Emma", "Jack", "Lily"],
    },
    {
        "name": "Feed the Dog",
        "icon": "🐕",
        "description": "Fill bowl with one scoop.",
        "effort_level": 1,
        "reward_points": 5,
        "requires_approval": False,
        "schedule_type": Chore.ScheduleType.RECURRING,
        "recurrence_pattern": Chore.RecurrencePattern.DAILY,
        "complete_by_time": "18:00",
        "room": "Kitchen",
        "category": "Pet Care",
        "assignees": ["Jack"],
    },
    {
        "name": "Walk the Dog",
        "icon": "🦮",
        "description": "Take Buddy around the block.",
        "effort_level": 2,
        "reward_points": 10,
        "requires_approval": False,
        "schedule_type": Chore.ScheduleType.RECURRING,
        "recurrence_pattern": Chore.RecurrencePattern.DAILY,
        "complete_by_time": "19:00",
        "room": "Outdoor",
        "category": "Pet Care",
        "assignees": ["Emma"],
    },
    {
        "name": "Take Out Trash",
        "icon": "🗑️",
        "description": "Empty bins and take to curb.",
        "effort_level": 2,
        "reward_points": 15,
        "requires_approval": True,
        "schedule_type": Chore.ScheduleType.RECURRING,
        "recurrence_pattern": Chore.RecurrencePattern.WEEKLY,
        "recurrence_days": [0, 3],
        "complete_by_time": "20:00",
        "room": "Kitchen",
        "category": "Cleaning",
        "assignees": ["Jack"],
    },
    {
        "name": "Clean Kitchen",
        "icon": "🍽️",
        "description": "Wipe counters, clean sink, sweep floor.",
        "effort_level": 2,
        "reward_points": 20,
        "requires_photo": True,
        "requires_approval": True,
        "schedule_type": Chore.ScheduleType.RECURRING,
        "recurrence_pattern": Chore.RecurrencePattern.WEEKLY,
        "recurrence_days": [2, 5],
        "complete_by_time": "18:00",
        "room": "Kitchen",
        "category": "Cleaning",
        "checklist": ["Wipe all counters", "Clean sink", "Sweep floor", "Empty dish drainer"],
        "assignees": ["Emma"],
    },
    {
        "name": "Laundry",
        "icon": "👕",
        "description": "Run a wash-and-fold cycle.",
        "effort_level": 3,
        "reward_points": 30,
        "requires_approval": True,
        "schedule_type": Chore.ScheduleType.RECURRING,
        "recurrence_pattern": Chore.RecurrencePattern.WEEKLY,
        "recurrence_days": [6],
        "complete_by_time": "17:00",
        "room": "Laundry",
        "category": "Chores",
        "assignees": ["Emma", "Jack"],
    },
    {
        "name": "Vacuum Living Room",
        "icon": "🧹",
        "description": "Vacuum all floors and rugs.",
        "effort_level": 2,
        "reward_points": 20,
        "requires_approval": True,
        "schedule_type": Chore.ScheduleType.RECURRING,
        # δ-3 #10: BI_WEEKLY enum dropped — every-other-week now expressed
        # as WEEKLY + recurrence_interval=2.
        "recurrence_pattern": Chore.RecurrencePattern.WEEKLY,
        "recurrence_interval": 2,
        "recurrence_days": [5],
        "complete_by_time": "17:00",
        "room": "Living Room",
        "category": "Cleaning",
        "assignees": ["Jack"],
    },
    {
        "name": "Clean Windows",
        "icon": "🪟",
        "description": "Inside and outside, all first-floor windows.",
        "effort_level": 3,
        "reward_points": 35,
        "requires_approval": True,
        "schedule_type": Chore.ScheduleType.RECURRING,
        "recurrence_pattern": Chore.RecurrencePattern.MONTHLY,
        "monthly_days": [1, 15],
        "complete_by_time": "16:00",
        "room": "General",
        "category": "Cleaning",
        "assignees": ["Emma", "Jack"],
    },
    {
        "name": "Yard Pickup",
        "icon": "🌳",
        "description": "First Saturday of every month — clean yard.",
        "effort_level": 3,
        "reward_points": 40,
        "requires_approval": True,
        "schedule_type": Chore.ScheduleType.RECURRING,
        "recurrence_pattern": Chore.RecurrencePattern.CUSTOM,
        "monthly_rules": [{"ordinal": 1, "dayOfWeek": 6}],
        "complete_by_time": "14:00",
        "room": "Outdoor",
        "category": "Outdoor",
        "assignees": ["Emma", "Jack"],
    },
    {
        "name": "Wash the Car",
        "icon": "🚗",
        "description": "Outside + wheels. Ask a parent when you want to do it.",
        "effort_level": 3,
        "reward_points": 50,
        "default_request_points": 50,
        "requires_approval": True,
        "schedule_type": Chore.ScheduleType.ON_REQUEST,
        "complete_by_time": "17:00",
        "room": "Outdoor",
        "category": "Outdoor",
        "assignees": [],
    },
    {
        "name": "Organize Garage",
        "icon": "📦",
        "description": "Full sweep. Parent-assigned on-request.",
        "effort_level": 3,
        "reward_points": 75,
        "default_request_points": 75,
        "requires_approval": True,
        "schedule_type": Chore.ScheduleType.ON_REQUEST,
        "complete_by_time": "18:00",
        "room": "Garage",
        "category": "Organization",
        "checklist": ["Sort into piles", "Sweep floor", "Bag trash", "Shelf items"],
        "assignees": [],
    },
]

REWARDS = [
    {
        "name": "Extra Screen Time (30m)",
        "icon": "📱",
        "description": "30 minutes extra tablet time.",
        "price": 10,
        "requires_approval": True,
        "requires_scheduling": False,
        "limit_period": "unlimited",
        "limit_count": 0,
    },
    {
        "name": "Stay Up Late (30m)",
        "icon": "🌙",
        "description": "Stay up 30 minutes past bedtime.",
        "price": 15,
        "requires_approval": True,
        "requires_scheduling": False,
        "limit_period": "monthly",
        "limit_count": 8,
    },
    {
        "name": "Movie Night Pick",
        "icon": "🎬",
        "description": "Pick a movie for family movie night.",
        "price": 20,
        "requires_approval": True,
        "requires_scheduling": True,
        "limit_period": "monthly",
        "limit_count": 4,
    },
    {
        "name": "Pick Dinner",
        "icon": "🍕",
        "description": "Choose what the family eats for dinner.",
        "price": 30,
        "requires_approval": True,
        "requires_scheduling": True,
        "limit_period": "monthly",
        "limit_count": 4,
    },
    {
        "name": "New Book",
        "icon": "📚",
        "description": "Educational. Cheaper + more frequent.",
        "price": 60,
        "requires_approval": True,
        "requires_scheduling": False,
        "limit_period": "monthly",
        "limit_count": 4,
    },
    {
        "name": "Ice Cream Trip",
        "icon": "🍦",
        "description": "Trip to the ice cream shop.",
        "price": 40,
        "requires_approval": True,
        "requires_scheduling": True,
        "limit_period": "monthly",
        "limit_count": 4,
    },
    {
        "name": "Friend Sleepover",
        "icon": "🛏️",
        "description": "Have a friend stay overnight.",
        "price": 120,
        "requires_approval": True,
        "requires_scheduling": True,
        "limit_period": "monthly",
        "limit_count": 1,
    },
    {
        "name": "$5 Cash",
        "icon": "💵",
        "description": "Money. 10 pts = $1.",
        "price": 50,
        "requires_approval": True,
        "requires_scheduling": False,
        "limit_period": "monthly",
        "limit_count": 2,
    },
    {
        "name": "$10 Cash",
        "icon": "💰",
        "description": "Money. 10 pts = $1.",
        "price": 100,
        "requires_approval": True,
        "requires_scheduling": False,
        "limit_period": "monthly",
        "limit_count": 1,
    },
    {
        "name": "New Toy",
        "icon": "🧸",
        "description": "Tangible. Monthly cap.",
        "price": 80,
        "requires_approval": True,
        "requires_scheduling": False,
        "limit_period": "monthly",
        "limit_count": 1,
    },
    {
        "name": "Clothing Item",
        "icon": "👕",
        "description": "Tangible. Monthly cap.",
        "price": 150,
        "requires_approval": True,
        "requires_scheduling": False,
        "limit_period": "monthly",
        "limit_count": 1,
    },
    {
        "name": "Savings Deposit",
        "icon": "🏦",
        "description": "Saved to your bank. 10 pts = $1.",
        "price": 350,
        "requires_approval": True,
        "requires_scheduling": False,
        "limit_period": "monthly",
        "limit_count": 2,
    },
    {
        "name": "Skip One Chore",
        "icon": "⏭️",
        "description": "Skip one chore this week.",
        "price": 100,
        "requires_approval": True,
        "requires_scheduling": False,
        "limit_period": "monthly",
        "limit_count": 2,
    },
]


def _chore_applies_on(chore: Chore, d: date) -> bool:
    """Seed-time per-day predicate. Mirrors apps/chores/management/commands/
    generate_chore_instances.py::should_generate_for_date but lives here so
    seed_demo can call it without importing the production generator (which
    fetches `chore.assignments` via prefetch — seed builds those rows in
    the same atomic block this is called from).
    """
    if chore.schedule_type != Chore.ScheduleType.RECURRING:
        return False
    pat = chore.recurrence_pattern
    if pat == Chore.RecurrencePattern.DAILY:
        return True
    if pat == Chore.RecurrencePattern.WEEKLY:
        # js_weekday: recurrence_days are JS (Sun=0), not Python (Mon=0).
        if js_weekday(d) not in (chore.recurrence_days or []):
            return False
        interval = max(1, chore.recurrence_interval or 1)
        if interval == 1:
            return True
        anchor = chore.created_at.date()
        weeks_since = (d - anchor).days // 7
        return weeks_since % interval == 0
    if pat == Chore.RecurrencePattern.MONTHLY:
        if d.day not in (chore.monthly_days or []):
            return False
        interval = max(1, chore.recurrence_interval or 1)
        if interval == 1:
            return True
        anchor = chore.created_at.date()
        months_since = (d.year - anchor.year) * 12 + (d.month - anchor.month)
        return months_since % interval == 0
    if pat == Chore.RecurrencePattern.CUSTOM:
        # Shared evaluator — JS weekday convention + ordinal -1 ("Last") support.
        return matches_custom_rules(d, chore.monthly_rules)
    return False


def _pick_assignee(chore: Chore, d: date) -> Profile | None:
    assigned = list(chore.assignments.all().order_by("rotation_order"))
    if not assigned:
        return None
    return assigned[d.toordinal() % len(assigned)].profile


class Command(BaseCommand):
    help = "Seed the Johnson demo household with rich sample data."

    def add_arguments(self, parser) -> None:
        parser.add_argument("--reset", action="store_true", help="Delete existing demo data first.")
        parser.add_argument(
            "--force-reset",
            action="store_true",
            help="Reset even when the demo credentials have been rotated away from the seed defaults. "
            "Only use this if you are certain the App Store review notes do not depend on them.",
        )

    @transaction.atomic
    def handle(self, *args, **options) -> None:
        if options["reset"] or options["force_reset"]:
            existing = User.objects.filter(email=DEMO_EMAIL).first()
            if existing and not options["force_reset"]:
                drift = _rotated_credentials(existing)
                if drift:
                    raise CommandError(
                        "Refusing to reset: this demo account's credentials have been rotated "
                        "away from the seed defaults, which means something outside this repo "
                        "depends on them.\n  "
                        + "\n  ".join(drift)
                        + f"\n\nOn production the App Store review notes carry the demo email, "
                        f"password and master PIN. Resetting would silently restore "
                        f"{DEMO_EMAIL} / {DEMO_PASSWORD} / PIN {MASTER_PIN} and a reviewer "
                        "following the notes could no longer sign in or pass the master-PIN "
                        "gate — a rejection for a one-character reason.\n"
                        "Re-run with --force-reset only if you have confirmed that is safe, "
                        "and update the review notes in App Store Connect afterwards."
                    )
            User.objects.filter(email=DEMO_EMAIL).delete()
            self.stdout.write("Deleted existing demo user + cascade.")

        if User.objects.filter(email=DEMO_EMAIL).exists():
            self.stdout.write(self.style.WARNING(f"Demo user {DEMO_EMAIL} already exists. Use --reset to recreate."))
            return

        now = djtz.now()
        today = now.date()

        user = User.objects.create_user(email=DEMO_EMAIL, password=DEMO_PASSWORD)
        household = Household(owner=user, name="The Johnson Family")
        household.set_master_pin(MASTER_PIN)
        household.coppa_consent_at = now
        household.coppa_consent_method = "stripe_charge"
        # Stamp onboarding as complete so login routes to /profile-select
        # rather than re-running the post-signup setup flow. Without this,
        # the onboardingGate at mobile/src/utils/onboardingGate.ts treats
        # the seeded household-with-kids as "needs onboarding".
        household.onboarding_completed_at = now
        household.save()

        # Entitled subscription so admin mutations don't 402 against the
        # β-2 IsHouseholdEntitled gate. The seed represents a real
        # paying household — current_period_end is a year out so the
        # demo doesn't lapse during long-running test sessions.
        # ★ billing_interval is set explicitly. Left blank, the row had no
        # plan FK either, so resolved_billing_interval returned "" and the
        # CLIENT's resolveBillingCycle fell through to its
        # `plan?.interval === 'yearly' ? 'yearly' : 'monthly'` default —
        # reading a demo household with no Stripe subscription as MONTHLY and
        # rendering a priced "Switch to Annual" button that could only 500.
        # A reviewer tapped exactly that (APPLE_311_THIRD_REJECTION_RECON §2).
        #
        # Setting it to yearly makes the demo self-consistent with the
        # year-long current_period_end below, and — since no
        # stripe_subscription_id is set — is_billing_managed stays False, so
        # the client renders explanatory text rather than any billing control.
        # Both halves matter: the interval stops the wrong affordance being
        # chosen, is_billing_managed stops any affordance being actionable.
        HouseholdSubscription.objects.create(
            household=household,
            status=HouseholdSubscription.Status.ACTIVE,
            billing_interval=SubscriptionPlan.Interval.YEARLY,
            current_period_end=now + timedelta(days=365),
        )

        profiles_by_name: dict[str, Profile] = {}
        for spec in PROFILES:
            spec = dict(spec)
            pin = spec.pop("pin", None)
            profile = Profile(household=household, **spec)
            profile.current_level = level_for_xp(profile.total_xp)
            if pin:
                profile.set_pin(pin)
            profile.save()
            profiles_by_name[profile.name] = profile

        chores_by_name: dict[str, Chore] = {}
        for spec in CHORES:
            spec = dict(spec)
            checklist_items = spec.pop("checklist", [])
            assignees = spec.pop("assignees", [])
            chore = Chore.objects.create(household=household, **spec)
            for order, item in enumerate(checklist_items):
                ChecklistItem.objects.create(chore=chore, order=order, description=item)
            for i, name in enumerate(assignees):
                ChoreAssignment.objects.create(chore=chore, profile=profiles_by_name[name], rotation_order=i)
            chores_by_name[chore.name] = chore

        for day_offset in range(-14, 8):
            d = today + timedelta(days=day_offset)
            for chore in Chore.objects.filter(household=household):
                if not _chore_applies_on(chore, d):
                    continue
                profile = _pick_assignee(chore, d)
                if profile is None:
                    continue

                if day_offset < -1:
                    roll = random.random()
                    if roll < 0.05:
                        continue
                    status = ChoreInstance.Status.REJECTED if roll < 0.15 else ChoreInstance.Status.APPROVED
                elif day_offset == -1:
                    if chore.requires_photo:
                        status = ChoreInstance.Status.AWAITING_APPROVAL
                    else:
                        status = (
                            ChoreInstance.Status.APPROVED if random.random() < 0.8 else ChoreInstance.Status.INCOMPLETE
                        )
                elif day_offset == 0:
                    roll = random.random()
                    if roll < 0.3:
                        status = ChoreInstance.Status.APPROVED
                    elif roll < 0.45:
                        status = ChoreInstance.Status.AWAITING_APPROVAL
                    else:
                        status = ChoreInstance.Status.INCOMPLETE
                else:
                    status = ChoreInstance.Status.INCOMPLETE

                instance = ChoreInstance.objects.create(
                    chore=chore,
                    assigned_to=profile,
                    due_date=d,
                    due_time=chore.complete_by_time,
                    status=status,
                )

                if status == ChoreInstance.Status.APPROVED:
                    completed_at = datetime.combine(d, time(17, 0), tzinfo=UTC)
                    approved_at = completed_at + timedelta(minutes=30)
                    instance.completed_at = completed_at
                    instance.approved_at = approved_at
                    instance.approved_by = profiles_by_name["Mom"]
                    instance.xp_awarded = chore.reward_points
                    instance.save(
                        update_fields=[
                            "completed_at",
                            "approved_at",
                            "approved_by",
                            "xp_awarded",
                        ]
                    )
                    XPTransaction.objects.create(
                        profile=profile,
                        amount=chore.reward_points,
                        source=XPTransaction.Source.CHORE,
                        reference_id=instance.id,
                        description=f"Completed: {chore.name}",
                    )
                    PointTransaction.objects.create(
                        profile=profile,
                        type=PointTransaction.Type.CHORE_REWARD,
                        description=f"Completed: {chore.name}",
                        amount=chore.reward_points,
                        reference_id=instance.id,
                    )
                elif status == ChoreInstance.Status.AWAITING_APPROVAL:
                    instance.completed_at = djtz.now() - timedelta(hours=2)
                    instance.save(update_fields=["completed_at"])
                elif status == ChoreInstance.Status.REJECTED:
                    instance.completed_at = djtz.now() - timedelta(days=abs(day_offset), hours=1)
                    instance.rejection_feedback = random.choice(
                        [
                            "Missed a spot — please redo.",
                            "Forgot to empty the dish drainer.",
                            "Try again with more effort.",
                        ]
                    )
                    instance.save(update_fields=["completed_at", "rejection_feedback"])

        wash_car = chores_by_name["Wash the Car"]
        garage = chores_by_name["Organize Garage"]

        next_sat = today + timedelta(days=(5 - today.weekday()) % 7 or 7)
        ChoreInstance.objects.create(
            chore=wash_car,
            assigned_to=profiles_by_name["Jack"],
            due_date=next_sat,
            due_time=time(14, 0),
            status=ChoreInstance.Status.INCOMPLETE,
            per_instance_reward_points=60,
            requested_by=profiles_by_name["Mom"],
        )

        ChoreInstance.objects.create(
            chore=wash_car,
            assigned_to=profiles_by_name["Emma"],
            due_date=today,
            due_time=time(17, 0),
            status=ChoreInstance.Status.PENDING_REQUEST,
            requested_by=profiles_by_name["Emma"],
        )

        ChoreInstance.objects.create(
            chore=garage,
            assigned_to=profiles_by_name["Jack"],
            due_date=today + timedelta(days=1),
            due_time=time(18, 0),
            status=ChoreInstance.Status.PENDING_REQUEST,
            requested_by=profiles_by_name["Jack"],
        )

        for i in range(3):
            d = today - timedelta(days=14 + i * 7)
            inst = ChoreInstance.objects.create(
                chore=wash_car,
                assigned_to=profiles_by_name["Jack"],
                due_date=d,
                due_time=time(14, 0),
                status=ChoreInstance.Status.APPROVED,
                per_instance_reward_points=50,
                requested_by=profiles_by_name["Dad"],
                completed_at=datetime.combine(d, time(15, 0), tzinfo=UTC),
                approved_at=datetime.combine(d, time(15, 30), tzinfo=UTC),
                approved_by=profiles_by_name["Dad"],
                xp_awarded=50,
            )
            XPTransaction.objects.create(
                profile=inst.assigned_to,
                amount=50,
                source=XPTransaction.Source.CHORE,
                reference_id=inst.id,
                description="Completed: Wash the Car",
            )

        rewards_by_name: dict[str, Reward] = {}
        for spec in REWARDS:
            spec = dict(spec)
            price = spec.pop("price")
            reward = Reward.objects.create(
                household=household,
                user_pricing={"__all__": price},
                **spec,
            )
            rewards_by_name[reward.name] = reward

        Redemption.objects.create(
            reward=rewards_by_name["Extra Screen Time (30m)"],
            profile=profiles_by_name["Emma"],
            points_spent=10,
            status=Redemption.Status.APPROVED,
            created_at=djtz.now() - timedelta(days=3),
            processed_at=djtz.now() - timedelta(days=3, hours=-1),
            approved_by=profiles_by_name["Mom"],
        )
        Redemption.objects.create(
            reward=rewards_by_name["New Book"],
            profile=profiles_by_name["Emma"],
            points_spent=150,
            status=Redemption.Status.PENDING,
        )
        Redemption.objects.create(
            reward=rewards_by_name["Movie Night Pick"],
            profile=profiles_by_name["Jack"],
            points_spent=50,
            status=Redemption.Status.PENDING,
            scheduled_date=today + timedelta(days=2),
            scheduled_time=time(19, 30),
        )
        Redemption.objects.create(
            reward=rewards_by_name["$10 Cash"],
            profile=profiles_by_name["Jack"],
            points_spent=1000,
            status=Redemption.Status.DENIED,
            denial_reason="Save up for the new toy instead!",
            created_at=djtz.now() - timedelta(days=5),
            processed_at=djtz.now() - timedelta(days=5, hours=-2),
            approved_by=profiles_by_name["Dad"],
        )
        for i, reward_name in enumerate(["Ice Cream Trip", "Stay Up Late (30m)", "Pick Dinner"]):
            r = rewards_by_name[reward_name]
            Redemption.objects.create(
                reward=r,
                profile=profiles_by_name["Emma"],
                points_spent=r.user_pricing["__all__"],
                status=Redemption.Status.APPROVED,
                created_at=djtz.now() - timedelta(days=10 + i * 3),
                processed_at=djtz.now() - timedelta(days=10 + i * 3, hours=-1),
                approved_by=profiles_by_name["Mom"],
            )
        Redemption.objects.create(
            reward=rewards_by_name["Extra Screen Time (30m)"],
            profile=profiles_by_name["Lily"],
            points_spent=10,
            status=Redemption.Status.PENDING,
        )

        AllowanceConfig.objects.update_or_create(
            household=household,
            defaults={
                "period": AllowanceConfig.Period.WEEKLY,
                "day_of_week": 6,
                "auto_payout": False,
                "per_user_amounts": {
                    str(profiles_by_name["Emma"].id): 500,
                    str(profiles_by_name["Jack"].id): 400,
                    str(profiles_by_name["Lily"].id): 200,
                },
            },
        )

        for weeks_ago in (1, 2, 3):
            period_label = f"Week of {(today - timedelta(days=weeks_ago * 7)).isoformat()}"
            for name, amount in [("Emma", 500), ("Jack", 400), ("Lily", 200)]:
                AllowancePayment.objects.create(
                    profile=profiles_by_name[name],
                    amount=amount,
                    status=AllowancePayment.Status.PAID,
                    period_label=period_label,
                    processed_by=profiles_by_name["Mom"],
                    processed_at=djtz.now() - timedelta(days=weeks_ago * 7 - 1),
                )

        current_label = f"Week of {today.isoformat()}"
        for name, amount in [("Emma", 500), ("Jack", 400), ("Lily", 200)]:
            AllowancePayment.objects.create(
                profile=profiles_by_name[name],
                amount=amount,
                status=AllowancePayment.Status.PENDING,
                period_label=current_label,
            )

        # --- Point adjustments: one per kid, different reasons -----------
        for profile_name, amount, reason, giver in [
            ("Emma", 200, "Helped unload groceries", "Dad"),
            ("Emma", 100, "Babysat Lily for an hour", "Mom"),
            ("Jack", 150, "Raked the leaves without being asked", "Dad"),
            ("Jack", -50, "Left bike in the driveway", "Mom"),
            ("Lily", 75, "Shared toys nicely", "Mom"),
        ]:
            PointAdjustment.objects.create(
                profile=profiles_by_name[profile_name],
                amount=amount,
                reason=reason,
                created_by=profiles_by_name[giver],
            )

        # --- ChoreProgress + badges per kid ------------------------------
        mom = profiles_by_name["Mom"]
        dad = profiles_by_name["Dad"]
        emma = profiles_by_name["Emma"]
        jack = profiles_by_name["Jack"]
        lily = profiles_by_name["Lily"]
        make_bed = chores_by_name["Make Bed"]
        brush = chores_by_name["Brush Teeth (AM)"]
        trash = chores_by_name["Take Out Trash"]
        walk_dog = chores_by_name["Walk the Dog"]

        # Emma: long streak on Make Bed (tier 4), also tier 2 on Walk the Dog
        ChoreProgress.objects.create(
            profile=emma,
            chore=make_bed,
            completion_count=42,
            current_tier=4,
            current_streak=11,
            longest_streak=18,
            last_completed_date=today,
        )
        for tier in (1, 2, 3, 4):
            BadgeAward.objects.create(profile=emma, chore=make_bed, tier=tier)
        ChoreProgress.objects.create(
            profile=emma,
            chore=walk_dog,
            completion_count=35,
            current_tier=2,
            current_streak=21,
            longest_streak=24,
            last_completed_date=today,
        )
        for tier in (1, 2):
            BadgeAward.objects.create(profile=emma, chore=walk_dog, tier=tier)

        # Jack: tier 2 on Take Out Trash, tier 2 on Make Bed
        ChoreProgress.objects.create(
            profile=jack,
            chore=trash,
            completion_count=18,
            current_tier=2,
            current_streak=7,
            longest_streak=12,
            last_completed_date=today,
        )
        for tier in (1, 2):
            BadgeAward.objects.create(profile=jack, chore=trash, tier=tier)
        ChoreProgress.objects.create(
            profile=jack,
            chore=make_bed,
            completion_count=32,
            current_tier=2,
            current_streak=14,
            longest_streak=21,
            last_completed_date=today,
        )
        for tier in (1, 2):
            BadgeAward.objects.create(profile=jack, chore=make_bed, tier=tier)

        # Lily: just getting started — tier 1 on Brush Teeth + Make Bed
        ChoreProgress.objects.create(
            profile=lily,
            chore=brush,
            completion_count=8,
            current_tier=1,
            current_streak=5,
            longest_streak=5,
            last_completed_date=today,
        )
        BadgeAward.objects.create(profile=lily, chore=brush, tier=1)
        ChoreProgress.objects.create(
            profile=lily,
            chore=make_bed,
            completion_count=6,
            current_tier=1,
            current_streak=3,
            longest_streak=4,
            last_completed_date=today,
        )
        BadgeAward.objects.create(profile=lily, chore=make_bed, tier=1)

        # --- Extra redemption history per kid ----------------------------
        # Jack: 2 prior approved small redemptions
        for i, reward_name in enumerate(["Extra Screen Time (30m)", "Stay Up Late (30m)"]):
            r = rewards_by_name[reward_name]
            Redemption.objects.create(
                reward=r,
                profile=jack,
                points_spent=r.user_pricing["__all__"],
                status=Redemption.Status.APPROVED,
                created_at=djtz.now() - timedelta(days=7 + i * 4),
                processed_at=djtz.now() - timedelta(days=7 + i * 4, hours=-1),
                approved_by=dad,
            )
        # Lily: 1 prior approved treat
        ice = rewards_by_name["Ice Cream Trip"]
        Redemption.objects.create(
            reward=ice,
            profile=lily,
            points_spent=ice.user_pricing["__all__"],
            status=Redemption.Status.APPROVED,
            created_at=djtz.now() - timedelta(days=6),
            processed_at=djtz.now() - timedelta(days=6, hours=-1),
            approved_by=mom,
        )

        # --- Notifications: spread across every profile ------------------
        notifs = [
            # Mom — admin action queue
            (mom, Notification.Type.CHORE_PENDING, "Chore awaiting approval", "Emma completed 'Clean Kitchen'"),
            (mom, Notification.Type.CHORE_REQUEST_RECEIVED, "New chore request", "Emma wants to do: Wash the Car"),
            (mom, Notification.Type.CHORE_REQUEST_RECEIVED, "New chore request", "Jack wants to do: Organize Garage"),
            (mom, Notification.Type.CHORE_PENDING, "Chore awaiting approval", "Jack marked 'Take Out Trash' complete"),
            # Dad — approval confirmations + reward queue
            (dad, Notification.Type.REWARD_APPROVED, "Reward approved", "You approved Emma's Ice Cream Trip"),
            (dad, Notification.Type.CHORE_PENDING, "Chore awaiting approval", "Review Emma's kitchen photo"),
            (dad, Notification.Type.CHORE_REQUEST_RECEIVED, "New chore request", "Jack wants to do: Organize Garage"),
            # Emma
            (emma, Notification.Type.CHORE_APPROVED, "Chore approved!", "You earned 20 pts for Clean Kitchen"),
            (emma, Notification.Type.BADGE_EARNED, "New badge!", "Tier 4 badge on Make Bed"),
            (emma, Notification.Type.LEVEL_UP, "Level up!", "You reached level 4"),
            (emma, Notification.Type.REWARD_APPROVED, "Reward approved!", "Enjoy your ice cream trip"),
            # Jack
            (jack, Notification.Type.CHORE_REJECTED, "Chore needs redo", "Forgot to empty the dish drainer."),
            (jack, Notification.Type.ALLOWANCE_PAID, "Allowance paid", "$4 for last week"),
            (jack, Notification.Type.CHORE_REQUEST_ASSIGNED, "New chore request", "Mom wants you to wash the car"),
            (jack, Notification.Type.BADGE_EARNED, "New badge!", "Tier 2 badge on Take Out Trash"),
            # Lily
            (lily, Notification.Type.CHORE_APPROVED, "Chore approved!", "You earned 5 pts for Brush Teeth"),
            (lily, Notification.Type.ALLOWANCE_PAID, "Allowance paid", "$2 for last week"),
            (lily, Notification.Type.BADGE_EARNED, "First badge!", "Tier 1 badge on Brush Teeth"),
        ]
        for profile, typ, title, body in notifs:
            Notification.objects.create(
                profile=profile,
                type=typ,
                title=title,
                body=body,
                data={},
                is_read=False,
            )

        # --- Approval queue: guarantee 3 fresh awaiting_approval today --
        # The day_offset == 0 branch above is probabilistic, so explicitly
        # add a few so the Approvals badge always shows realistic volume.
        clean_kitchen = chores_by_name["Clean Kitchen"]
        vacuum = chores_by_name["Vacuum Living Room"]
        laundry = chores_by_name["Laundry"]
        approval_specs = [
            (clean_kitchen, emma, time(18, 0)),
            (vacuum, jack, time(17, 0)),
            (laundry, emma, time(17, 0)),
        ]
        for chore, profile, due in approval_specs:
            # update_or_create, not create: when one of these chores recurs on
            # today's weekday the day_offset==0 loop above already made the
            # (chore, profile, today) row, and a blind create() collides with
            # the unique_chore_instance_per_day constraint (seed crashed on
            # those weekdays). Upsert into awaiting_approval instead.
            ChoreInstance.objects.update_or_create(
                chore=chore,
                assigned_to=profile,
                due_date=today,
                defaults={
                    "due_time": due,
                    "status": ChoreInstance.Status.AWAITING_APPROVAL,
                    "completed_at": djtz.now() - timedelta(hours=1),
                    "approved_at": None,
                    "approved_by": None,
                },
            )

        # --- Overdue staging: several past-due instances of ONE chore ---
        # So the overdue-grouping UI (groupOverdueByChore) can be smoke-
        # tested deterministically. The -14..-1 loop leaves these mostly
        # APPROVED; force the last few days INCOMPLETE so they render as
        # overdue (status incomplete + due date in the past) and collapse
        # under a single chore group for Emma. update_or_create (not create)
        # because the loop already made these rows for the daily
        # Walk the Dog / Emma pair — respects the
        # (chore, assigned_to, due_date) uniqueness constraint.
        walk_dog = chores_by_name["Walk the Dog"]
        for n in (1, 2, 3, 4):
            ChoreInstance.objects.update_or_create(
                chore=walk_dog,
                assigned_to=emma,
                due_date=today - timedelta(days=n),
                defaults={
                    "due_time": time(9, 0),
                    "status": ChoreInstance.Status.INCOMPLETE,
                    "completed_at": None,
                    "approved_at": None,
                    "approved_by": None,
                    "xp_awarded": 0,
                    "rejection_feedback": "",
                },
            )

        # --- One more kid-initiated chore request -----------------------
        ChoreInstance.objects.create(
            chore=garage,
            assigned_to=emma,
            due_date=today + timedelta(days=2),
            due_time=time(14, 0),
            status=ChoreInstance.Status.PENDING_REQUEST,
            requested_by=emma,
        )

        # --- Lily: extra redemption history so each kid has 3-4 ---------
        Redemption.objects.create(
            reward=rewards_by_name["Stay Up Late (30m)"],
            profile=lily,
            points_spent=rewards_by_name["Stay Up Late (30m)"].user_pricing["__all__"],
            status=Redemption.Status.APPROVED,
            created_at=djtz.now() - timedelta(days=12),
            processed_at=djtz.now() - timedelta(days=12, hours=-1),
            approved_by=mom,
        )
        Redemption.objects.create(
            reward=rewards_by_name["Movie Night Pick"],
            profile=lily,
            points_spent=rewards_by_name["Movie Night Pick"].user_pricing["__all__"],
            status=Redemption.Status.PENDING,
            scheduled_date=today + timedelta(days=3),
            scheduled_time=time(19, 30),
        )

        # --- Admin-side XP transactions to back the totals up -----------
        # These reflect admin "approval activity" so their profile page
        # shows matching history, not a blank ledger.
        for _i in range(6):
            XPTransaction.objects.create(
                profile=mom,
                amount=20,
                source=XPTransaction.Source.BONUS,
                description="Approved a chore",
            )
        for _i in range(4):
            XPTransaction.objects.create(
                profile=dad,
                amount=25,
                source=XPTransaction.Source.BONUS,
                description="Processed a redemption",
            )

        self.stdout.write(
            self.style.SUCCESS(
                "\nSeeded rich demo household.\n"
                f"  email:      {DEMO_EMAIL}\n"
                f"  password:   {DEMO_PASSWORD}\n"
                f"  master PIN: {MASTER_PIN}\n"
                f"  profiles:   {', '.join(profiles_by_name)}\n"
                f"  chores:     {len(CHORES)} "
                f"({ChoreInstance.objects.filter(chore__household=household).count()} instances)\n"
                f"  rewards:    {len(REWARDS)} "
                f"({Redemption.objects.filter(reward__household=household).count()} redemptions)\n"
                f"  allowance:  "
                f"{AllowancePayment.objects.filter(profile__household=household).count()} payments\n"
                f"  notifs:     {Notification.objects.filter(profile__household=household).count()}\n"
            )
        )
