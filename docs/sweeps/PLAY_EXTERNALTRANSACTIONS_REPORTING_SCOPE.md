# SCOPE — Play `externaltransactions` reporting: the buildable spec

**Status: READ-ONLY, HELD. No code written. Risk tier 2** (money, entitlement,
new backend dependency, new outbound credential, migration).

Turns `PLAY_EXTERNAL_CONTENT_LINKS_RECON.md` §5 into a spec. Everything below is
either read out of the repo (file:line given) or read out of Google's own docs
(quoted). Where I could not confirm something, it says so rather than guessing.

---

## Headline — the four things that change the build

1. **★ Stripe Checkout Session metadata is not a sufficient home for the token.**
   There are **two** purchase paths and one of them has no Checkout Session at
   all. `openExternalSubscriptionManagement()` (`mobile/app/(admin)/subscription/index.tsx:221`)
   just opens the web app; *Switch to Annual* then charges the card from the
   browser via `POST /subscriptions/switch-plan/` — no session, no
   `checkout.session.completed`, nothing to hang metadata on. The token must
   live in **our own table**, keyed to the household.

2. **★ The token is the reportability discriminator, and over-reporting costs
   real cash.** Nothing in a Stripe `invoice.paid` says which platform the
   purchase came from. If we report every paid invoice we hand Google 10% of
   **iOS and desktop-web** revenue it is owed nothing on. The rule has to be:
   report only when an unconsumed Android token exists (initial), plus renewals
   *descended from* a token-bearing initial. That flag belongs on the
   subscription, not the household — a family can subscribe on iOS, cancel, and
   re-subscribe via Android.

