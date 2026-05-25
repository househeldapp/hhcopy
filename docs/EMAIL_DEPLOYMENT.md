# Email Deployment (Resend / SMTP)

How transactional email is configured for the HouseHeld backend, the
env vars Heroku needs, and the procedure for swapping the sender domain
once `househeld.app` is verified in Resend.

## Architecture

Django's standard `EmailBackend` over SMTP, pointing at Resend. No
custom backend, no `resend` Python SDK — everything goes through
`django.core.mail.send_mail` / `EmailMultiAlternatives`. Templates
live in `backend/templates/emails/`.

See `backend/apps/notifications/email.py` for the multipart helper
used by the three webhook-driven emails (trial ending, payment
receipt, COPPA consent). Password reset uses Django's built-in
`PasswordResetView` directly, pointing at `templates/emails/password_reset.{html,txt}`.

## Heroku env vars (required)

Set these on `househeld-prod-api` before the first deploy that needs
to send mail:

```
heroku config:set RESEND_API_KEY=re_xxxxxxxxxxxxxxxxxxxxxxxx --app househeld-prod-api
heroku config:set DEFAULT_FROM_EMAIL=onboarding@resend.dev --app househeld-prod-api
```

That's it. Defaults from `config/settings/prod.py` take care of the
rest:

| Setting | Default | Override env var |
|---|---|---|
| `EMAIL_HOST` | `smtp.resend.com` | `EMAIL_HOST` |
| `EMAIL_PORT` | `465` | `EMAIL_PORT` |
| `EMAIL_USE_SSL` | `True` | `EMAIL_USE_SSL` |
| `EMAIL_USE_TLS` | `False` | `EMAIL_USE_TLS` |
| `EMAIL_HOST_USER` | `resend` (literal) | `EMAIL_HOST_USER` |
| `EMAIL_HOST_PASSWORD` | `$RESEND_API_KEY` (preferred) | `EMAIL_HOST_PASSWORD` |

`SUPPORT_EMAIL` and `PRIVACY_EMAIL` are also overridable but already
have sensible defaults in `base.py` (`support@househeld.app`,
`privacy@househeld.app`).

## Sender domain swap procedure

