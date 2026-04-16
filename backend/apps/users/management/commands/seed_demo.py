"""Seed a realistic demo Household + profiles + chores + rewards.

Usage:  uv run python manage.py seed_demo [--reset]

Produces the Johnson family matching mobile mocks, with creds:
  email:    bryson@demo.household
  password: demoPassword123
  master PIN: 1234
"""

from __future__ import annotations

from datetime import date

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.allowance.models import AllowanceConfig
from apps.chores.models import ChecklistItem, Chore, ChoreAssignment
from apps.rewards.models import Reward
from apps.users.models import Household, Profile, User

DEMO_EMAIL = "bryson@demo.household"
DEMO_PASSWORD = "demoPassword123"
MASTER_PIN = "1234"

PROFILES = [
    {
        "name": "Mom",
        "role": Profile.Role.ADMIN,
        "avatar_color": "#eb2563",
        "date_of_birth": date(1988, 3, 15),
        "pin": "5678",
        "total_xp": 200,
        "current_level": 2,
        "points_balance": 0,
    },
    {
        "name": "Dad",
        "role": Profile.Role.ADMIN,
        "avatar_color": "#2563EB",
        "date_of_birth": date(1986, 7, 22),
        "pin": "2345",
        "total_xp": 150,
        "current_level": 2,
        "points_balance": 0,
    },
    {
        "name": "Emma",
        "role": Profile.Role.MEMBER,
        "avatar_color": "#ebad25",
        "date_of_birth": date(2014, 5, 10),
        "pin": "1111",
        "total_xp": 650,
        "current_level": 3,
        "points_balance": 120,
        "coppa_consent_given": True,
    },
    {
        "name": "Jack",
        "role": Profile.Role.MEMBER,
        "avatar_color": "#6b95f1",
        "date_of_birth": date(2012, 11, 28),
        "pin": None,
        "total_xp": 320,
        "current_level": 2,
        "points_balance": 80,
    },
]

CHORES = [
    {
        "name": "Make Bed",
        "icon": "🛏️",
        "description": "Make your bed after waking up.",
        "effort_level": 1,
        "reward_points": 5,
        "requires_approval": False,
        "schedule_type": Chore.ScheduleType.RECURRING,
        "recurrence_pattern": Chore.RecurrencePattern.DAILY,
        "complete_by_time": "09:00",
        "room": "Bedroom",
        "category": "Morning Routine",
        "checklist": ["Pull sheets up", "Arrange pillows"],
        "assignees": ["Emma", "Jack"],
    },
    {
        "name": "Brush Teeth",
        "icon": "🦷",
        "description": "Brush twice — morning and night.",
        "effort_level": 1,
        "reward_points": 5,
        "requires_approval": False,
        "schedule_type": Chore.ScheduleType.RECURRING,
        "recurrence_pattern": Chore.RecurrencePattern.DAILY,
        "complete_by_time": "21:00",
        "room": "Bathroom",
        "category": "Hygiene",
        "assignees": ["Emma", "Jack"],
    },
    {
        "name": "Take Out Trash",
        "icon": "🗑️",
        "description": "Empty the bins and take to the curb.",
        "effort_level": 2,
        "reward_points": 15,
        "requires_approval": True,
        "schedule_type": Chore.ScheduleType.RECURRING,
        "recurrence_pattern": Chore.RecurrencePattern.WEEKLY,
        "recurrence_days": [0],
        "complete_by_time": "20:00",
        "room": "Kitchen",
        "category": "Cleaning",
        "assignees": ["Jack"],
    },
    {
        "name": "Vacuum Living Room",
        "icon": "🧹",
        "description": "Vacuum all floors and rugs.",
        "effort_level": 3,
        "reward_points": 25,
        "requires_approval": True,
        "schedule_type": Chore.ScheduleType.ON_REQUEST,
        "complete_by_time": "18:00",
        "room": "Living Room",
        "category": "Cleaning",
        "assignees": ["Emma", "Jack"],
    },
    {
        "name": "Walk the Dog",
        "icon": "🐕",
        "description": "Take the dog around the block.",
        "effort_level": 2,
        "reward_points": 10,
        "requires_approval": False,
        "schedule_type": Chore.ScheduleType.RECURRING,
        "recurrence_pattern": Chore.RecurrencePattern.DAILY,
        "complete_by_time": "18:00",
        "room": "Outdoor",
        "category": "Pet Care",
        "assignees": ["Emma"],
    },
]

