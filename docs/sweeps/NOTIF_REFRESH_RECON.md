# Notification + Email Refresh — Phase A (recon, diagnose-only)

**Date:** 2026-06-20 · **Posture:** read-only diff, **no code / no PR / no behavior change.**
**Source of truth:** Bryson's updated list. **⚠ filename note:** the brief names
`docs/notifications/HouseHeldNotifications_v2.md`, but the file present is
`docs/notifications/HouseHeldNotifications.docx-2.md` (the .docx export, dated Jun 19 —
the newest list). This recon diffs against that file; **confirm it's the intended v2**
before the update pass.
**Status: PROPOSAL — HOLDING for scope-lock.**

---

## TL;DR — the deltas are smaller than the brief assumed, but one is broad

1. **The dominant push delta is structural, not wording:** v2 puts the recipient's name in
   **every notification TITLE** (`[user name] -` / `[parent's name] -`). Shipped titles have
   **no** name prefix — the name lives only in the body. That's ~19 of 20 notifications
   "changed" on the title alone. **The bodies are otherwise verbatim matches.**
2. **No net-new push.** The one the brief flagged as net-new — **"Trial Ends In 3 Days"** —
   **already ships verbatim** (`subscriptions/services.py:363-364`), fired by Stripe's
   `customer.subscription.trial_will_end` webhook. No new scheduler needed.
3. **All four emails already have working triggers** (not Resend — Django templated
   `send_branded_email`, `templates/emails/*`). The brief's "build net-new emails" premise is
   wrong; the work is small **copy diffs** + one TTL fix.
4. **The consent email is already wired to fire at the right moment under R2** — the Profile
   `coppa_consent_given` False→True flip, which now happens at `commit-setup` (post-webhook,
   real consent). The brief's "wire it to the webhook" can't work as stated (no child profiles
   exist at webhook time in R2). Detail in §3.
5. **Three title renames + one body change** are the only real wording edits (below).

---

## 1. Push / in-app copy diff

**Bodies: verbatim matches across the board** (placeholders, quote glyphs, period phrasing,
points-conditional, tier/level names all preserved). The deltas:

### A. Structural — `[user name] -` title prefix (NEW in v2) — affects ~19 notifications
Shipped convention: name in **body** only; title is a bare label (`"Daily Check-In"`,
`"Chore Approved"`, `"Chore Awaiting Approval"`). v2 wants the name **also on the title**
(`[user name] - Daily Check-In`, `[parent's name] - Chore Awaiting Approval`).
**This is the bulk of the update.** ⚠ See Decision A — the parent fan-outs make this non-trivial.

### B. Title renames (3)
| v2 title | shipped title | file |
|---|---|---|
| `New Chore Assigned` | `New Chore Assignment` | `chores/services.py:116` |
| `Missed Deadline` | `Chore Deadline Missed` | `notifications/.../sweep_overdue_chores.py:92` |
| `Redo Requested` | `Chore Needs Redo` | `chores/views.py:913` |

### C. Body change (1)
| Notification | shipped (no-note) | v2 (no-note) |
|---|---|---|
| Chore sent back to redo | `[user] - "[chore]" was rejected.` | `[user] - "[chore]" was rejected. **Please try again.**` (`chores/views.py:909`) |

### Full table (body verbatim unless noted; every row also needs the title-prefix from §A)

