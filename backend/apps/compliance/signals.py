"""Cross-cutting compliance signals.

Currently handles: auto-stamping `coppa_consent_date` when a Profile's
`coppa_consent_given` flips to True (plugs the bug where the UI would set the
bool without the timestamp).
"""

from __future__ import annotations

from django.db.models.signals import pre_save
from django.dispatch import receiver
from django.utils import timezone

from apps.users.models import Profile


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

    # Consent is True. Stamp the date if missing.
    if instance.coppa_consent_date is None:
        instance.coppa_consent_date = timezone.now()