REWARDS = [
    {
        "name": "Movie Night",
        "icon": "🎬",
        "description": "Pick a movie for family movie night.",
        "price": 50,
        "requires_approval": True,
    },
    {
        "name": "Extra Screen Time",
        "icon": "📱",
        "description": "30 minutes extra tablet time.",
        "price": 25,
        "requires_approval": True,
    },
    {
        "name": "Ice Cream Trip",
        "icon": "🍦",
        "description": "Trip to the ice cream shop.",
        "price": 75,
        "requires_approval": True,
    },
    {
        "name": "Stay Up Late",
        "icon": "🌙",
        "description": "Stay up 30 minutes past bedtime.",
        "price": 40,
        "requires_approval": True,
    },
    {
        "name": "Choose Dinner",
        "icon": "🍕",
        "description": "Pick what the family eats for dinner.",
        "price": 60,
        "requires_approval": True,
    },
]


class Command(BaseCommand):
    help = "Seed the Johnson demo household."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--reset",
            action="store_true",
            help="Delete existing demo user + household first.",
        )

    @transaction.atomic
    def handle(self, *args, **options) -> None:
        if options["reset"]:
            User.objects.filter(email=DEMO_EMAIL).delete()
            self.stdout.write("Deleted existing demo user + cascade.")

        if User.objects.filter(email=DEMO_EMAIL).exists():
            self.stdout.write(
                self.style.WARNING(
                    f"Demo user {DEMO_EMAIL} already exists. Use --reset to recreate."
                )
            )
            return

        # 1. User + Household
        user = User.objects.create_user(email=DEMO_EMAIL, password=DEMO_PASSWORD)
        household = Household(owner=user, name="The Johnson Family")
        household.set_master_pin(MASTER_PIN)
        household.save()

        # 2. Profiles
        profiles_by_name: dict[str, Profile] = {}
        for spec in PROFILES:
            pin = spec.pop("pin", None)
            profile = Profile(household=household, **spec)
            if pin:
                profile.set_pin(pin)
            profile.save()
            profiles_by_name[profile.name] = profile

        # 3. Chores
        for spec in CHORES:
            checklist_items = spec.pop("checklist", [])
            assignees = spec.pop("assignees", [])
            chore = Chore.objects.create(household=household, **spec)
            for order, item in enumerate(checklist_items):
                ChecklistItem.objects.create(chore=chore, order=order, description=item)
            for i, name in enumerate(assignees):
                ChoreAssignment.objects.create(
                    chore=chore, profile=profiles_by_name[name], rotation_order=i
                )

        # 4. Rewards
        for spec in REWARDS:
            price = spec.pop("price")
            Reward.objects.create(
                household=household,
                user_pricing={"__all__": price},
                **spec,
            )

        # 5. Allowance config
        AllowanceConfig.objects.update_or_create(
            household=household,
            defaults={
                "period": AllowanceConfig.Period.WEEKLY,
                "day_of_week": 0,
                "auto_payout": False,
                "per_user_amounts": {
                    str(profiles_by_name["Emma"].id): 50,
                    str(profiles_by_name["Jack"].id): 40,
                },
            },
        )

        self.stdout.write(
            self.style.SUCCESS(
                f"\nSeeded demo household.\n"
                f"  email:      {DEMO_EMAIL}\n"
                f"  password:   {DEMO_PASSWORD}\n"
                f"  master PIN: {MASTER_PIN}\n"
                f"  profiles:   {', '.join(p.name for p in profiles_by_name.values())}\n"
                f"  chores:     {len(CHORES)} | rewards: {len(REWARDS)}"
            )
        )