| # | v2 notification | shipped title → v2 title | body match | shipped loc |
|---|---|---|---|---|
| 1 | Daily Check-In (0/many) | `Daily Check-In` → `[user] - Daily Check-In` | ✓ | `send_daily_checkin.py:76` |
| 2 | Daily Check-In (1) | same | ✓ | same (count branch) |
| 3 | New Chore Assigned | `New Chore Assignment` → `[user] - New Chore Assigned` (rename) | ✓ | `chores/services.py:116` |
| 4 | Overdue (1) | `Chore Deadline Missed` → `[user] - Missed Deadline` (rename) | ✓ | `sweep_overdue_chores.py:92` |
| 5 | Overdue (many) | same | ✓ | same |
| 6 | Reward Due | `Reward Due` → `[user] - Reward Due` | ✓ | `send_due_rewards.py:53` |
| 7 | Chore Approved (no pts) | `Chore Approved` → `[user] - Chore Approved` | ✓ | `chores/views.py:757` |
| 8 | Chore Approved (pts) | same | ✓ (points-conditional preserved) | `chores/views.py:738-743` |
| 9 | New Badge | `New Badge` → `[user] - New Badge` | ✓ | `chores/views.py:766` |
| 10 | Level Up | `Level Up` → `[user] - Level Up` | ✓ | `chores/views.py:777` |
| 11 | Redo (no note) | `Chore Needs Redo` → `[user] - Redo Requested` (rename) | **✗ add "Please try again."** | `chores/views.py:909,913` |
| 12 | Redo (with note) | same | ✓ | `chores/views.py:907` |
| 13 | New Chore Request (kid) | `New Chore Request` → `[user] - New Chore Request` | ✓ | `chores/views.py:289` |
| 14 | Request Accepted | `Request Accepted` → `[user] - Request Accepted` | ✓ | `chores/views.py:856` |
| 15 | Request Declined | `Request Declined` → `[user] - Request Declined` | ✓ (see Decision F) | `chores/views.py:881` |
| 16 | Reward Approved | `Reward Approved` → `[user] - Reward Approved` | ✓ | `rewards/views.py:306` |
| 17 | Reward Denied (no note) | `Reward Denied` → `[user] - Reward Denied` | ✓ (body has NO name prefix — matches) | `rewards/views.py:356` |
| 18 | Reward Denied (with note) | same | ✓ | `rewards/views.py:347` |
| 19 | Allowance Paid | `Allowance Paid` → `[user] - Allowance Paid` | ✓ (period phrasing preserved) | `allowance/views.py:155` |
| 20 | Allowance Declined | `Allowance Declined` → `[user] - Allowance Declined` | ✓ | `allowance/views.py:185` |
| 21 | Chore Awaiting Approval | `Chore Awaiting Approval` → `[parent] - Chore Awaiting Approval` | ✓ (body uses child name) | `chores/views.py:555` |
| 22 | Missed Chores Caught Up | `Missed Chores Caught Up` → `[parent] - Missed Chores Caught Up` | ✓ | `chores/views.py:632` |
| 23 | New Chore Request (parents) | `New Chore Request` → `[parent] - New Chore Request` | ✓ | `chores/views.py:354` |
| 24 | Reward Request | `Reward Request` → `[parent] - Reward Request` | ✓ | `rewards/views.py:271` |
| 25 | **Trial Ends In 3 Days** | `Trial Ends In 3 Days` (no prefix) | ✓ **verbatim** | `subscriptions/services.py:363` |

**Counts (push/in-app):** **unchanged 1** (Trial Ends In 3 Days) · **changed ~19** (title-prefix;
3 of them also title-renamed; 1 also a body edit) · **net-new 0** · **removed 0**.

> Note: #25 is the only notification v2 leaves WITHOUT a name prefix — consistent, since it's
> an account/household-level message, not a per-person event. The prefix rule is "per-person
> notifications get the recipient's name; the trial notice doesn't."

---

## 2. Email audit

Infra reality: **not Resend.** Emails use `apps/notifications/email.py::send_branded_email`
(Django `EmailMultiAlternatives` + `templates/emails/<base>.{html,txt}`). All four send paths
already exist.

| Email | Send path exists? | Trigger | Copy vs v2 | Verdict |
|---|---|---|---|---|
| **Trial ending** | ✅ | `subscriptions/services.py:380` `send_branded_email("emails/trial_ending")` on `_notify_trial_will_end` (Stripe `trial_will_end` webhook) | Subject + body **match** (subject `Your HouseHeld trial ends in {n} days`) | **unchanged** |
| **Payment receipt** | ✅ | `subscriptions/services.py:413` on `invoice.paid` (`_email_payment_receipt`, gated first-processing + on_commit) | Subject (set in code) `HouseHeld — payment receipt` **matches**; body matches. Minor: the `.txt` body's first line is `HouseHeld payment receipt` (no em-dash) — cosmetic, not the subject | **unchanged (trivial)** |
| **Parental consent recorded** | ✅ | `compliance/signals.py:88` post_save on Profile `coppa_consent_given` False→True → `send_branded_email("emails/coppa_consent")`, BCC `PRIVACY_EMAIL` | Subject `HouseHeld — parental consent recorded` **matches**. Body **near-match** with TWO additions vs v2: (a) statute cite `15 U.S.C. § 6501–6506`, (b) extra line "This message is also archived for compliance purposes at {{privacy_email}}." | **changed (minor copy)** — see Decision D |
| **Password reset** | ✅ | Django `PasswordResetView` (`config/urls.py:29-40`), templates `emails/password_reset.{txt,html}` + `_subject.txt` | Subject `Reset your HouseHeld password` **matches**; body **matches**, incl. "valid for 24 hours" | **changed (config)** — copy says 24h but `PASSWORD_RESET_TIMEOUT` is unset → **Django default 3 days**. See Decision E |

**Email net-new: 0.** All four exist. Work = copy trims (consent) + one TTL setting (reset).

---

## 3. Net-new trigger map (locate, don't build)

