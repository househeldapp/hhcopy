# Notification Inventory

Complete inventory of every user-facing notification HouseHeld sends today, with verbatim copy.
Generated 2026-06-12 from the current `develop` (= `main` post-release `79a6e94`).

> **⚠️ Partially stale — predates the Phase-2 time-based jobs.** This snapshot was taken before
> `send_daily_checkin`, `sweep_overdue_chores`, `send_due_rewards` and (2026-08-27)
> `sweep_missed_yesterday` shipped. The two sections at the end of this file have been corrected
> for those; the rest of the document has **not** been re-verified against current `develop`.
> Treat the scheduled-job entries as authoritative only where noted.

**How the channels work:**

- **Push + In-app are the same message.** Every `notify()` call writes one in-app Notification row
  (shown in the app's notification list) **and** sends the identical title/body as an Expo push
  (`apps/notifications/push.py:71-72`). So each trigger below labeled "Push + In-app" is one copy
  string delivered on both channels.
- **Email** goes out via Resend SMTP (prod) using branded HTML+text templates. The plain-text
  body is reproduced verbatim below; the HTML version carries the same copy with branding.
- A recipient with notifications disabled (`Profile.notifications_enabled = false`) receives
  nothing — the notification is dropped at creation, not just the push.
- Placeholders are shown exactly as they appear in code (`{...}` = Python f-string expression,
  `{{ ... }}` = Django template variable).

---

## Kid notifications (Push + In-app)

Recipient is the kid profile the event belongs to (assignee / redeemer / payee). If a parent is
assigned a chore or redeems a reward, they receive these too — recipient is role-agnostic,
"kid" is the typical case.

### Chore approved (parent approves a completed chore)
- **Channel:** Push + In-app
- **Title:** `Chore Approved!`
- **Body:** `You earned {instance.xp_awarded} pts for {instance.chore.name}`
- Source: `backend/apps/chores/views.py:716`

### Badge earned (approval pushed a chore past a badge tier)
- **Channel:** Push + In-app
- **Title:** `New Badge!`
- **Body:** `You earned a tier {summary['tier_reached']} badge on {instance.chore.name}`
- Source: `backend/apps/chores/views.py:725`
- Note: fires only on the **parent-approval** path. A self-completed no-approval chore that
  crosses a badge tier or level does not push (the UI shows it on next load).

### Level up (approval pushed total XP past a level threshold)
- **Channel:** Push + In-app
- **Title:** `Level Up!`
- **Body:** `You reached level {summary['new_level']}`
- Source: `backend/apps/chores/views.py:733`
- Note: same approval-path-only caveat as Badge earned.

### Chore rejected (parent rejects a completed chore)
- **Channel:** Push + In-app
- **Title:** `Chore Needs Redo`
- **Body:** the parent's rejection feedback verbatim if provided, otherwise
  `{instance.chore.name} was rejected`
- Source: `backend/apps/chores/views.py:857`

### On-request chore assigned (parent sends a request to the kid)
- **Channel:** Push + In-app
- **Title:** `New Chore Request`
- **Body:** `You've been asked to do: {chore.name}`
- Source: `backend/apps/chores/views.py:276`

### Kid's chore request accepted (parent accepts a kid-initiated request)
- **Channel:** Push + In-app
- **Title:** `Request Accepted`
- **Body:** `You can now do: {instance.chore.name}`
- Source: `backend/apps/chores/views.py:812`

### Kid's chore request declined (parent declines a kid-initiated request)
- **Channel:** Push + In-app
- **Title:** `Request Declined`
- **Body:** the parent's decline feedback verbatim if provided, otherwise
  `Your request for '{chore_name}' was declined`
- Source: `backend/apps/chores/views.py:831`

### Reward approved (parent approves a redemption)
- **Channel:** Push + In-app
- **Title:** `Reward Approved!`
- **Body:** `Your {redemption.reward.name} is ready.`
- Source: `backend/apps/rewards/views.py:215`

### Reward denied (parent denies a redemption; points refunded)
- **Channel:** Push + In-app
- **Title:** `Reward Denied`
- **Body:** `Your request for {redemption.reward.name} was denied{reason_suffix}.`
  — where `{reason_suffix}` is ` — {denial_reason}` if the parent typed a reason, else empty.
- Source: `backend/apps/rewards/views.py:253`

### Allowance paid (parent approves an allowance payment)
- **Channel:** Push + In-app
- **Title:** `Allowance Paid!`
- **Body:** `You received {payment.amount} pts{period_suffix}.`
  — where `{period_suffix}` is ` for {payment.period_label}` when a period label exists, else empty.
- Source: `backend/apps/allowance/views.py:118`

### Allowance declined (parent declines an allowance payment)
- **Channel:** Push + In-app
- **Title:** `Allowance Declined`
- **Body:** `Your allowance payment was declined. Contact your parent.`
- Source: `backend/apps/allowance/views.py:148`

---

## Parent notifications (Push + In-app)

`notify_admins()` fans these out to **every active admin profile** in the household.

### Chore awaiting approval (kid completes an approval-required chore)
- **Channel:** Push + In-app
- **Title:** `Chore Awaiting Approval`
- **Body:** `{instance.assigned_to.name} completed '{instance.chore.name}'`
- Source: `backend/apps/chores/views.py:532`

### Missed chores caught up (catch-up / bulk-complete summary)
- **Channel:** Push + In-app
- **Title:** `Missed Chores Caught Up`
- **Body:** `{', '.join(kid_names)} caught up {len(instances)} missed: {', '.join(chore_names)}`
- Source: `backend/apps/chores/views.py:609`
- Note: deliberately ONE summary notification per catch-up; the per-instance "Chore Awaiting
  Approval" fan-out is suppressed for instances routed to the approval queue by a catch-up.

### Kid requests an on-request chore
- **Channel:** Push + In-app
- **Title:** `New Chore Request`
- **Body:** `{profile.name} wants to do: {chore.name}`
- Source: `backend/apps/chores/views.py:337`

### Reward redemption awaiting approval (kid redeems an approval-required reward)
- **Channel:** Push + In-app
- **Title:** `Reward Request`
- **Body:** `{profile.name} requested {reward.name}`
- Source: `backend/apps/rewards/views.py:186`
- Note: the kid's optional comment (new) is **not** included in this notification copy — it
  appears on the approval card in the app.

### Trial ending (Stripe `customer.subscription.trial_will_end`, ~3 days out)
- **Channel:** Push + In-app (email also sent — see Email section)
- **Title:** `Trial Ends In 3 Days`
- **Body:** `Your trial wraps up soon — manage your subscription in Settings.`
- Source: `backend/apps/subscriptions/services.py:353`

### On-request chore reminder — ⚠️ built but NOT ACTIVE
- **Channel:** Push + In-app (would be)
- **Title:** `On-Request Chore Available`
- **Body:** `{chore.name} is ready to be requested.`
- Source: `backend/apps/notifications/services.py:127`
- Status: the cadence logic (`create_on_request_reminders()`, driven by each on-request chore's
  reminder interval — daily/weekly/biweekly/monthly) exists but **no scheduler invokes it yet**.
  Nobody receives this today.

---

## Email (Resend, to the household owner's account email)

### Trial ending (Stripe `trial_will_end`)
- **Channel:** Email
- **Recipient:** household owner (parent)
- **Subject:** `Your HouseHeld trial ends in {days_remaining} days`
- **Body (plain-text version, verbatim):**

  ```
  Your HouseHeld trial ends in {{ days_remaining }} days

  Hi {{ admin_name|default:"there" }},

  Your HouseHeld trial wraps up on {{ trial_end_date }}. After that, your subscription will renew at $7.99/month on the card on file.

  Nothing to do if you'd like to keep going — your subscription renews automatically and chores keep working. To cancel or change your plan, open HouseHeld and visit subscription settings:

  {{ manage_url }}

  Cancel anytime before {{ trial_end_date }} to avoid being charged.

  Questions? Contact {{ support_email }}.

  — HouseHeld
  ```
- Source: `backend/apps/subscriptions/services.py:373`, `backend/templates/emails/trial_ending.txt`

### Payment receipt (Stripe `invoice.paid`)
- **Channel:** Email
- **Recipient:** household owner (parent)
- **Subject:** `HouseHeld — payment receipt`
- **Body (plain-text version, verbatim):**

  ```
  HouseHeld payment receipt

  Hi {{ admin_name|default:"there" }},

  Thanks for your payment. Here's your receipt:

    Amount:      ${{ amount_dollars }}
    Date:        {{ paid_at }}
    Invoice:     {{ invoice_number }}
    Description: {{ description }}

  View full invoice: {{ hosted_invoice_url }}

  Your subscription continues as normal — no action needed.

  Questions? Contact {{ support_email }}.

  — HouseHeld
  ```
  (the "View full invoice" line only renders when Stripe provides a hosted invoice URL)
- Source: `backend/apps/subscriptions/services.py:406`, `backend/templates/emails/payment_receipt.txt`

### COPPA parental consent recorded
- **Channel:** Email (BCC to the privacy/compliance address)
- **Recipient:** household owner (parent)
- **Subject:** `HouseHeld — parental consent recorded`
- **Body (plain-text version, verbatim):**

  ```
  HouseHeld — parental consent recorded

  Hi {{ parent_name|default:"there" }},

  This confirms that you provided verifiable parental consent under the Children's Online Privacy Protection Act (COPPA, 15 U.S.C. § 6501–6506) for the following child's profile on HouseHeld:

    Child's profile: {{ child_name }}
    Date of consent: {{ consent_date }}
    Household:       {{ household_name }}

  You can review or withdraw this consent at any time in HouseHeld → Settings → Privacy. Withdrawing consent removes the child's profile.

  This message is also archived for compliance purposes at {{ privacy_email }}.

  Questions? Contact {{ support_email }}.

  — HouseHeld
  ```
- Source: `backend/apps/compliance/signals.py:88`, `backend/templates/emails/coppa_consent.txt`

### Password reset
- **Channel:** Email
- **Recipient:** the account email that requested the reset
- **Subject:** `Reset your HouseHeld password`
- **Body (plain-text version, verbatim):**

  ```
  Reset your HouseHeld password

  Hi {{ user.email }},

  We received a request to reset your HouseHeld password. Open the link below to choose a new one. It's valid for 24 hours.

  {reset link}

  Didn't request this? You can safely ignore this email — your password won't change.

  Questions? Contact {{ support_email }}.

  — HouseHeld
  ```
  (the "Hi" line omits the email when unavailable; `{reset link}` is the generated
  password-reset-confirm URL)
- Source: `backend/config/urls.py:29-34` (Django `PasswordResetView`),
  `backend/templates/emails/password_reset.txt`, `password_reset_subject.txt`

---

## Defined but never sent (no trigger exists)

These notification types exist in the enum (`backend/apps/notifications/models.py:32`) but no
code path sends them today:

| Type | Label |
|------|-------|
| `CHORE_ASSIGNED` | Chore Assigned |
| `CUSTOM_ALERT` | Custom Alert |

~~`DAILY_OVERVIEW`~~ — **corrected 2026-08-27.** Sent by `send_daily_checkin` (title "Daily
Check-In") since the Phase-2 jobs shipped; prod holds 3,063 such rows.

## Events that are silent today (no notification of any kind)

For completeness — things Bryson might expect a notification for that currently send nothing:

- **Reward marked delivered** (new scheduled-reward tracking): the parent action is silent —
  the kid is not notified when their scheduled reward is marked delivered.
- **Kid's redemption comment** (new): no notification carries the comment; it displays only on
  the parent approval card. The "Reward Request" push body is unchanged.
- ~~**Chore overdue / missed**: no overdue notification exists.~~ **Corrected 2026-08-27 — two
  jobs now cover this, split by whether the chore has a real deadline:**
  - `sweep_overdue_chores` (hourly, same-day): chores with an **explicit** complete-by time, sent
    to the assignee the hour after the time passes. Title "Missed Deadline"; body
    `"Dishes" was due today at 9:00 AM and is now overdue.` / `2 chores were due today at 9:00 AM
    and are now overdue.`
  - `sweep_missed_yesterday` (hourly, fires at the household's local `daily_checkin_hour`): chores
    left at the **default 23:59** — "sometime that day" — reported the following morning. Title
    "Missed Deadline"; body `"Dishes" was due yesterday and is now overdue.` / `3 chores were due
    yesterday and are now overdue.` No time in the copy: nobody chose 23:59.
  - Both are **assignee-only** (no parent copy), one-shot per instance ever, and share the
    `chore_overdue:{instance_id}` dedupe key so one miss can never produce two notices.
- **Recurring-chore "it's due today" reminders**: none. The only reminder mechanism is the
  per-chore on-request reminder cadence, and that is built but not scheduled (see above).
- **Allowance ready / pending payout**: parents get no notification when an allowance payment
  is generated and awaiting their approval.
- **Chore self-completed without approval**: credits instantly; nobody is notified (including
  badge/level-up, which only push on the parent-approval path).
