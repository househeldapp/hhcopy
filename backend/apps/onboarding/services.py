"""Shared household-setup creation service (R1 — signup re-architecture).

`commit_setup` builds the profiles / chores / rewards / allowance for a household
from a setup payload. Its one production caller is ``CommitSetupView``
(post-payment, real webhook-stamped consent). The legacy pre-payment caller
(``SignupAndClaimView._claim``, which pre-stamped consent optimistically) was
removed in R3 #2b; the ``session`` argument survives it because the anonymous
setup-image upload endpoint (``SetupImageUploadView``) still writes
``setup/{session}/…`` keys that only this service knows how to promote.

All-or-nothing: wrapped in ``transaction.atomic`` so a mid-creation failure rolls
back cleanly (ATOMIC_REQUESTS is unset project-wide, so without this a partial
failure would orphan half-initialised rows — the shape behind the #4 orphaned
``consent=False`` child). Consent INHERITANCE for member profiles copies the
household's real ``coppa_verification_ref`` onto each kid row — on the live path
that is the $1 PaymentIntent id stamped by the invoice.paid webhook.

No child PII is logged here (VULN #6): only object ids surface on best-effort
failure of downstream instance generation.
"""

from __future__ import annotations

import logging
from datetime import date, time, timedelta
from typing import Any

from django.core.files.storage import default_storage
from django.db import transaction
from django.utils import timezone

from apps.allowance.models import AllowanceConfig
from apps.chores.models import ChecklistItem, Chore, ChoreAssignment
from apps.chores.services import generate_instances_for_chore
from apps.rewards.image_storage import (
    build_reward_image_key,
    is_household_reward_image_key,
    is_session_setup_image_key,
)
from apps.rewards.models import Reward
from apps.users.models import Profile

logger = logging.getLogger(__name__)


def _resolve_reward_image(*, image_key: str, household, session) -> str:
    """Resolve a reward draft's ``image_key`` to a stored key, or "".

    Setup-session path (``session`` provided): migrate a session-scoped
    ``setup/{session}/…`` temp object — the kind ``SetupImageUploadView``
    writes — to a permanent ``rewards/{household}/…`` key (Vuln #8 — scoped to
    the session's own segment; Vuln #9 — no http(s) passthrough). Commit-setup
    path (``session`` None): accept an already-permanent
    ``rewards/{household}/…`` key as-is; anything else → imageless.
    Best-effort — never raises.
    """
    image_key = (image_key or "").strip()
    if not image_key:
        return ""
    if session is not None and is_session_setup_image_key(image_key, session.id):
        try:
            new_key = build_reward_image_key(household.id)
            with default_storage.open(image_key) as src:
                default_storage.save(new_key, src)
            try:
                default_storage.delete(image_key)
            except Exception as exc:  # noqa: BLE001 — temp cleanup is best-effort
                logger.warning("Setup image temp-delete failed (%s): %s", image_key, exc)
            return new_key
        except Exception as exc:  # noqa: BLE001 — never block creation
            logger.warning("Setup reward image migration failed (%s): %s", image_key, exc)
            return ""
    if session is None and is_household_reward_image_key(image_key, household.id):
        return image_key
    return ""


