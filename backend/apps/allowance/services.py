from __future__ import annotations

import hashlib
from calendar import monthrange
from datetime import UTC, date, datetime, timedelta

from django.db import IntegrityError, transaction
from django.db.models import F

from apps.notifications.models import Notification
from apps.notifications.services import notify
from apps.scheduling.recurrence import matches_custom_rules, matches_monthly_days
from apps.users.models import Profile

from .models import AllowanceConfig, AllowancePayment, PointTransaction

# How far ahead to scan for the next matching payout date. 400 days covers
# every monthly/custom cadence (incl. "last weekday") with margin; a config
# that can never match (e.g. CUSTOM with empty rules) returns None rather than
# looping forever.
_HORIZON_DAYS = 400


def compute_next_payment_date(config: AllowanceConfig, *, after: date | None = None) -> date | None:
    """The next scheduled allowance payout date strictly after ``after``
    (default: today, UTC).

    Honors the configured cadence:
      - DAILY    -> the next calendar day
      - WEEKLY   -> next date whose weekday == config.day_of_week
                    (**Python Mon=0** via date.weekday() — deliberately NOT the
                    JS Sun=0 convention used for custom_rules; see the landmine
                    note in apps.scheduling.recurrence.js_weekday)
      - MONTHLY  -> next date in monthly_days (falls back to legacy day_of_month)
      - CUSTOM   -> next date matching any custom_rule (ordinal 1..5 | -1 + dayOfWeek)
      - DISABLED -> None

    Returns None when disabled or nothing matches within the horizon. Pure
    function over config fields + the shared recurrence evaluators — no
    persistence, safe to call from the serializer on every read.

    Bryson #7 skip: an active ``skip_next_until`` (a period-end date set by
    pay-now's skip_next) floors the scan — the returned date is strictly
    after it, i.e. in the FOLLOWING period. A skip_next_until at or before
    ``after`` has passed and is ignored (a skip never suppresses more than
    its own period).
    """
    if config.period == AllowanceConfig.Period.DISABLED:
        return None

    start = after or datetime.now(UTC).date()
    if config.skip_next_until and config.skip_next_until > start:
        start = config.skip_next_until
    # MONTHLY prefers the multi-select list; fall back to the legacy single day.
    monthly_days = config.monthly_days or ([config.day_of_month] if config.day_of_month else [])

    for offset in range(1, _HORIZON_DAYS + 1):
        target = start + timedelta(days=offset)
        if config.period == AllowanceConfig.Period.DAILY:
            return target
        if config.period == AllowanceConfig.Period.WEEKLY and target.weekday() == int(config.day_of_week or 0):
            return target
        if config.period == AllowanceConfig.Period.MONTHLY and matches_monthly_days(target, monthly_days):
            return target
        if config.period == AllowanceConfig.Period.CUSTOM and matches_custom_rules(target, config.custom_rules):
            return target
    return None


def skip_period_end(config: AllowanceConfig, payment_date: date) -> date | None:
    """End of the period CONTAINING ``payment_date`` — the Bryson #7 skip
    boundary. Storing the period END (not the payment date) is what makes
    "advance to the next date NOT in the current period" hold for monthly
    multi-day: skipping the 1st with days=[1, 15] must land on NEXT month's
    1st, never this month's 15th.

    Day-math stays in allowance's **Python Mon=0** world (date.weekday());
    this deliberately does NOT route through scheduling/recurrence.py's
    js_weekday() — see the landmine note on compute_next_payment_date.

      - DAILY   -> the payment date itself (the period is that day)
      - WEEKLY  -> end of the ISO week containing payment_date (Sunday,
                   weekday()==6)
      - MONTHLY -> last day of the calendar month containing payment_date
      - CUSTOM/DISABLED -> None (no clean period boundary; skip is
                   unsupported and gated out at the endpoint + client)
    """
    if config.period == AllowanceConfig.Period.DAILY:
        return payment_date
    if config.period == AllowanceConfig.Period.WEEKLY:
        return payment_date + timedelta(days=6 - payment_date.weekday())
    if config.period == AllowanceConfig.Period.MONTHLY:
        return payment_date.replace(day=monthrange(payment_date.year, payment_date.month)[1])
    return None


# Bryson copy overhaul: maps the household allowance cadence to the phrase
# used in the "Allowance Paid" notification body.
_ALLOWANCE_PERIOD_WORD: dict[str, str] = {
    AllowanceConfig.Period.DAILY: "today",
    AllowanceConfig.Period.WEEKLY: "this week",
    AllowanceConfig.Period.MONTHLY: "this month",
}