- **Trial-ending push** — **already triggered**, no new job. Fires from Stripe's
  `customer.subscription.trial_will_end` (≈3 days before `trial_end`) → `handle_webhook_event`
  (`subscriptions/services.py:267-288`) → `_notify_trial_will_end` (push + email), gated
  first-processing-only (PAYMENTS #3), deduped on `trial_ending:{sub}:{trial_end}`. `trial_end`
  is computed by Stripe from R1's server-set `trial_period_days=7`; we don't store it locally.
  **Cleanest hook = the existing webhook (already wired).** A self-scheduled job keyed on a
  stored trial-end (per-household-tz via `household_now()`) is *possible* but redundant and would
  duplicate Stripe's signal — **not recommended.** (Decision B.)
- **Trial-ending email** — **shares the same trigger** (`_notify_trial_will_end` already sends
  both). No separate job.
- **Parental-consent-recorded email** — **already fires at the right moment under R2**, but NOT
  where the brief assumed:
  - Current hook: Profile `post_save` when `coppa_consent_given` goes False→True
    (`compliance/signals.py:58-99`).
  - Under **R2**, that flip happens inside `commit_setup` (each member profile is created with
    consent inherited from the **webhook-stamped** `household.coppa_consent_at`). So the email
    fires **per child, at commit, after real consent** — exactly the durable event.
  - The brief says "wire to the consent-stamp webhook, not the legacy pre-stamp." **The webhook
    itself can't be the hook in R2:** at `invoice.paid` time **no child profiles exist yet**
    (commit-setup runs after), and the v2 email names a specific `[child name]` + needs the
    household. The profile-flip-at-commit is the correct, child-aware hook.
  - Legacy concern: on the *old* claim path the same signal fired pre-payment (optimistic
    pre-stamp). That path is **client-dead after R2** and **removed in R3**, so it's not a live
    misfire for new users. (Decision C — confirm we keep the profile-flip hook.)

---

## 4. Proposed update plan (no code)

**Push (one pass, backend only, OTA-irrelevant — server-rendered strings):**
1. **Title name-prefix (§1A).** Add the recipient name to titles per v2.
   - Direct call-sites that know the recipient (daily check-in, overdue, reward-due, approve,
     badge, level-up, redo, request-accepted/declined, reward approved/denied, allowance) →
     format the title with that profile's name.
   - **Fan-outs (`notify_admins` → parent notifications #21-24):** v2's `[parent's name]` is
     **each admin's OWN name**, but `notify_admins` sends ONE fixed title to ALL admins
     (`notifications/services.py:69-83`). Rendering a per-admin name requires `notify_admins`
     (and `notify_household`) to accept a **title template/callable rendered per recipient**, or
     to loop and format per admin. This is the only non-mechanical part — a small but real
     refactor of the fan-out helpers. (Decision A.)
2. **Title renames (§1B):** 3 string edits.
3. **Body edit (§1C):** add "Please try again." to the redo no-note branch (`chores/views.py:909`).

**Email (small):**
4. **Consent copy (Decision D):** trim `emails/coppa_consent.{txt,html}` to Bryson's exact wording
   (drop the `15 U.S.C.` cite + the "archived at privacy_email" line) — or keep the richer
   compliance copy. The BCC-to-PRIVACY_EMAIL audit behavior is independent of the body line.
5. **Password-reset TTL (Decision E):** set `PASSWORD_RESET_TIMEOUT = 86400` (24h) in settings to
   make the token match the "valid for 24 hours" copy (currently 3-day default). One-line setting.
6. **No new email templates or triggers.**

**No new scheduler, no migration, no new dependency.** All push edits are server-side string
changes + the fan-out helper tweak; emails are template/settings edits. (Frontend in-app
notification list renders `notification.title`/`body` straight from the API, so it inherits the
title change with no mobile work.)

---

## Decisions needed before the update pass

- **A — Title name-prefix on push.** Confirm v2 really wants the recipient name on **push titles**
  (not just in-app), incl. the verbose parent form `[parent's name] - Chore Awaiting Approval`.
  And confirm the `notify_admins`/`notify_household` per-recipient title refactor is in scope
  (required to render each parent's own name correctly). *This is the single biggest decision —
  it drives ~19 changes + a helper refactor.*
- **B — Trial-ending trigger.** Rely on the existing Stripe `trial_will_end` webhook (live, sends
  push + email) — do **not** build a new scheduler. Confirm.
- **C — Consent email hook.** Keep the Profile-flip trigger (per-child, fires at commit-setup =
  post-real-consent under R2). Confirm (the webhook can't name a child / fires pre-profile).
- **D — Consent email body.** Trim to Bryson's exact copy, or keep the statute cite + archive line?
- **E — Password-reset token TTL.** Set `PASSWORD_RESET_TIMEOUT=86400` to match "24 hours" (yes/no).
- **F — Declined-with-note.** v2 shows only the no-note "Request Declined" message; shipped
  appends the parent's note when present. Keep the with-note variant or drop it to match v2 exactly?
- **Source file.** Confirm `HouseHeldNotifications.docx-2.md` is the intended v2 list (the
  `_v2.md` path in the brief doesn't exist).

**HOLDING.** No code, no branches. Awaiting scope-lock on A–F + the source-file confirmation.