@transaction.atomic
def commit_setup(
    *, household, data: dict[str, Any], session=None, now=None, disclosure_consent: bool = False
) -> dict[str, Profile]:
    """Create profiles / chores / rewards / allowance for ``household`` from ``data``.

    Returns ``profiles_by_name`` (the name→Profile map used by callers/tests).
    Member profiles inherit the household's consent when ``household.coppa_consent_at``
    is set — copying the real ``coppa_verification_ref`` (the corrected, charge-backed
    inheritance; preserves the legacy member-stamp behaviour, now with a real ref).
    """
    now = now or timezone.now()
    members = data.get("members") or []

    profiles_by_name: dict[str, Profile] = {}
    for spec in members:
        spec = dict(spec)
        name = (spec.get("name") or "").strip()
        if not name:
            from rest_framework.exceptions import ValidationError

            raise ValidationError({"members": "Every member needs a name."})
        role = spec.get("role") or Profile.Role.MEMBER
        profile = Profile(household=household, name=name, role=role)
        if spec.get("avatar_color"):
            profile.avatar_color = spec["avatar_color"][:9]
        if spec.get("date_of_birth"):
            profile.date_of_birth = spec["date_of_birth"]
        # Consent inheritance: a member inherits the household's verified consent.
        # The household carries the real $1 PaymentIntent ref, webhook-stamped
        # before commit-setup is allowed to run at all.
        if role == Profile.Role.MEMBER and household.coppa_consent_at:
            profile.coppa_consent_given = True
            profile.coppa_consent_date = now
            profile.coppa_verification_method = Profile.VerificationMethod.STRIPE_CHARGE
            profile.coppa_verification_ref = household.coppa_verification_ref or ""
            # R1: persist the parent's third-party-disclosure attestation
            # (captured + audited at signup-lite) onto the child row — it was
            # previously validated then discarded.
            if disclosure_consent:
                profile.consent_third_party_disclosure = True
        pin = spec.get("pin")
        if pin:
            try:
                profile.set_pin(pin)
            except ValueError:
                # Commit runs AFTER the $1 payment and must not fail on a PIN.
                # A parent PIN equal to the master (D-4) or malformed is left
                # unset; the forced personal-PIN step on first entry asks for
                # one and enforces the rule.
                profile.pin = ""
        profile.save()
        profiles_by_name[name] = profile

    for spec in data.get("chores") or []:
        spec = dict(spec)
        start_date_val: date | None
        try:
            raw_start = spec.get("start_date")
            start_date_val = date.fromisoformat(raw_start) if raw_start else None
        except (TypeError, ValueError):
            start_date_val = None
        try:
            complete_by_val = time.fromisoformat(spec.get("complete_by_time") or "23:59")
        except (TypeError, ValueError):
            complete_by_val = time(23, 59)

        chore = Chore.objects.create(
            household=household,
            name=spec["name"],
            icon=spec.get("icon", "")[:8],
            description=spec.get("description", ""),
            effort_level=int(spec.get("effort_level", 1) or 1),
            reward_points=int(spec.get("reward_points", 0) or 0),
            requires_photo=bool(spec.get("requires_photo", False)),
            requires_approval=bool(spec.get("requires_approval", True)),
            schedule_type=spec.get("schedule_type") or Chore.ScheduleType.RECURRING,
            recurrence_pattern=spec.get("recurrence_pattern", ""),
            recurrence_days=spec.get("recurrence_days") or [],
            monthly_days=spec.get("monthly_days") or [],
            monthly_rules=spec.get("monthly_rules") or [],
            recurrence_interval=int(spec.get("recurrence_interval", 1) or 1),
            reminder_interval=spec.get("reminder_interval") or Chore.ReminderInterval.WEEKLY,
            start_date=start_date_val,
            never_recur=bool(spec.get("never_recur", False)),
            complete_by_time=complete_by_val,
            room=spec.get("room", "General"),
            category=spec.get("category", "General"),
        )

        for idx, item in enumerate(spec.get("checklist") or []):
            description = (item.get("description") or "").strip()
            if not description:
                continue
            ChecklistItem.objects.create(
                chore=chore, description=description[:200], order=int(item.get("order", idx) or 0)
            )

        unresolved: list[str] = []
        for idx, assignment in enumerate(spec.get("assignments") or []):
            member_name = (assignment.get("name") or "").strip()
            assignee_profile = profiles_by_name.get(member_name)
            if assignee_profile is None:
                # Member removed/renamed in the wizard after being assigned.
                # Silently skipping is how zero-assignment chores were born
                # (TESTEMAIL3_ASSIGNEE_BUG_RECON) — record the miss instead.
                unresolved.append(member_name)
                continue
            ChoreAssignment.objects.create(
                chore=chore,
                profile=assignee_profile,
                rotation_order=int(assignment.get("rotation_order", idx) or 0),
            )
        if unresolved:
            logger.error(
                "commit-setup: unresolved assignee name(s) %s on chore %r (%s), household %s",
                unresolved,
                chore.name,
                chore.id,
                household.id,
            )

        # Repair guard: a RECURRING chore with zero assignments can never
        # generate an instance — committing it active would strand it
        # (active, listed, permanently off-calendar). Commit it deactivated
        # so it surfaces as Paused + "Needs Assignment" instead. Raising is
        # not an option: commit-setup runs after the $1 payment, so a name
        # mismatch must never fail a paid signup. on_request chores are
        # exempt — they legitimately carry no chore-level assignments.
        if chore.schedule_type == Chore.ScheduleType.RECURRING and not chore.assignments.exists():
            chore.is_active = False
            chore.save(update_fields=["is_active"])

        # Next 14 days of instances so assigned recurring chores show immediately.
        # Uses the set-based generator (PERF #2). Best-effort — never blocks.
        if chore.assignments.exists():
            try:
                generate_instances_for_chore(
                    chore=chore,
                    start_date=date.today(),
                    end_date=date.today() + timedelta(days=14),
                )
            except Exception as exc:  # noqa: BLE001 — best-effort
                logger.error("Setup instance generation failed for %s: %s", chore.id, exc)

    for spec in data.get("rewards") or []:
        spec = dict(spec)
        price = int(spec.get("price", 0) or 0)
        assigned_user_names = spec.get("assigned_users") or []
        name_keyed_pricing = spec.get("user_pricing") or {}
        assigned_ids: list[str] = []
        user_pricing: dict[str, int]
        if assigned_user_names:
            user_pricing = {}
            for member_name in assigned_user_names:
                member_profile = profiles_by_name.get(member_name)
                if member_profile is None:
                    continue
                pid = str(member_profile.id)
                assigned_ids.append(pid)
                user_pricing[pid] = int(name_keyed_pricing.get(member_name, price) or 0)
        else:
            user_pricing = {"__all__": price}

        final_image_url = _resolve_reward_image(
            image_key=spec.get("image_key") or "", household=household, session=session
        )

        Reward.objects.create(
            household=household,
            name=spec["name"],
            icon=spec.get("icon", "")[:16],
            description=spec.get("description", ""),
            image_url=final_image_url,
            assigned_users=assigned_ids,
            user_pricing=user_pricing,
            requires_approval=bool(spec.get("requires_approval", True)),
            requires_scheduling=bool(spec.get("requires_scheduling", False)),
            limit_type=spec.get("limit_type") or Reward.LimitType.PER_USER,
            limit_period=spec.get("limit_period") or Reward.LimitPeriod.UNLIMITED,
            limit_count=int(spec.get("limit_count", 0) or 0),
        )

    allowance = data.get("allowance") or {}
    if allowance:
        per_user_amounts_in = allowance.get("per_user_amounts") or {}
        per_user_amounts: dict[str, int] = {}
        for member_name, amount in per_user_amounts_in.items():
            member_profile = profiles_by_name.get(member_name)
            if member_profile is not None:
                per_user_amounts[str(member_profile.id)] = int(amount or 0)
        AllowanceConfig.objects.update_or_create(
            household=household,
            defaults={
                "period": allowance.get("period") or AllowanceConfig.Period.DISABLED,
                "auto_payout": bool(allowance.get("auto_payout", False)),
                "per_user_amounts": per_user_amounts,
                "day_of_week": int(allowance.get("day_of_week", 0) or 0),
                "monthly_days": allowance.get("monthly_days") or [],
                "custom_rules": allowance.get("custom_rules") or [],
            },
        )

    return profiles_by_name
