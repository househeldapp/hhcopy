# RECON — Bryson's five reports (1.0.8 binary, live Stripe)

Read-only. Nothing built. Date: 2026-08-24.

---

## ★ 4. Cancel subscription errors — ROOT CAUSE FOUND, no real money at risk

### What actually happens

Prod log, `househeld-prod-api`, three taps at 11:12 today:

```
error_code=resource_missing
error_message="No such subscription: 'sub_1TroU5GIQlWRgtdOHhtfAosL'"
ERROR Internal Server Error: /api/subscriptions/cancel/
  File "/app/apps/subscriptions/services.py", line 212, in cancel_at_period_end
    stripe.Subscription.modify(sub.stripe_subscription_id, cancel_at_period_end=True)
stripe._error.InvalidRequestError: No such subscription
POST /api/subscriptions/cancel/ 500 "HouseHeld/1.0.8 CFNetwork/3860.700.1"
```

Two independent defects stack:

**(a) Data — Bryson's household holds a sandbox subscription ID.**
`bryson@househeld.app` → household `9402ce46` "The Scales Family" →
`sub_1TroU5GIQlWRgtdOHhtfAosL`. The account fingerprint `GIQlWRgtdO` is the
**sandbox** account (`acct_1TXMhwGIQlWRgtdO`). The live key is on
`acct_1TXMhp5AfCUnwbxw`. That subscription does not exist under the live key →
Stripe 404.

Verified every stored ID against live Stripe:

| Households | Sub-ID fingerprint | Live retrieve |
|---|---|---|
| 12 legacy rows | `GIQlWRgtdO` (sandbox) | **404 resource_missing** |
| `db46181b` The Scales Family | `5AfCUnwbxw` (live) | **OK — active, cancel_at_period_end=False** |

**(b) Code — `cancel_at_period_end` has no Stripe error boundary.**
`services.py:212` calls Stripe bare. The view (`views.py:184-190`) catches only
`SubscriptionError`, so a `StripeError` escapes as an uncaught **500**. Compare
`switch_plan` (`services.py:299-304`), which was explicitly hardened with a
try/except after this exact class of bug — and whose comment predicted it:

> *"A raw StripeError escaping here is an uncaught 500 with no message, which is
> what the device saw … the user got 'Something went wrong (HTTP 5xx)' and we got
> no handled-error signal."*

`resume_subscription` (`:235`) and `cancel_scheduled_plan_change` (`:527`) have
the same unguarded shape.

### ★ The API-version hypothesis is RULED OUT

Not the `dahlia`/`clover` skew, and not the `current_period_end`-moved-to-items
class. The failure is `resource_missing` on the subscription **id**, before any
field is read. This was already settled in
[[project_stripe_live_cutover]] — both versions behave identically here.

### ★ Is a real parent unable to stop being charged? — NO

The **only** live subscription in the whole account is `sub_1U4suM5AfCUnwbxw…`
on household `db46181b`, owner `play2win.soccer@gmail.com`. It retrieves fine,
`status=active`, `cancel_at_period_end=False` → cancel would succeed on it. The
12 erroring rows are sandbox ghosts; no real card is being charged on any of
them. Bryson is signed in as `bryson@househeld.app`, which is one of the ghosts —
that is why *he* sees the error and the live household would not.

Second-order risk that IS real: those 12 rows read `is_entitled` forever
(`status=active`), so they hold permanent free entitlement and present a Cancel
button that 500s. Every one of the 12 owners is internal/QA
(`benmore.tech`, `testemailN@gmail.com`, `bryson@househeld.app`, …) — no paying
customer among them.

### Fix (two parts, not built)

1. **Code (tier 2).** Wrap the Stripe call in `cancel_at_period_end`,
   `resume_subscription` and `cancel_scheduled_plan_change` in the same boundary
   `switch_plan` already uses → `SubscriptionError` → 400 with a real message.
   Treat `resource_missing` specially: the subscription demonstrably does not
   exist, so mark the local row canceled/none rather than reporting failure.
   `apiErrorAlert` already surfaces a 400 `detail` cleanly, so the user would get
   a sentence instead of "Something went wrong".
2. **Data.** Reconcile the 12 sandbox rows (deactivate/clear the stale
   `sub_`/`cus_`). ★ Deactivate, never delete — the plan FK is `SET_NULL`.

**Test gap:** `test_subscription_endpoints.py:53` and `:71` mock
`stripe.Subscription.modify` to *succeed*. No test covers a `StripeError` from
the cancel path. That is why this shipped.

---

## 1. Annual at signup — VERIFIED, nothing else wrong

Merged and unpublished, exactly as suspected.

