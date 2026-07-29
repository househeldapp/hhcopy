# Upgrade proration recon — the #550 monthly→annual revenue leak

Risk tier: **2** (money path / entitlement). Backend-only, deploy-only, no OTA.

## The bug

`_switch_to_annual_immediately` (the #550 monthly→annual upgrade) passed
`proration_behavior="create_prorations"` to `stripe.Subscription.modify`.

`create_prorations` **writes** the proration line items but does **not** invoice
them — they sit unbilled until the subscription's next invoice. On this path the
interval simultaneously becomes yearly, so "next invoice" moves a **year** out.
Net effect: the household upgrades to annual, pays nothing beyond the monthly
amount already collected, and holds annual access until the following renewal.

`always_invoice` creates the same prorations **and** invoices them immediately,
so the customer pays the annual price less a credit for the unused remainder of
their monthly period — the differential, on the spot.

## Evidence (read-only Stripe sandbox, `acct_1TXMhwGIQlWRgtdO`)

The one subscription in the sandbox that had been through a monthly→annual
upgrade, `sub_1TtxCdGIQlWRgtdOp2NmiOmJ`:

```
invoices:  in_1TtxCc…  $1.00   subscription_create   (trial fee)
           in_1TwUXp…  $7.99   subscription_cycle    (monthly, at trial end)
           -> total collected: $8.99

pending:   ii_1Twohl…HAxUXsPg   -7.76  proration=true  invoiced=NO
           ii_1Twohl…M2nFtQxU  +39.89  proration=true  invoiced=NO
           -> NET UNBILLED: +$32.13

price:     price_1TvZjz… $39.99/year
period:    2026-07-23 -> 2027-07-23   (next invoice a YEAR out)
```

Corroboration: of all 12 subscriptions on the account, this is the **only** one
carrying pending prorations, and the only one that ever took the upgrade path.
Every plain-monthly sub has none. Confirmed on device (testemail2).

## The fix

One parameter, one call site — `services.py`,
`_switch_to_annual_immediately`: `create_prorations` → `always_invoice`.

## What must NOT change

Three proration settings live in `services.py`. Only the first is in scope; a
find-and-replace across the file is a money bug in the other direction.

| Site | Path | Setting | Action |
|---|---|---|---|
| `_switch_to_annual_immediately` | monthly→annual UPGRADE | `always_invoice` | **changed** |
| `_schedule_downgrade_to_monthly` trialing branch | annual→monthly DOWNGRADE | `create_prorations` | untouched |
| schedule phase 1 | annual→monthly DOWNGRADE | `none` | untouched |

The downgrade (#575) bills **nothing** today by design — it runs through a
`SubscriptionSchedule` and flips at period end. `always_invoice` reaching that
path would charge a household at the moment they ask to pay *less*.
`TestUpgradeFixDidNotBleedIntoTheDowngrade` in `test_plan_downgrade.py` exists
to make that failure loud.

## OPEN RISK — trialing upgrade, needs a decision + device gate

`switch_plan` admits `TRIALING` as well as `ACTIVE`, so a household **mid-trial**
on monthly that upgrades to annual now also gets `always_invoice`.

A trial has no billed time to prorate, so Stripe is *expected* to produce
nothing (or a $0 invoice) and leave `trial_end` standing. But:

- A mocked test cannot prove Stripe's behaviour here — it can only pin the
  parameter we send.
- The pre-existing `criterion 2` comment in `test_switch_plan.py` promised
  "nothing is charged until the trial ends". That promise is now unverified on
  this path.
- If Stripe *does* invoice the annual price mid-trial, a trialing household is
  charged early — a worse bug than the one being fixed.

Not gated in code, because gating `always_invoice` to non-trialing subs is a
product decision (should a mid-trial upgrade bill now or at trial end?) and was
not in the requested scope. **Flagged for Leke's call.** Until then the device
gate must include a trialing monthly → annual upgrade.

## Device gate (MANDATORY — money path)

1. Active monthly sub → upgrade to annual → Stripe shows an **immediate**
   invoice for the differential (≈$32: $39.99 less the unused-month credit).
   Not $7.99. Not a doubled $39.99. Sub reads annual.
2. Pending invoice items on that sub afterwards: **empty** (nothing deferred).
3. Trialing monthly sub → upgrade to annual → confirm what actually happens:
   no charge and `trial_end` intact (expected), or an early charge (regression —
   report immediately).
4. Annual → monthly downgrade still parks a schedule and posts **no** charge.