The temporary sender `onboarding@resend.dev` works out of the box
(Resend's verified test domain) but looks unprofessional. To swap to
`noreply@househeld.app`:

1. **Bryson:** add DNS records that Resend provides for `househeld.app`
   (SPF + DKIM + DMARC). Go to https://resend.com/domains, click the
   domain, follow the verification UI. Records typically propagate in
   30 minutes to 24 hours; Resend will show "Verified" in green when
   ready.
2. **Verify deliverability:** send a test email from the Resend
   dashboard to a Gmail / iCloud / Outlook account, confirm it lands
   in inbox (not spam) and the from-address shows `noreply@househeld.app`.
3. **Swap the env var:**
   ```
   heroku config:set DEFAULT_FROM_EMAIL=noreply@househeld.app --app househeld-prod-api
   ```
   Heroku will restart the dyno automatically (~30 sec).
4. **Smoke:** trigger one email of each type (see "Testing" section
   below) and confirm the new sender lands in inbox at a Gmail address.

No code change required — the sender is read from `DEFAULT_FROM_EMAIL`
at request time.

## What gets sent + when

| Email | Trigger | Code path | Recipient(s) |
|---|---|---|---|
| **Password reset** | User hits `/accounts/password_reset/` and submits their email | `django.contrib.auth.views.PasswordResetView` (templates `emails/password_reset.{html,txt,subject.txt}`) | Submitting user |
| **Trial ending** | Stripe sends `customer.subscription.trial_will_end` webhook (3 days before trial end) | `apps/subscriptions/services.py::_notify_trial_will_end` | Household owner |
| **Payment receipt** | Stripe sends `invoice.paid` webhook | `apps/subscriptions/services.py::_email_payment_receipt` | Household owner |
| **COPPA consent** | `Profile.coppa_consent_given` flips False → True (or new Profile created with consent=True) | `apps/compliance/signals.py::email_coppa_consent_confirmation` | Household owner (parent), BCC `PRIVACY_EMAIL` |

The master-PIN reset email at `apps/users/views.py:237` was already
wired (with `fail_silently=True`); it'll start delivering as soon as
`RESEND_API_KEY` is set — no code change.

## Testing

### Local dev

`config/settings/dev.py` keeps the console backend. Every email gets
dumped to stdout when you `runserver`; you never accidentally send
real mail in dev.

### Prod smoke (after setting the env vars)

1. **Password reset**
   - In the mobile app or curl: POST to `/accounts/password_reset/`
     with the user's email
   - Check inbox for "Reset your HouseHeld password"
   - Click the link → web form opens → set new password → log in to
     the app

2. **Trial ending**
   - From a machine with the Stripe CLI authed against the same
     account as the prod backend:
     ```
     STRIPE_API_KEY=$(heroku config:get STRIPE_SECRET_KEY --app househeld-prod-api) \
     stripe trigger customer.subscription.trial_will_end --api-key "$STRIPE_API_KEY"
     ```
   - Webhook fires; check the household owner's inbox

3. **Payment receipt**
   - Same Stripe CLI pattern, but trigger `invoice.payment_succeeded`
     (Stripe's trigger name) — the backend handler listens for
     `invoice.paid` which Stripe sends as a synonym

4. **COPPA consent**
   - Create a new household via the onboarding flow with kid profiles
     and consent checkboxes ticked, OR
   - In Django shell: `Profile.objects.filter(pk=<id>).update(coppa_consent_given=True)` — wait, that bypasses signals. Use `.save()`:
     ```
     p = Profile.objects.get(pk=<id>)
     p.coppa_consent_given = True
     p.save()
     ```
   - Check parent's inbox + privacy@ inbox for the audit BCC

### Deliverability checks

Spot-check that the four email types land in the **inbox**, not spam,
on the three mailbox providers your users will use:

- Gmail
- iCloud
- Outlook/Hotmail

If anything lands in spam:
- Verify `DEFAULT_FROM_EMAIL` matches a domain that's actually verified
  in Resend (SPF + DKIM + DMARC all green)
- Check Resend's "Logs" tab on https://resend.com/logs for the
  delivery status
- DMARC alignment matters — the from-address domain must match the
  signing domain. `onboarding@resend.dev` aligns by definition;
  `noreply@househeld.app` only aligns once Bryson finishes verification

## Operational notes

- **`fail_silently=False`** is what the helper uses, but failures are
  caught at the helper level and only logged + sent to Sentry — never
  propagated to the caller. Stripe webhook handlers stay successful
  even if Resend hiccups; the OS reliable-delivery story is "Stripe
  retries the webhook + we re-email on retry, deduped at the
  notification model".
- **Reply-to** defaults to `SUPPORT_EMAIL` (currently `support@househeld.app`).
  Users replying to any transactional email get their message routed
  there. Update via `heroku config:set SUPPORT_EMAIL=...` if needed.
- **COPPA audit BCC** uses `PRIVACY_EMAIL` (currently `privacy@househeld.app`).
  This is the regulatory paper trail — every COPPA consent grant
  generates an email both to the parent (visible) and to the audit
  address (BCC). If audit needs to live in a different mailbox, swap
  via `heroku config:set PRIVACY_EMAIL=...`.

## Future work (out of Sprint D scope)

- **Welcome email on signup** — deferred. Add when we have a clear
  CTA + onboarding tip-of-the-day content. Wire from
  `apps/onboarding/serializers.py` after `signup_and_claim`.
- **Dunning email** on `invoice.payment_failed` — wire similar to
  receipt; needs copy + retry-grace-period decisions.
- **Refund confirmation** on `charge.refunded` — same pattern.
- **DMARC report monitoring** — once `househeld.app` is verified,
  enroll in a DMARC reporting service to catch sender-domain abuse.
- **Email open / click tracking** — Resend supports this via tags;
  decide whether the marketing/product value is worth the PII
  trade-off before enabling.
