"""Cross-cutting compliance signals.

Handles:
- Auto-stamping `coppa_consent_date` when `coppa_consent_given` flips to True
  (pre_save, plugs the UI-sets-bool-without-timestamp bug).
- Sending a COPPA consent confirmation email to the parent (post_save,
  Sprint D). The email also BCCs the PRIVACY_EMAIL address as an
  immutable compliance audit trail.
"""

from __future__ import annotations

from django.conf import settings
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver
from django.utils import timezone

from apps.users.models import Profile

# Sentinel attribute used to pass the "consent just transitioned True"
# signal from pre_save to post_save without re-querying the DB. Setting
# it on the instance keeps the state lookup cost at zero.
_CONSENT_JUST_GRANTED_ATTR = "_coppa_consent_just_granted"


@receiver(pre_save, sender=Profile)
def stamp_coppa_consent_date(sender, instance: Profile, **kwargs) -> None:
    if not instance.coppa_consent_given:
        # If consent is withdrawn, clear the timestamp.
        if instance.coppa_consent_date is not None and not instance._state.adding:
            # Only clear if the stored value was True (ie. actually revoking).
            try:
                prev = sender.objects.get(pk=instance.pk)
            except sender.DoesNotExist:
                return
            if prev.coppa_consent_given and not instance.coppa_consent_given:
                instance.coppa_consent_date = None
        return

    # Consent is True. Detect whether this is the moment of grant — either
    # a new Profile being created with consent=True, or an existing Profile
    # whose stored consent was False and is now flipping True. The
    # transition flag is consumed by the post_save email signal below.
    was_consenting_before = False
    if not instance._state.adding:
        try:
            prev = sender.objects.get(pk=instance.pk)
            was_consenting_before = prev.coppa_consent_given
        except sender.DoesNotExist:
            pass
    setattr(instance, _CONSENT_JUST_GRANTED_ATTR, not was_consenting_before)

    # Stamp the date if missing.
    if instance.coppa_consent_date is None:
        instance.coppa_consent_date = timezone.now()


@receiver(post_save, sender=Profile)
def email_coppa_consent_confirmation(sender, instance: Profile, **kwargs) -> None:
    """Send COPPA consent confirmation email when the flag flips True.

    Trigger only on the False -> True transition (or a new Profile created
    with consent=True), never on subsequent saves where consent stays True.
    The pre_save signal sets _coppa_consent_just_granted on the instance;
    if it's not present or False, this signal is a no-op.

    Email goes to the household owner (the parent). BCC's PRIVACY_EMAIL
    as a compliance audit address. Failures are caught inside the helper
    — never raises, never blocks the save.
    """
    if not getattr(instance, _CONSENT_JUST_GRANTED_ATTR, False):
        return
    if not instance.coppa_consent_given:
        return

    # Lazy import to avoid an import-time cycle with notifications app.
    from apps.notifications.email import send_branded_email

    household = instance.household
    if household is None:
        return
    parent = household.owner
    parent_email = (getattr(parent, "email", "") or "").strip()
    if not parent_email:
        return

    consent_dt = instance.coppa_consent_date or timezone.now()
    send_branded_email(
        subject="HouseHeld — parental consent recorded",
        recipient_list=[parent_email],
        bcc=[settings.PRIVACY_EMAIL] if getattr(settings, "PRIVACY_EMAIL", "") else None,
        template_base="emails/coppa_consent",
        context={
            "parent_name": (getattr(parent, "first_name", "") or "").strip(),
            "child_name": (instance.name or "").strip() or "your child",
            "consent_date": consent_dt.strftime("%B %-d, %Y"),
            "household_name": (household.name or "").strip() or "your household",
        },
    )