def credit_allowance_payment(payment: AllowancePayment, idempotency_key: str) -> None:
    """Credit a PAID AllowancePayment: balance + ledger entry + notification.

    Shared by the per-id ``pay`` action, the multi-user ``pay_now`` action and
    the scheduled auto-payout (sweep D-2) so
    the money path is identical — one credit implementation, one set of
    integrity guards (atomic F() balance update + the unique idempotency_key on
    PointTransaction). The caller owns the row/idempotency guard and must have
    set the payment to PAID (and saved it) before calling.
    """
    profile = payment.profile
    # Atomic credit so concurrent allowance pays for the same profile don't lose
    # increments.
    Profile.objects.filter(pk=profile.pk).update(points_balance=F("points_balance") + payment.amount)
    PointTransaction.objects.create(
        profile=profile,
        type=PointTransaction.Type.ALLOWANCE_PAID,
        description=payment.period_label or "Allowance payout",
        amount=payment.amount,
        reference_id=payment.id,
        idempotency_key=idempotency_key,
    )
    # Bryson copy overhaul: period phrasing keyed off the household's allowance
    # cadence (daily -> today, weekly -> this week, monthly -> this month).
    # Custom/disabled/missing config falls back to no period clause.
    config = AllowanceConfig.objects.filter(household=profile.household).first()
    period_word = _ALLOWANCE_PERIOD_WORD.get(config.period if config else "", "")
    if period_word:
        paid_body = f"You received {payment.amount} pts for allowance {period_word}."
    else:
        paid_body = f"You received {payment.amount} pts for allowance."
    notify(
        profile,
        type=Notification.Type.ALLOWANCE_PAID,
        title="Allowance Paid",
        body=paid_body,
        data={
            "payment_id": str(payment.id),
            "amount_points": payment.amount,
        },
        dedupe_key=f"allowance_payment:{payment.id}:paid",
    )


# Sweep D-2: a job that has been down for a while catches up on missed
# dates, but never more than this many per household per run (a weekly
# schedule's whole quarter; a daily one's month). Anything older than the
# window would be a bug elsewhere, not allowance owed.
_MAX_CATCH_UP_DATES = 31


def due_auto_payout_dates(config: AllowanceConfig, today: date) -> list[date]:
    """Scheduled payout dates owed by the job: on or after
    ``auto_payout_since`` and on or before ``today`` (the household's local
    date), oldest first.

    Walks the same ``compute_next_payment_date`` the app shows as "Next
    Payment" — Python Mon=0 weekdays and the skip-next floor included — so
    the job pays exactly the dates the parent was shown. Never before
    auto-payout was switched on.
    """
    since = config.auto_payout_since
    if not config.auto_payout or since is None or config.period == AllowanceConfig.Period.DISABLED:
        return []
    dates: list[date] = []
    cursor = since - timedelta(days=1)  # compute_next_payment_date is strictly-after
    while len(dates) < _MAX_CATCH_UP_DATES:
        nxt = compute_next_payment_date(config, after=cursor)
        if nxt is None or nxt > today:
            break
        dates.append(nxt)
        cursor = nxt
    return dates


def pay_scheduled_allowance(config: AllowanceConfig, today: date, *, now: datetime) -> int:
    """Record and credit every scheduled payout owed to this household.

    Idempotent: one AllowancePayment per kid per scheduled date, guaranteed by
    the ``unique_scheduled_allowance_payment_per_profile_date`` constraint —
    a duplicate is refused by the database and skipped. A kid is paid only for
    dates on or after the day their profile was created. Points only: no
    real money moves (allowance is a points credit, as for Pay Now).
    Returns the number of payments created.
    """
    amounts = config.per_user_amounts or {}
    if not amounts:
        return 0
    profiles = {str(p.id): p for p in Profile.objects.filter(household_id=config.household_id, id__in=list(amounts))}
    created = 0
    for scheduled in due_auto_payout_dates(config, today):
        for profile_id, raw_amount in amounts.items():
            profile = profiles.get(profile_id)
            amount = int(raw_amount or 0)
            if profile is None or amount <= 0 or profile.created_at.date() > scheduled:
                continue
            idem = hashlib.sha256(f"auto-payout:{profile_id}:{scheduled.isoformat()}".encode()).hexdigest()
            try:
                with transaction.atomic():
                    payment = AllowancePayment.objects.create(
                        profile=profile,
                        amount=amount,
                        status=AllowancePayment.Status.PAID,
                        period_label=f"Allowance for {scheduled:%b} {scheduled.day}",
                        processed_at=now,
                        idempotency_key=idem,
                        scheduled_for=scheduled,
                    )
                    credit_allowance_payment(payment, idem)
            except IntegrityError:
                continue  # already paid for this date (a re-run or a racing run)
            created += 1
    if created:
        config.last_payment_date = now
        config.save(update_fields=["last_payment_date"])
    return created