3. **★ The tax address is a non-problem, and it is not a Stripe config change.**
   The programme is US-only ("lets you link users in the **US** to external
   content"), and `isBillingProgramAvailableAsync` returns `BILLING_UNAVAILABLE`
   for users outside eligible countries. So every transaction we are *allowed*
   to report under this programme is a US user, and `regionCode: "US"` is
   correct by construction. `administrativeArea` is "Only required for
   transactions in India." No `automatic_tax`, no
   `billing_address_collection: required`, no Stripe dashboard change.

4. **★ `externalTransactionId` has a hard format constraint the earlier recon
   did not have.** From the create-method reference: *"Must be unique across all
   other transactions for the app. This value should be 1-63 characters and
   valid characters are `/a-zA-Z0-9_-/`"*. No dots, no colons. It is a
   **required query parameter**, caller-supplied — the field on the resource
   body is output-only.

---

## 1. ★ The token thread — exact plumbing

### Where it is minted

Client, Android only, immediately before link-out:
`createBillingProgramReportingDetailsAsync(BillingProgram.EXTERNAL_CONTENT_LINK)`
→ `BillingProgramReportingDetails.getExternalTransactionToken()`.

Google's rule is absolute: *"The external transaction token should never be
cached and you should generate a new token each time the user is linked out."*
So one token **per link-out**, not per purchase — and most tokens will go
**unused** (a parent who taps *Manage subscription*, looks, and backs out has
burned one).

### Where it enters our system

`LaunchExternalLinkParams` has **no token field** — the doc says "pass it to the
external website" but the launch API carries only a `linkUri`. Two ways in; take
the second:

| Option | Shape | Verdict |
|---|---|---|
| Query param on the link URI | `?ett=<token>` appended to the checkout URL | Puts a Google-issued token in a URL, in browser history, in Vercel access logs. Rejected. |
| **Our own API, before link-out** | app `POST`s the token to us, then launches | **Recommended.** The "external website" is ours; it learns the token from our backend. Nothing sensitive in the URL. |

So the client sequence becomes, Android only:

```
1. mint token                 (native module)
2. POST /subscriptions/android-link-token/  { token }   ← NEW endpoint
3. POST /subscriptions/checkout/            (unchanged) ← only the subscribe path
4. launchExternalLink(...)                    (replaces Linking.openURL)
```

Step 2 is deliberately **separate from step 3** so the *manage* link-out
(`openExternalSubscriptionManagement`, no checkout call) can use the same
endpoint. Both existing subscribe call sites — `mobile/app/(setup)/payment.tsx:259`
and `mobile/app/(admin)/subscription/subscribe.tsx:155` — keep their current
`createCheckout` call untouched. iOS takes none of this.

### ★ The link target has to change, and that is not a small note

Today iOS links straight out to Stripe's own URL
(`openExternalCheckout(url, …)` → `Linking.openURL(checkout.stripe.com/c/pay/cs_…)`).
Play's programme requires links to be "registered and approved in the Play
Developer Console before use", and a per-session `checkout.stripe.com` URL is
neither a stable landing page nor our domain — it is not registerable.

Android therefore has to link out to **our own page**, which forwards to Stripe.
We do not have that page: `www.househeld.app` is a pre-launch marketing site and
the only web purchase surface is the Expo web build on Vercel
(`househeld-web.vercel.app`). This is the same dependency
`project_branded_bounce_domain` is HELD on, and it now has a second reason to be
resolved *before* enrolment paperwork — see §7 sequencing.

**Confidence:** the registration requirement is stated plainly for external *app
download* links. For `LINK_TO_DIGITAL_CONTENT_OFFER` I could not find it stated
as clearly, and it is exactly the sort of thing the onboarding conversation
settles. Flagging it as a likely requirement with a cheap mitigation, not as a
confirmed one.

### Where it lives until the webhook fires

**Our own table, not Stripe metadata.** Reasons, in order of force:

- The manage/switch path has no Stripe object created at link-out time.
- Tokens are minted speculatively and mostly unused; Stripe metadata has no
  natural place for "a token that may or may not be spent".
- Subscription metadata would carry the token to Google-relevant *renewals*, but
  a token is only valid for the **initial** report anyway — renewals must not
  send one.

Table 1 — `AndroidLinkToken`:

| Field | Notes |
|---|---|
| `household` FK | scope |
| `token` | Google-issued, opaque. Not PII. |
| `created_at` | |
| `consumed_at` (null) | set when spent on an initial report |
| `consumed_by` FK → report row | audit |

Consumption rule: on an initial report, take the **most recent unconsumed**
token for the household. Prune unconsumed tokens older than N days (Google does
not document a token TTL — treat 7 days as a housekeeping choice, not a
correctness claim).

### ★ Does it survive a renewal? No — and nothing needs it to

Renewals carry **no token**. From the backend guidance, the renewal body is:

```json
"recurringTransaction": {
  "initialExternalTransactionId": "123-456-789",
  "externalSubscription": { "subscriptionType": "RECURRING" }
}
```

So what must persist for years is the **first `externalTransactionId`**, not the
token. That lives on the report table (§5) and is copied forward on every
renewal. Concretely: `ExternalTransactionReport.initial_external_transaction_id`,
resolved by walking back to the `kind="initial"` row for that
`stripe_subscription_id`. The token row can be cleared once consumed.

**This is also the reportability flag from Headline #2.** "Does an `initial`
report row exist for this `stripe_subscription_id`?" answers both "is this
subscription Android-origin?" and "what is my `initialExternalTransactionId`?"
with one query. No separate boolean, nothing to drift.

---

## 2. ★ The tax address

Required on every report: `userTaxAddress.regionCode` — *"Required. Two letter
region code based on ISO-3166-1 Alpha-2."*

**We do not need to collect it, and Stripe is not the answer.**

- The programme is US-only. Every transaction reportable under it is a US user.
  `regionCode: "US"` is correct by construction.
- `administrativeArea` is India-only. Not us.

For completeness, what Stripe would and would not give us — because this was
the flagged worry and the answer matters if the programme ever expands:

- `create_checkout_session` (`backend/apps/subscriptions/services.py:174`) sets
  **no** `billing_address_collection`, **no** `automatic_tax`, **no**
  `customer_update`. Verified by grep — all three absent repo-wide.
- `billing_address_collection` therefore defaults to `auto`: *"Checkout will
  only collect the billing address when necessary."* Without `automatic_tax`
  that is typically postal code alone for cards. So
  `customer_details.address.country` is **not reliably present**, and this is
  the correct reading of the §5 worry — Stripe has a full address only when tax
  collection is on.
- Worse for renewals: we pass an existing `customer` id, and Stripe does not
  persist a Checkout-collected address onto that Customer unless
  `customer_update[address]` is set. So months later, at `subscription_cycle`,
  `invoice.customer_address` would be null. Any Stripe-sourced design would have
  to snapshot the address at checkout anyway.

**Recommendation:** hardcode `"US"` at the payload builder with the reason in a
comment, and add a **tripwire** rather than a dependency: if a reportable
invoice's charge shows a non-US card country
(`charge.payment_method_details.card.country`), log a Sentry warning. That
catches "the programme expanded and nobody told the code" without making the
money path depend on a field Stripe may not populate. Cost: ~2 hours, not the
1–2 days a real collection change would be.

---

## 3. ★ `externalTransactionId` — proposed scheme

**Constraints (hard):** 1–63 chars, `[a-zA-Z0-9_-]` only, unique across all
transactions for the app, ever. Plus Google's rule: *"You must not include any
personally identifiable information, proprietary, or confidential information as
part of this external transaction ID."*

**Proposal: `uuid4().hex` — 32 chars, no prefix, no semantics, minted once per
report row and stored as that row's natural key.**

Why each rejected alternative is worse:

| Candidate | Why not |
|---|---|
| Stripe invoice id (`in_1AbC…`) | Charset is fine, but it is a live identifier in a third-party system and names our processor. "Proprietary or confidential" is a fair reading. It also lets Google address a real object if it ever held our keys. |
| Household UUID (+counter) | Not guessable — v4 is 122 bits of randomness — but it **is** an internal primary key that appears in our own API paths. Handing it to a third party converts an internal identifier into a shared one, and makes every transaction for a family linkable by ID alone (Google can already link them via the token; that is not a reason to help). |
| `sha256(secret ‖ invoice_id)` | Reconstructible without a table, which sounds nice. But it buys nothing — we need the table anyway for `initialExternalTransactionId` and retries — and it adds a key-rotation hazard where a rotated secret orphans every future renewal from its initial. |
| Anything semantic (`househeld_annual_3999_…`) | Leaks product and pricing structure, which is closer to "proprietary" than anything else on this list, and makes IDs partly guessable. **Do not encode plan, price, interval, or household.** |

Why `uuid4().hex` is safe: it is derived from nothing, so there is no preimage
or dictionary angle; a leak reveals only that some transaction existed; it is not
the primary key of anything addressable in our API; and it is not reused across
refunds (the refund call references the original id as a URL parameter, it does
not mint a new one).

Trade-off, stated plainly: it is **not** re-derivable. If the report row is lost
we cannot reconstruct the ID, which means we could not link a renewal to its
initial. Mitigation is that the ID *is* the row — the row cannot be lost without
losing the ID, and the table is in the same Postgres as everything else. That is
a better failure mode than a rotated HMAC secret.

---

## 4. Every event we must report, mapped to a Stripe webhook we already receive

`SUPPORTED_EVENTS` (`services.py:661`) already contains everything needed. The
discriminator for all invoice-driven reports is **`invoice.billing_reason`** —
the same field `_stamp_consent_from_invoice` already keys on (`services.py:1030`).

| What Google needs reported | Stripe signal we already get | `billing_reason` | Report shape |
|---|---|---|---|
| **Initial charge** — the $1 signup fee | `invoice.paid` | `subscription_create` | `recurringTransaction.externalTransactionToken` + `externalSubscription.subscriptionType: RECURRING`. Consumes a token. Mints the `initial` id. |
| **Recurring $7.99 / $39.99** | `invoice.paid` | `subscription_cycle` | New id + `initialExternalTransactionId`. No token. |
| **Upgrade proration** (Switch to Annual, `always_invoice`, `services.py:441`) | `invoice.paid` | `subscription_update` | Same as renewal. Google lists "upgrades, downgrades" as reportable. |
| **★ $0 transactions** | `invoice.paid` | any | `priceMicros: "0"` on both amount fields. Stripe finalises and emits `invoice.paid` for $0 invoices, so these arrive on the same path. |
| **Refunds** | `charge.refunded` | — | `POST …/externalTransactions/{id}:refund` against the **specific recurrence's** id. |
| **Cancellations** | `customer.subscription.deleted` | — | **★ Nothing to report.** |

Three things worth being precise about:

**★ On $0.** Our current design does not actually produce a $0 invoice on the
happy path. `trial_period_days=7` plus the one-time $1 line item means Stripe
issues **one** invoice at creation for **$1** (the recurring line is trialled to
$0), then a `subscription_cycle` invoice for the full price on day 8. So the
initial reportable transaction is **$1, not $0, and not $7.99**. The $0 path is
still reachable and must be handled: a repeat subscriber gets
`allow_promotion_codes=True` (`views.py:150`), so a 100%-off promo would produce
a genuine $0 invoice. Build for it; do not expect it in the common case.

**★ On cancellations.** The `externaltransactions` API has **no cancel method** —
only create, get, and refund. `TransactionState` includes `TRANSACTION_CANCELED`
but it is output-only. The backend guidance never mentions reporting a
cancellation. This is right on the merits: a cancellation moves no money. A
cancelled subscription simply stops generating renewal reports. `cancel_at_period_end`
is likewise a no-op for reporting. **Do not build a cancellation report.**

**★ On refunds — this is the genuinely awkward one.** `charge.refunded` gives us
a Charge, and mapping it back to a reported transaction is real work:

- `_resolve_household` (`services.py:1055`) falls through to the
  `stripe_customer_id` branch for charges — charges carry no `household_id`
  metadata. Household resolution works; **invoice** resolution does not exist
  yet. We need `charge.invoice` (or `charge.payment_intent` → invoice) to find
  which report row to refund.
- The existing handler (`services.py:799`) records neither the invoice id nor
  the charge id on the `SubscriptionEvent` row, so there is nothing to join on
  today.
- `charge.refunded` fires on **each** refund with a **cumulative**
  `amount_refunded`. Google's partial-refund call wants the pre-tax amount
  refunded. Two partial refunds therefore need delta arithmetic against a
  `refunded_micros` column, or the second call double-counts.

I would treat this as the highest-risk sub-task in the whole piece and budget
for inspecting a real `charge.refunded` payload before writing the mapping.

---

## 5. ★ Idempotency — the shape, and the #700 check

Stripe webhooks are at-least-once. `createexternaltransaction` is not
idempotent — the reference *"does not explicitly address idempotency or
behavior for repeated calls using the same `externalTransactionId`"*, and the
only stated behaviour is that the ID must be unique. So a double-report is
either a hard error or, worse, a duplicated service fee. This needs a real
backstop.

Table 2 — `ExternalTransactionReport`. Same partial-unique-constraint idiom as
`Notification.dedupe_key` (`notifications/models.py:84`) and the XP period awards
(`gamification/models.py:148`):

| Field | Purpose |
|---|---|
| `external_transaction_id` | `uuid4().hex`. **Unique, globally.** |
| `household` FK | scope |
| `stripe_subscription_id` | groups a series; how renewals find their initial |
| `stripe_invoice_id` | **the real dedupe key** |
| `stripe_charge_id` | populated for refunds |
| `initial_external_transaction_id` | blank on `kind="initial"` |
| `kind` | `initial` / `renewal` / `proration` / `refund` |
| `amount_micros`, `tax_micros`, `currency` | payload |
| `refunded_micros` | cumulative, for partial-refund deltas |
| `region_code` | `"US"` today |
| `transaction_time` | Stripe's, not ours |
| `state` | `pending` / `reported` / `failed` |
| `attempts`, `last_error`, `reported_at` | retry bookkeeping |

Two constraints, doing different jobs:

```
UniqueConstraint(fields=["external_transaction_id"])
    → matches Play's own uniqueness requirement; catches an ID collision.

UniqueConstraint(fields=["stripe_invoice_id"],
                 condition=~Q(stripe_invoice_id=""))
    → THE dedupe layer. One report per invoice, ever.
```

### ★ The #700 check: is anything else relied on as a second layer?

I looked, because the `PointTransaction` lesson was exactly this. **Answer: no,
and there is a specific trap to avoid.**

- `SubscriptionEvent` **does** have a genuine two-layer setup —
  `_log_event` does a `filter(…).exists()` check (`services.py:1085`) *and*
  `uniq_stripe_event_id_nonempty` is a live partial unique constraint
  (`models.py:232`). Real, working, not inert.
- **★ But it dedupes on the wrong column.** It keys on `stripe_event_id`, not
  `stripe_invoice_id`. Stripe can deliver two *different* event ids touching the
  same invoice, and the constraint does not span event types. So
  `SubscriptionEvent` cannot answer "have I already reported this invoice."
- **★ The trap:** the established idiom in this file is
  `created = _log_event(...)` then `if created is not None: transaction.on_commit(...)`
  (used at `services.py:762` and `:782`). Hanging the Play call off that would
  look like free idempotency and would in fact make a **display-history table
  the sole dedupe for a money report**, keyed on the wrong column. That is the
  #700 shape precisely: two layers assumed, one present, and the one present
  guarding something else. The report needs its own row and its own constraint.
- One nearby precedent worth knowing: `_stamp_consent_from_invoice` dedupes
  `ConsentAuditEntry` with a `metadata__payment_intent` JSON query and **no**
  unique constraint (`services.py:1044`). It is safe because it sits inside
  `select_for_update` on the household — a lock, not a constraint. Fine there;
  not a pattern to copy for an outbound API call, because the lock would be held
  across the network.

### ★ Where the call goes — not inside the transaction

`handle_webhook_event` is `@transaction.atomic` (`services.py:674`) and the view
returns **500** on any exception (`views.py:308`), which is what makes Stripe
retry. Consequences:

- **Inline, inside the atomic block:** a Play outage rolls back our local mirror
  and 500s. Stripe retries and we self-heal — but we have blocked a request on a
  third-party call while holding a transaction open. This is the exact anti-pattern
  `fix/push-outside-transaction` was built to remove.
- **`transaction.on_commit`:** correct placement, but an `on_commit` failure
  neither rolls back nor 500s, so **Stripe never retries** and the report is
  silently lost. On its own this is worse.

So: **outbox.** Write the `pending` row inside the transaction (cheap, local,
constraint-protected), then `transaction.on_commit` an attempt for the low-latency
path, and back it with a management command that retries `pending`/`failed` rows.

★ **That command must be in Heroku Scheduler or nothing is ever reported when the
inline attempt fails.** Same failure mode as `settle_xp_periods` — a command
nobody schedules is a command that does not exist. It joins
`poll_push_receipts`, `sweep_missed_yesterday`, `settle_xp_periods` on the
"needs a Scheduler entry" list.

★ **And do not wrap that command in `transaction.atomic`** — `on_commit`
callbacks run inline under autocommit, which is how management commands run, and
wrapping it would defer the attempt to a commit that the command's own loop
never reaches.

★ **Test-harness trap:** `pytest-django` runs every test in a transaction that
never commits, so the `on_commit` attempt is invisible and a test can end up
asserting the harness. Use `django_db(transaction=True)` where the production
path depends on autocommit and `django_capture_on_commit_callbacks(execute=True)`
for the request-path tests.

---

## 6. The `androidpublisher` service account

**Scope:** `https://www.googleapis.com/auth/androidpublisher` — single scope,
confirmed on the create-method reference.

**Two grants, two systems, both required.** This is the part that trips people:

1. **GCP:** a service account in a Cloud project, with the Google Play Android
   Developer API enabled, and the Play developer account linked to that project.
2. **Play Console → Users and permissions:** the service account's email invited
   as a user, with permission to the app. Project-level IAM roles do **not**
   grant Play Developer API access; a 403 `PERMISSION_DENIED` here is
   near-always the missing Play Console grant, not a missing IAM role.

**Where the credential lives:** Heroku config var on `househeld-prod-api`,
holding the JSON key (base64-encoded to survive newlines), read via
`env("GOOGLE_PLAY_SA_KEY_JSON", default="")` alongside the Stripe secrets in
`backend/config/settings/base.py:293`. Never on disk, never in the repo. The
`.gitleaks.toml` allowlist is **path**-based only — do not add the key literal to
`regexes`, that would allow the string repo-wide.

**New backend dependency.** No Google library is installed today (`google` does
not appear in `backend/pyproject.toml`). Recommended: **`google-auth` alone**,
using `httpx` — already a dependency — for the REST call. `google-api-python-client`
would drag in `httplib2`, `uritemplate` and `googleapis-common-protos` to wrap
two endpoints. Backend dep, so the OTA/native rule does not apply; it still needs
pinning and a supply-chain look.

### ★ Can it be the same key already on EAS for FCM? Technically yes; do not.

One service-account email *can* hold all three capabilities — Firebase Messaging
in the GCP project, `eas submit` upload rights, and Play Developer API access —
because the two grant systems are orthogonal. But:

- **The FCM key is scoped to the Firebase project** (`househeld-fedf6`, per
  `project_android_google_services_json`). Reusing it means adding a Play
  Console financial-reporting grant to a credential whose entire current job is
  sending pushes.
- **It is stored on EAS**, a third-party SaaS. A compromise of the Expo account
  would then also grant transaction reporting on our Play listing. That fails
  the least-privilege rule in CLAUDE.md § Security outright.
- The blast radii are different: an FCM key leak sends bad notifications; an
  `androidpublisher` key leak lets someone report or refund transactions against
  our listing.

**Recommendation: three separate service accounts** — FCM (EAS), Play submission
(EAS), Play Developer API (our backend, and nowhere else). Only the third ever
touches Heroku.

**Not verified this session:** I attempted to read the current
`googleServiceAccountKeys` list off the Expo GraphQL API and the call was
blocked (it required the session secret in a shell variable — correctly refused,
and I did not work around it). The last recorded state is
`googleServiceAccountKeys: []` on account `househeld` as of 2026-08-17, and the
first Android build's notes say `eas submit` still needs its own grant. Treat
current EAS state as **a Leke/console confirmation**, not as established.

---

## 7. ★ Migrations — confirming the plan

**Confirmed, and it is already the recorded plan.** `DEFERRED.md:38` names this
work specifically:

> **★ Flag this on the next release that actually carries a migration** — the
> Android reporting work will. … the safe shape is to apply the migration once
> deliberately (`heroku run python manage.py migrate`) *before* merging, so both
> release phases find nothing to do.

The facts behind it, so nobody re-derives them: `househeld-prod-api` has two
independent deploy mechanisms and **both** run `backend/Procfile`'s release phase
(`migrate` + `sync_subscription_plans`). Measured gap is now **~1 second**, down
from 9, and **the order is not deterministic** — the two releases on 2026-09-08
were won by different mechanisms. Django takes no lock across a `migrate` run, so
the protection is per-statement, not per-plan.

This carries **two** migrations by the table count above (`AndroidLinkToken`,
`ExternalTransactionReport`) — one migration file, two `CreateModel` operations.
Both are pure creates with no data backfill, which is the mildest possible shape
for the race, but "mild" is not "safe" and the mitigation costs one command.

**The step, in the canonical release flow:** after the release PR is approved and
*before* it is merged, run `heroku run python manage.py migrate --app househeld-prod-api`.
Both release phases then log `No migrations to apply.` — which is also the
verification.

Flagged here in the scope doc as asked, in addition to the existing
`DEFERRED.md` entry.

### ★ Sequencing dependency worth surfacing now

Play Console onboarding requires registering the landing-page URLs, and
submissions are *"subject to our standard review processes, and may result in
review times of up to 7 days or longer."* Combined with §1's finding that the
link target has to be our own domain rather than a dynamic `checkout.stripe.com`
URL, the order is forced:

```
branded bounce domain decided  →  web purchase page live there
   →  URLs registered in Play Console  →  approval (≤7d)  →  link-out ships
```

Registering `househeld-web.vercel.app` and later moving to a branded subdomain
means a **second** registration and a **second** review wait. The HELD
`project_branded_bounce_domain` decision is now on this critical path, not
adjacent to it.

---

## 8. Estimate, broken down

**The earlier 5–8 day figure does not hold. It is 9–12 days for the backend
half.** Two things I underestimated on the first pass: the refund mapping, and
the test burden that tier-2 money-path work actually carries in this repo.

| Sub-task | Days | Notes |
|---|---|---|
| `AndroidLinkToken` + `POST /subscriptions/android-link-token/` + mint/consume/prune | 1 | New authed endpoint; household-scoped |
| `ExternalTransactionReport` model + migration + both constraints | 0.5 | |
| ID minting + payload builder (initial / renewal / proration / $0) | 1 | Includes `externalContentLinkDetails.linkType` |
| Play API client: `google-auth`, token cache, explicit timeouts, error taxonomy | 1–1.5 | Timeouts explicit — the `PushClient()`-with-no-timeout lesson |
| Webhook integration: `billing_reason` routing + reportability gate + outbox write | 1 | |
| **Refund path**: charge→invoice→report mapping, partial-refund deltas | 1.5–2 | Highest risk; needs a real payload |
| Retry management command + Scheduler entry + Sentry alerting | 0.5–1 | |
| **Tests to tier-2 standard** | 2.5–3 | See below |
| Secret handling, settings, runbook, PR self-audit | 0.5 | 75% coverage gate; `pytest` + `mypy` are both red gates |
| **Total (backend only)** | **9–12** | |

Not included, and unchanged from the earlier recon: Android native module +
config plugin (2–4 d), client wiring (1–2 d), binary cut and internal-track
verification (1–2 d), enrolment/approval latency (unknown, Google-driven).

**Why tests are 2.5–3 days rather than 1.** The cases that actually matter here
are the awkward ones: duplicate `invoice.paid` delivery producing exactly one
report; an iOS-origin invoice producing **zero** reports (a negative assertion,
which in this repo needs a positive control or it passes vacuously); two partial
refunds summing correctly; a Play 5xx leaving a `failed` row the command later
drains; and the autocommit/`on_commit` split, which `pytest-django` hides by
default. Every one of those is a place this repo has previously shipped a
green-but-broken test.

### ★ What I am least confident about

Ordered by how much it could move the estimate:

1. **The refund mapping.** I have not seen a real `charge.refunded` payload from
   our account. Whether `charge.invoice` is populated on our API version
   (`2026-01-28.clover` pinned, `2026-04-22.dahlia` on the endpoint) decides
   whether this is a field read or a two-hop retrieve, and partial-refund
   arithmetic is easy to get subtly wrong. Could be +1 day.
2. **Whether Google accepts a renewal report whose initial we never sent** — the
   iOS-then-Android-resubscribe edge. If it hard-errors, the reportability gate
   is straightforward. If it silently accepts and bills us, that is a money leak
   with no local signal.
3. **The reporting deadline.** Still unconfirmed after reading Google's own
   backend guidance and the enrolment page — neither states a window, and I am
   not going to assert the "24 hours" that third-party write-ups repeat. If a
   tight window exists, the outbox retry cadence and alerting thresholds both
   change.
4. **Whether the landing-page URL must be registered for digital-content offers**
   (§1). Clearly required for app-download links; not clearly stated for ours.
   If required, the branded-domain dependency is hard-blocking; if not, it is
   merely advisable.
5. **`transactionProgramCode`.** Docs say partner-programme developers "must
   provide" it and to contact a Business Development Manager. Whether external
   content links counts is unclear. Cheap to add, but only discoverable at
   onboarding.
6. **Play Console state.** Whether the app record exists and whether a service
   account is linked — console-only, and the last thing on record is that the
   first Android binary was never submitted because no app record was reserved.

---

## 9. ★ Is any of it testable before enrolment approval?

**Partly — and more than "build blind" suggests. The split is clean.**

**Not testable: any accepted transaction.** `isBillingProgramAvailableAsync`
returns `BILLING_UNAVAILABLE` until "your account has been successfully enrolled
in the program", so **no real token can be minted**. The initial report requires
a valid token, and a renewal report requires a valid initial. There is no
sandbox and no fixture token. The official testing story is **license testers** —
*"License testers should be used to test your external offers integration. You
won't be invoiced for transactions that have been initiated by license tester
accounts"* — which is a post-approval mechanism (and a good one: it exercises the
full loop without incurring fees).