- `51d2e0d` "feat: annual plan option at signup payment screen (#664)", authored
  **2026-08-22**, is in `origin/main` via release `169de48` (#665).
- Live `production` OTA channel newest update: **`eb102853`** — *"Remove demo
  quick-login block…"* (#605/#606), ~2 weeks old.
- **26 releases** sit on `main` unpublished behind that update.
- The 1.0.8 TestFlight binary was submitted **2026-08-13**, nine days *before*
  #664 — so it isn't in his binary either.

Bryson cannot see it because it is in neither the binary nor the live OTA.
No defect.

---

## 2. 11:59pm chores send no overdue notification — WORKING AS DESIGNED

Still true, and deliberate. `sweep_overdue_chores.py`:

```python
SENTINEL_DUE_TIME = time(23, 59)   # :33
...
.exclude(due_time=SENTINEL_DUE_TIME)   # :57
```

Module docstring, lines 12-15 — the reasoning verbatim:

> *"Sentinel rule (locked): chores left at the default `due_time == 23:59` have
> no real deadline and are excluded — Overdue only fires for an explicit daytime
> complete-by time. This also sidesteps the midnight-rollover edge and any
> launch-backlog burst (same-day-only + one-shot)."*

`23:59` is the model **default** (`chores/models.py:73,234`), i.e. "no deadline
set", not "due at 11:59pm". Firing on it would nag every chore nobody gave a
time to, at midnight, for the entire backlog on launch day.

**Answer to Bryson:** working as designed. To get an overdue notification, set an
explicit complete-by time. Not a fix — unless he wants the sentinel semantics
changed, which is a product decision, not a bug.

---

## 3. Web login fails — ROOT CAUSE FOUND + the decision it forces

### Ruled out
- Vercel site is up (200), CORS preflight from `https://househeld-web.vercel.app`
  returns `Access-Control-Allow-Origin` correctly.
- Deployed bundle targets the right API (`househeld-prod-api-…herokuapp.com`).
- Web token storage falls back to `localStorage` correctly (`api.ts:28-51`).
- A POST to `/api/auth/login/` from that Origin returns a clean 401. Path works.

### The cause: **the login lookup is case-sensitive, and web has no keyboard to protect it**

- All stored emails are lowercase — signup normalizes
  (`serializers.py:195` `value.strip().lower()`, `models.py:31` `normalize_email`).
- There is **no custom auth backend**; `USERNAME_FIELD = "email"` on a plain
  `EmailField`, so `ModelBackend` does an exact, case-**sensitive** match on
  PostgreSQL. Proven on prod:

```
exact  'bryson@househeld.app'  -> True
exact  'Bryson@househeld.app'  -> False
iexact 'Bryson@househeld.app'  -> True
authenticate(username='Bryson@househeld.app', ...) -> None
```

- `login.tsx:99` sets `keyboardType="email-address"` but **not
  `autoCapitalize="none"`**. On iOS the email keyboard suppresses capitals as a
  side effect, so the native app never hits this. On desktop web there is no
  virtual keyboard — a typed capital or a password manager filling stored casing
  goes through verbatim → 401.
- `login.tsx:62` is a blanket `catch {}` that maps **every** failure to
  `'Invalid email or password.'`, so a casing miss, a network error and a 429
  throttle are indistinguishable to the user.

### ★ On "two accounts that work in the app"

`UPDATE_LAST_LOGIN: True` is set (`base.py:235`), so `last_login` is stamped on
every successful login on any platform. On prod:

| Account | last_login |
|---|---|
| `a@househeld.app` | **None** |
| `b@househeld.app` | **None** |
| `bryson@househeld.app` | 2026-08-24 11:03:58 |

`a@` and `b@` have **never successfully authenticated anywhere** — so they do not
in fact "work in the app". Worth asking Bryson which two accounts he means; if it
is these, the password is wrong, not the platform.

### The decision this forces (reporting both, not picking)

The web build exists only to serve the Stripe payment-return bounce
(`payment-return.tsx`). But `PAYMENT_WEBSITE_URL` is
`https://househeld-web.vercel.app` and the trial-ending email passes it as
`manage_url` (`services.py:766`) — so "manage your subscription" drops the user
on the **root** of the full Expo web export, i.e. a login screen nobody scoped.

| Option | What it costs |
|---|---|
| **A. Retarget the email** — point `manage_url` at a deep link / "open the app" page, leave web as bounce-only | Cheapest. One config var + one email template. Honest about what web is. But anyone reading email on a desktop has no route to manage billing — they must pick up their phone. |
| **B. Make web login work** — `autoCapitalize="none"` + `.lower()` at the client, case-insensitive auth backend server-side, split the blanket catch | Small code, but it commits us to web as a supported auth surface: session security on web (tokens in `localStorage`, flagged as "dev-convenience only" in `api.ts:26`), COPPA/PIN surfaces on desktop, and a QA matrix we don't currently run. |

The `autoCapitalize`/blanket-catch fixes are cheap and worth doing regardless —
they improve the native app too. The scope question is only whether web login
becomes a **supported** surface.

---

## 5. On-Request copy — trivial, and NOT pinned by any test

`mobile/src/components/chores/ChoreSchedulingExplainer.tsx:51-52`, current:

> **On-request** chores only show up when someone needs them (e.g. Take Out Trash
> — done whenever the bin is full).

Bryson's replacement:

> **On-Request** chores only occur when they are manually requested (e.g. Take
> Out Trash - done whenever the bin is full).

Deltas: `On-request` → `On-Request`; "only show up when someone needs them" →
"only occur when they are manually requested". Parenthetical is unchanged apart
from em-dash vs hyphen (keep the em-dash — house style).

**★ No test pins the string.** `SetupChoreEditorExplainer.test.tsx` asserts only
the title `'Chore Scheduling'` and the a11y label `'What does Schedule mean?'`.
The component is rendered from 4 sites (setup editor, admin create/edit/detail),
all sharing this one string — a single edit covers all four.

Risk tier 0. Mobile-only, OTA-eligible.

---

## Summary

| # | Verdict |
|---|---|
| ★4 | **Real bug, two parts** — sandbox sub ID in Bryson's household + no Stripe error boundary on cancel → 500. **No real parent is unable to cancel**; the one live subscription is healthy. API-version skew ruled out. |
| 1 | **Not a defect** — merged, never published. 26 releases behind the live OTA; binary predates it by 9 days. |
| 2 | **Working as designed** — 23:59 is the "no deadline" sentinel, exclusion is locked and documented. |
| 3 | **Real bug** — case-sensitive auth + no `autoCapitalize="none"` + blanket catch. Forces a scope decision on whether web login is supported at all. The two named accounts have never logged in anywhere. |
| 5 | **Copy change, unpinned** — one string, 4 render sites, tier 0. |
