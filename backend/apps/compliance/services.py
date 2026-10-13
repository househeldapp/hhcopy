"""Compliance business logic — audit logging and parent data rights.

**VPC no longer lives here.** Verifiable Parental Consent is obtained by the
$1 first-week charge on the signup Checkout session: the `invoice.paid` webhook
calls `_stamp_consent_from_invoice` (`apps/subscriptions/services.py`), which
sets `household.coppa_consent_at` / `_method` / `coppa_verification_ref` and
writes the `VPC_VERIFIED` audit entry. Child profiles inherit that household
fact — at signup via `apps/onboarding/services.py` and afterwards via
`ProfileViewSet.perform_create` — so one verifying action covers every child in
the home.

The per-child $0.50 PaymentSheet/Checkout flow that used to live in this module
was retired: it had been unreachable from the shipped UI since the signup
re-architecture made the $1 the operative VPC, while still exposing three live
routes that would charge a real card if called. See
`docs/sweeps/VPC_CHARGE_RECONCILE_RECON.md` for the full disposition, and note
that the `VPC_INITIATED` / `VPC_VERIFIED` / `VPC_FAILED` audit actions survive —
historical rows reference them, and `VPC_VERIFIED` is still written by the $1
webhook path.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

from django.conf import settings
from django.db import transaction

from apps.users.models import Profile

from .models import ConsentAuditEntry, DataDeletionRequest, DataExportRequest

logger = logging.getLogger(__name__)

# No `import stripe` here any more. This module made no Stripe calls once the
# $0.50 VPC flow was retired, and the `stripe.api_key` / `api_version`
# assignments it used to carry were duplicates of the authoritative pair in
# `apps/subscriptions/services.py` — which is imported by every live Stripe
# path. Leaving dead global configuration behind would imply this module still
# talks to Stripe.


# ---------------------------------------------------------------------------
# Audit helpers
# ---------------------------------------------------------------------------


def log_audit(
    *,
    action: str,
    actor=None,
    subject_profile: Profile | None = None,
    scope: dict[str, Any] | None = None,
    ip: str | None = None,
    user_agent: str = "",
    metadata: dict[str, Any] | None = None,
) -> ConsentAuditEntry:
    return ConsentAuditEntry.objects.create(
        actor=actor,
        subject_profile=subject_profile,
        action=action,
        scope=scope or {},
        privacy_policy_version=getattr(settings, "PRIVACY_POLICY_VERSION", "1.0.0"),
        ip_address=ip,
        user_agent=user_agent or "",
        metadata=metadata or {},
    )


# ---------------------------------------------------------------------------
# Shared error type
# ---------------------------------------------------------------------------


class VPCError(Exception):
    """Raised when a compliance operation fails in a way the caller must handle.

    Named for the retired $0.50 VPC flow it was introduced with. The name is
    kept deliberately: the parent-data-rights services below raise it, and
    `apps/users/views.py` and `test_data_export.py` catch it by that name.
    Renaming would be churn across surfaces that have nothing to do with VPC.
    """


# ---------------------------------------------------------------------------
# Parent data rights
# ---------------------------------------------------------------------------


def build_profile_export(profile: Profile) -> dict[str, Any]:
    """Build a JSON-serializable export of everything stored about a profile.

    Includes: profile fields, chores assigned, chore instances + completions,
    rewards redeemed, badges, XP transactions, allowance history, notifications,
    consent audit trail.
    """
    import uuid as _uuid
    from datetime import date as _date
    from datetime import time as _time
    from decimal import Decimal as _Decimal

    from apps.allowance.models import AllowancePayment, PointAdjustment, PointTransaction
    from apps.chores.models import ChoreAssignment, ChoreInstance
    from apps.gamification.models import BadgeAward, ChoreProgress, XPTransaction
    from apps.notifications.models import DeviceToken, Notification
    from apps.rewards.models import Redemption

    def serialize(obj: Any) -> Any:
        if obj is None:
            return None
        if isinstance(obj, _uuid.UUID):
            return str(obj)
        if isinstance(obj, datetime | _date | _time):
            return obj.isoformat()
        if isinstance(obj, _Decimal):
            return str(obj)
        if isinstance(obj, dict):
            return {k: serialize(v) for k, v in obj.items()}
        if isinstance(obj, list | tuple):
            return [serialize(v) for v in obj]
        return obj

    def model_dict(instance, fields: list[str]) -> dict:
        return {f: serialize(getattr(instance, f)) for f in fields}

    export = {
        "profile": model_dict(
            profile,
            [
                "id",
                "name",
                "role",
                # Exported as the raw S3 KEY, deliberately not signed. Matches
                # the chore-photo precedent below ("photos" is a key list), and
                # signing here would be worse than useless: the payload is
                # persisted on DataExportRequest and served later, so a 1-hour
                # signed URL (querystring_expire, prod.py) would already be
                # dead by the time the parent downloads it. The key documents
                # that an image exists and what was erased; the image bytes
                # themselves are delivered through the app, not the export.
                "avatar_url",
                "avatar_color",
                "date_of_birth",
                "total_xp",
                "current_level",
                "points_balance",
                "allowance_amount",
                "notifications_enabled",
                "created_at",
                "is_active",
                "coppa_consent_given",
                "coppa_consent_date",
                "coppa_verification_method",
                "consent_third_party_disclosure",
            ],
        ),
        "chore_assignments": [
            model_dict(a, ["id", "chore_id", "rotation_order", "times_assigned", "last_assigned", "created_at"])
            for a in ChoreAssignment.objects.filter(profile=profile)
        ],
        "chore_instances": [
            model_dict(
                i,
                [
                    "id",
                    "chore_id",
                    "due_date",
                    "due_time",
                    "status",
                    "completed_at",
                    "approved_at",
                    "xp_awarded",
                    "current_streak",
                    "checklist_completed",
                    "photos",
                    "rejection_feedback",
                    "created_at",
                ],
            )
            for i in ChoreInstance.objects.filter(assigned_to=profile)
        ],
        "badges": [
            model_dict(b, ["id", "chore_id", "tier", "awarded_at"]) for b in BadgeAward.objects.filter(profile=profile)
        ],
        "chore_progress": [
            model_dict(
                p,
                [
                    "id",
                    "chore_id",
                    "completion_count",
                    "current_tier",
                    "current_streak",
                    "longest_streak",
                    "last_completed_date",
                ],
            )
            for p in ChoreProgress.objects.filter(profile=profile)
        ],
        "xp_transactions": [
            model_dict(t, ["id", "amount", "source", "reference_id", "description", "created_at"])
            for t in XPTransaction.objects.filter(profile=profile)
        ],
        "redemptions": [
            model_dict(
                r,
                [
                    "id",
                    "reward_id",
                    "points_spent",
                    "status",
                    "scheduled_date",
                    "scheduled_time",
                    "denial_reason",
                    "created_at",
                    "processed_at",
                ],
            )
            for r in Redemption.objects.filter(profile=profile)
        ],
        "allowance_payments": [
            model_dict(p, ["id", "amount", "status", "period_label", "created_at", "processed_at"])
            for p in AllowancePayment.objects.filter(profile=profile)
        ],
        "point_adjustments": [
            model_dict(a, ["id", "amount", "reason", "created_at"])
            for a in PointAdjustment.objects.filter(profile=profile)
        ],
        "point_transactions": [
            model_dict(t, ["id", "type", "description", "amount", "reference_id", "created_at"])
            for t in PointTransaction.objects.filter(profile=profile)
        ],
        "notifications": [
            model_dict(n, ["id", "type", "title", "body", "data", "is_read", "read_at", "created_at"])
            for n in Notification.objects.filter(profile=profile)
        ],
        "device_tokens": [
            model_dict(d, ["id", "platform", "is_active", "created_at", "last_used"])
            for d in DeviceToken.objects.filter(profile=profile)
        ],
        "consent_audit_log": [
            {
                "id": str(e.id),
                "action": e.action,
                "scope": e.scope,
                "privacy_policy_version": e.privacy_policy_version,
                "created_at": e.created_at.isoformat(),
            }
            for e in ConsentAuditEntry.objects.filter(subject_profile=profile).order_by("created_at")
        ],
    }
    return export


def export_profile_data(
    *, actor, subject_profile: Profile, ip: str | None = None, user_agent: str = ""
) -> DataExportRequest:
    """Build a parent-data-rights export of a profile.

    COPPA audit-trail durability (P1): intentionally NOT `@transaction.atomic`.
    The request row is created (PROCESSING) and, on a build failure, flipped to
    FAILED in autocommit, so the FAILED record SURVIVES — a failed export must
    leave server-side evidence it was attempted. Only the success finalization
    (COMPLETED + payload + DATA_EXPORTED audit) is wrapped in its own atomic
    block so those land all-or-nothing.
    """
    if subject_profile.household.owner_id != actor.id:
        raise VPCError("You can only export your own household's profiles.")

    # Autocommit — persists immediately, independent of the build outcome.
    request = DataExportRequest.objects.create(
        actor=actor,
        subject_profile=subject_profile,
        status=DataExportRequest.Status.PROCESSING,
    )
    try:
        payload = build_profile_export(subject_profile)
    except Exception as e:
        logger.exception("Export failed for profile %s", subject_profile.id)
        # Autocommit (outside any atomic) — the FAILED record is durable.
        request.status = DataExportRequest.Status.FAILED
        request.save(update_fields=["status"])
        raise VPCError(f"Export failed: {e}") from e

    with transaction.atomic():
        request.payload = payload
        request.status = DataExportRequest.Status.COMPLETED
        request.completed_at = datetime.now(UTC)
        request.save()
        log_audit(
            action=ConsentAuditEntry.Action.DATA_EXPORTED,
            actor=actor,
            subject_profile=subject_profile,
            scope={"export_request_id": str(request.id)},
            ip=ip,
            user_agent=user_agent,
        )
    return request


def _delete_profile_photos(subject_profile: Profile) -> dict[str, Any]:
    """Best-effort removal of a child's images from S3.

    Covers BOTH namespaces that can hold a photograph of this specific child:
      - chore-completion photos on their ChoreInstances (``chores/{household}/…``), and
      - their profile AVATAR (``avatars/{household}/…``) — an uploaded photo of
        the child just like the proof shots, so erasing the profile without it
        would leave an image of a minor in the bucket after a COPPA deletion.

    Legacy full URLs / foreign strings are skipped. Returns a log dict
    ``{"step", "deleted", "failed"}``.

    Never raises: a storage failure must not block the DB erasure (CCPA/GDPR
    right-to-erasure still completes), but every key we could not remove is
    recorded so an orphaned object is auditable, never silent.
    """
    from apps.chores.models import ChoreInstance
    from apps.chores.photo_storage import delete_photo_keys, is_our_photo_key
    from apps.users.avatar_storage import is_our_avatar_key

    keys = [
        value
        for inst in ChoreInstance.objects.filter(assigned_to=subject_profile).only("photos")
        for value in (inst.photos or [])
        if is_our_photo_key(value)
    ]
    if is_our_avatar_key(subject_profile.avatar_url):
        keys.append(subject_profile.avatar_url)

    deleted, failed = delete_photo_keys(keys)
    return {"step": "s3_photo_cleanup", "deleted": deleted, "failed": failed}


def _delete_household_photos(household) -> dict[str, Any]:
    """Best-effort removal of every S3 object the household owns, BEFORE the
    cascade drops the rows that hold the keys.

    Covers all three child-data image namespaces so the full-account erasure
    leaves no orphan in the bucket:
      - chore-completion photos (images of minors) on every profile's
        ChoreInstances (``chores/{household}/…``),
      - reward images (``rewards/{household}/…``), and
      - profile AVATARS for every profile in the household
        (``avatars/{household}/…``) — uploaded photographs of the children.

    Legacy full URLs / foreign strings are skipped. Never raises — a storage
    failure must not block the DB erasure (right-to-erasure still completes),
    but every key we could not remove is recorded so an orphan is auditable,
    never silent. Returns ``{"step", "deleted", "failed"}``.
    """
    from apps.chores.models import ChoreInstance
    from apps.chores.photo_storage import delete_photo_keys, is_our_photo_key
    from apps.rewards.image_storage import REWARD_IMAGE_PREFIX
    from apps.rewards.models import Reward
    from apps.users.avatar_storage import is_our_avatar_key

    # Photos belong to the assignee (a child of this household); key off the
    # assignee so we sweep every image of a minor in the home, matching the
    # per-profile erasure path (which filters by assigned_to).
    keys: list[str] = [
        value
        for inst in ChoreInstance.objects.filter(assigned_to__household=household).only("photos")
        for value in (inst.photos or [])
        if is_our_photo_key(value)
    ]
    keys += [
        reward.image_url
        for reward in Reward.objects.filter(household=household).only("image_url")
        if isinstance(reward.image_url, str) and reward.image_url.startswith(f"{REWARD_IMAGE_PREFIX}/")
    ]
    # Avatars: every profile in the home, not just the children — a parent's
    # avatar is still household PII the erasure must not leave behind.
    keys += [
        profile.avatar_url
        for profile in Profile.objects.filter(household=household).only("avatar_url")
        if is_our_avatar_key(profile.avatar_url)
    ]

    deleted, failed = delete_photo_keys(keys)
    return {"step": "s3_photo_cleanup", "deleted": deleted, "failed": failed}


class AccountBillingError(VPCError):
    """Account deletion was stopped because the Stripe subscription could not
    be cancelled first (sweep S-31). Nothing was deleted; the parent retries."""


@transaction.atomic
def delete_account_data(*, actor, ip: str | None = None, user_agent: str = "") -> DataDeletionRequest:
    """Parent-initiated full deletion of the entire account (User + Household +
    all profiles + all child data).

    Mirrors ``delete_profile_data`` at household scope. Order matters:
      1. Create the FULL_ACCOUNT DataDeletionRequest + DELETION_REQUESTED audit
         (capturing actor_email + household name as text, since the FK targets
         are about to be deleted).
      2. Collect counts + sweep ALL household S3 objects (chore photos + reward
         images) BEFORE the cascade — the rows hold the only key references.
      3. Cascade-delete the owner User (User→Household→Profiles→everything).
      4. Refresh the request (its ``actor`` FK is SET_NULL, so the row SURVIVES
         the cascade) and finalize COMPLETED + DELETION_COMPLETED audit.

    The audit + request rows outlive the cascade because ConsentAuditEntry.actor
    and DataDeletionRequest.actor/subject_profile are all ``on_delete=SET_NULL``
    — the deletion evidence is never erased with the data it records.

    Idempotency: once the User is gone its JWT no longer resolves, so a repeat
    call fails IsAuthenticated (401) before reaching this code — there is no
    double-delete path.
    """
    household = actor.household if hasattr(actor, "household") else None
    if household is None:
        raise VPCError("No household to delete for this account.")

    # Sweep S-31: cancel Stripe billing BEFORE anything is deleted. The cascade
    # below removes our only record of the subscription, and Stripe would keep
    # renewing it. If Stripe refuses, nothing has been written yet and the
    # whole deletion stops so the parent can retry.
    from apps.subscriptions.services import SubscriptionError, cancel_billing_for_deletion

    try:
        billing_step = cancel_billing_for_deletion(household)
    except SubscriptionError as e:
        raise AccountBillingError(str(e)) from e

    request = DataDeletionRequest.objects.create(
        actor=actor,
        subject_profile=None,
        type=DataDeletionRequest.Type.FULL_ACCOUNT,
        status=DataDeletionRequest.Status.PROCESSING,
        subject_profile_name=household.name,
        actor_email=actor.email,
    )

    log_audit(
        action=ConsentAuditEntry.Action.DELETION_REQUESTED,
        actor=actor,
        subject_profile=None,
        scope={
            "deletion_request_id": str(request.id),
            "type": "full_account",
            "household_id": str(household.id),
        },
        ip=ip,
        user_agent=user_agent,
    )

    # Collect deletion counts before the cascade (household-wide).
    from apps.chores.models import ChoreInstance
    from apps.notifications.models import Notification
    from apps.rewards.models import Redemption
    from apps.users.models import Profile as _Profile

    counts = {
        "profiles": _Profile.objects.filter(household=household).count(),
        "chore_instances": ChoreInstance.objects.filter(assigned_to__household=household).count(),
        "redemptions": Redemption.objects.filter(reward__household=household).count(),
        "notifications": Notification.objects.filter(profile__household=household).count(),
    }

    # Sweep every household S3 object (images of minors + reward images) BEFORE
    # the FK cascade drops the rows that hold the keys. Best-effort.
    photo_cleanup = _delete_household_photos(household)

    household_id = household.id
    user_id = actor.id
    # Deleting the owner User cascades User → Household → Profiles → all child
    # data (chores, rewards, allowance, gamification, notifications, export
    # requests). The deletion-evidence rows survive via SET_NULL FKs.
    actor.delete()

    request.refresh_from_db()
    request.deletion_log = [
        {
            "step": "django_cascade_delete",
            "counts": counts,
            "household_id": str(household_id),
            "user_id": str(user_id),
        },
        billing_step,
        photo_cleanup,
    ]
    request.status = DataDeletionRequest.Status.COMPLETED
    request.completed_at = datetime.now(UTC)
    request.save(update_fields=["deletion_log", "status", "completed_at"])

    log_audit(
        action=ConsentAuditEntry.Action.DELETION_COMPLETED,
        actor=None,  # the actor User is gone now
        subject_profile=None,
        scope={
            "deletion_request_id": str(request.id),
            "type": "full_account",
            "household_id": str(household_id),
            "user_id": str(user_id),
            "counts": counts,
            "photo_cleanup": {
                "deleted": len(photo_cleanup["deleted"]),
                "failed": photo_cleanup["failed"],
            },
        },
        ip=ip,
        user_agent=user_agent,
    )
    return request


def _deactivate_solely_assigned_chores(profile: Profile) -> dict:
    """Deactivate chores that would be stranded by deleting ``profile``.

    ``ChoreAssignment.profile`` and ``ChoreInstance.assigned_to`` are both
    ``on_delete=CASCADE``, so the deletion itself removes the child's rows —
    but a chore assigned ONLY to this child would survive as an active,
    zero-assignment row that can never generate again (the generator iterates
    assignments): listed in the Chores screen, permanently off-calendar, no
    signal (TESTEMAIL3_ASSIGNEE_BUG_RECON — live on testemail2). Deactivating
    it here, inside the caller's transaction, surfaces it as Paused +
    "Needs Assignment" in the admin list where the parent can reassign,
    resume, or delete it deliberately — never a silent reassign to an
    unchosen member. Multi-assigned chores are untouched (the CASCADE alone
    removes this child's rows; remaining assignees keep generating).

    Also sweeps still-pending FUTURE instances of the deactivated chores that
    belong to OTHER profiles (rows whose assignment was removed earlier):
    nobody can meaningfully complete them on a deactivated chore. Terminal
    history stays; the child's own instances CASCADE with her.
    """
    from django.db.models import Count, Q

    from apps.chores.models import Chore, ChoreAssignment, ChoreInstance

    # Two steps on purpose: filtering AND annotating across the same
    # multi-valued `assignments` relation would reuse one join, making the
    # "other assignees" count run inside the child-restricted rows (always
    # 0 — deactivating multi-assigned chores too). The id subquery keeps
    # the annotation's join unfiltered.
    child_chore_ids = ChoreAssignment.objects.filter(profile=profile).values_list("chore_id", flat=True)
    solely = (
        Chore.objects.filter(is_active=True, id__in=child_chore_ids)
        .annotate(other_assignees=Count("assignments", filter=~Q(assignments__profile=profile)))
        .filter(other_assignees=0)
    )
    deactivated = [(str(c.id), c.name) for c in solely]
    ids = [chore_id for chore_id, _ in deactivated]
    Chore.objects.filter(id__in=ids).update(is_active=False)
    swept, _ = (
        ChoreInstance.objects.filter(
            chore_id__in=ids,
            due_date__gte=datetime.now(UTC).date(),
            status__in=[ChoreInstance.Status.UPCOMING, ChoreInstance.Status.INCOMPLETE],
        )
        .exclude(assigned_to=profile)
        .delete()
    )
    return {
        "step": "chore_cleanup",
        "chores_deactivated": ids,
        "chore_names": [name for _, name in deactivated],
        "future_instances_removed": swept,
    }


@transaction.atomic
def delete_profile_data(
    *, actor, subject_profile: Profile, ip: str | None = None, user_agent: str = ""
) -> DataDeletionRequest:
    """Parent-initiated full deletion of a child profile.

    Captures identifiers for audit log before the cascade delete runs.
    """
    if subject_profile.household.owner_id != actor.id:
        raise VPCError("You can only delete your own household's profiles.")

    # Don't allow deletion of the last admin profile
    if subject_profile.role == Profile.Role.ADMIN:
        remaining_admins = (
            Profile.objects.filter(
                household=subject_profile.household,
                role=Profile.Role.ADMIN,
            )
            .exclude(pk=subject_profile.pk)
            .count()
        )
        if remaining_admins == 0:
            raise VPCError("Cannot delete the last admin profile.")

    request = DataDeletionRequest.objects.create(
        actor=actor,
        subject_profile=subject_profile,
        type=DataDeletionRequest.Type.CHILD,
        status=DataDeletionRequest.Status.PROCESSING,
        subject_profile_name=subject_profile.name,
        actor_email=actor.email,
    )

    log_audit(
        action=ConsentAuditEntry.Action.DELETION_REQUESTED,
        actor=actor,
        subject_profile=subject_profile,
        scope={"deletion_request_id": str(request.id)},
        ip=ip,
        user_agent=user_agent,
    )

    # Collect deletion counts before cascade
    from apps.chores.models import ChoreInstance
    from apps.notifications.models import Notification
    from apps.rewards.models import Redemption

    counts = {
        "chore_instances": ChoreInstance.objects.filter(assigned_to=subject_profile).count(),
        "redemptions": Redemption.objects.filter(profile=subject_profile).count(),
        "notifications": Notification.objects.filter(profile=subject_profile).count(),
    }

    # Purge the child's chore-completion photos (images of minors) from S3
    # BEFORE the FK cascade drops the rows that hold the keys. Best-effort:
    # a storage failure is recorded, not raised, so erasure still completes.
    photo_cleanup = _delete_profile_photos(subject_profile)

    # Deactivate chores that would otherwise strand (solely assigned to this
    # child) BEFORE the cascade removes the assignment rows needed to
    # identify them. Same transaction — a failed deletion rolls this back.
    chore_cleanup = _deactivate_solely_assigned_chores(subject_profile)

    subject_profile_id = subject_profile.id
    subject_profile.delete()

    # After cascade, refresh the request from DB to drop the stale FK reference.
    request.refresh_from_db()
    request.deletion_log = [
        {"step": "django_cascade_delete", "counts": counts, "profile_id": str(subject_profile_id)},
        photo_cleanup,
        chore_cleanup,
    ]
    request.status = DataDeletionRequest.Status.COMPLETED
    request.completed_at = datetime.now(UTC)
    request.save(update_fields=["deletion_log", "status", "completed_at"])

    log_audit(
        action=ConsentAuditEntry.Action.DELETION_COMPLETED,
        actor=actor,
        subject_profile=None,  # profile is gone now
        scope={
            "deletion_request_id": str(request.id),
            "profile_id": str(subject_profile_id),
            "counts": counts,
            "photo_cleanup": {
                "deleted": len(photo_cleanup["deleted"]),
                "failed": photo_cleanup["failed"],
            },
            "chores_deactivated": len(chore_cleanup["chores_deactivated"]),
        },
        ip=ip,
        user_agent=user_agent,
    )
    return request