**Testable now, given the app record and the service-account grant:**

- **Auth and reachability.** `GET …/externalTransactions/{madeUpId}` is a
  read-only probe with a meaningful discriminator: **404** proves the credential
  authenticated and reached the app; **403 `PERMISSION_DENIED`** proves the Play
  Console grant is missing. That single call de-risks all of §6 before any
  reporting code exists.
- **Payload shape.** A create with a fabricated token should come back
  **400 `INVALID_ARGUMENT` naming the token field**. That is a *positive result* —
  it proves our JSON reached Google, parsed, and failed on exactly the one thing
  we cannot supply yet. A 400 on some *other* field would be a genuine bug found
  pre-approval. Worth one deliberate probe per payload variant (initial,
  renewal, $0, refund).

**Fully testable, no Google involvement:** everything on our side of the
boundary, which is the large majority of the 9–12 days — the outbox, both
constraints, duplicate-delivery idempotency, the reportability gate and its
negative case, refund delta arithmetic, the retry command, `billing_reason`
routing. A faked Play client covers all of it.

**So: not blind.** ~80% of the backend work is verifiable today, and the auth
probe plus the payload probes convert most of the remaining risk from "unknown
until approval" to "known now." What genuinely cannot be verified until approval
is the end-to-end token round trip, and that is one device-gated walk rather
than a schedule risk across the whole piece.

One honest caveat: both probes require the Play Console app record to exist and
the service account to be linked. Neither is confirmed (see §8, item 6). If the
app record is not reserved yet, nothing in this section is available and the
answer reverts to "blind" — so **reserving the record and linking the service
account is the highest-value unblock available right now**, ahead of any code.

---

## Sources

- [Backend integration guidance for monetization outside of Google Play Billing](https://developer.android.com/google/play/billing/outside-gpb-backend)
- [In-app integration guidance for external content links](https://developer.android.com/google/play/billing/externalcontentlinks/integration)
- [About the program — external content links](https://developer.android.com/google/play/billing/externalcontentlinks)
- [REST Resource: externaltransactions](https://developers.google.com/android-publisher/api-ref/rest/v3/externaltransactions)
- [Method: externaltransactions.createexternaltransaction](https://developers.google.com/android-publisher/api-ref/rest/v3/externaltransactions/createexternaltransaction)
- [Enrolling in the external content links program for users in the US](https://support.google.com/googleplay/android-developer/answer/16470497?hl=en)
- [In-app integration guidance for the external offers program](https://developer.android.com/google/play/billing/external/integration) (license-tester guidance)
- [Google Play Developer API — Getting Started](https://developers.google.com/android-publisher/getting_started) (service-account grant model)
- [Stripe Checkout Session object](https://docs.stripe.com/api/checkout/sessions/object) (`billing_address_collection` default)

## Repo references

- `backend/apps/subscriptions/services.py` — `create_checkout_session:128`,
  `SUPPORTED_EVENTS:661`, `handle_webhook_event:674`, `charge.refunded:799`,
  `_stamp_consent_from_invoice:1017`, `_resolve_household:1055`, `_log_event:1073`
- `backend/apps/subscriptions/models.py` — `SubscriptionEvent:189`,
  `uniq_stripe_event_id_nonempty:232`
- `backend/apps/subscriptions/views.py` — `stripe_webhook:283` (500-on-error → Stripe retry)
- `backend/apps/notifications/models.py:84` · `backend/apps/gamification/models.py:148`
  — the partial-unique-constraint idiom to copy
- `backend/Procfile` — the release phase that runs twice
- `mobile/src/utils/externalCheckout.ts` — `openExternalSubscriptionManagement:51`,
  `openExternalCheckout:71`
- `mobile/app/(admin)/subscription/index.tsx:221` — the session-less link-out
- `mobile/app/(setup)/payment.tsx:259` · `mobile/app/(admin)/subscription/subscribe.tsx:155`
  — the two subscribe link-outs
- `DEFERRED.md:6` — the two-release migration race

---

**HOLD. No code. Awaiting Leke's scope lock.**
