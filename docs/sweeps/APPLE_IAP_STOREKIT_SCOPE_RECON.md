# RECON — add StoreKit IAP alongside the web checkout

**Status:** READ-ONLY recon. No code changed, no builds, no deps added. **HOLD.**
**Date:** 2026-09-14 · branch `develop` @ `6056019`
**Risk tier if built: 2** (money, entitlement, COPPA, new native dependency, new
inbound webhook, new outbound credential, migration).
**Trigger:** 4th 3.1.1 rejection. Bryson has approved dropping the Kids Category
(→ Productivity) and adding Apple's payment system.

Everything below is either read out of the repo (file:line given) or quoted from
Apple / Google / FTC primary sources (linked). Where I could not confirm
something it says so rather than guessing.

---

## Headline — the five things that change the shape of this

| ★ | Finding | Consequence |
|---|---|---|
| ★★★ | **Design (b) is not expressible in App Store Connect.** For a **1-month** standard subscription, Apple's Pay-Up-Front introductory-offer durations are **1, 2, 3, or 6 months; 1 year**. There is **no 1-week pay-up-front offer**. The only sub-month intro is a **Free Trial**, which is **$0** — no monetary transaction, no VPC. | "$1 as an introductory price" cannot be built as specified. Design (b) is off the table on mechanics before we even reach the COPPA question. |
| ★★★ | **The COPPA question is genuinely unsettled — but it does not decide this, because (b) is already dead.** The reading that helps (b) and the reading that hurts it are both defensible from FTC materials. See §1. | Take (a). Not because the law is clear, but because (a) doesn't need the law to be clear. |
| ★★ | **(a) has its own 3.1.1 exposure and it is the real risk of this whole plan.** Design (a) leaves a **$1 non-IAP card charge inside the signup funnel** of an app that has been rejected four times under 3.1.1. It is defensible (the $1 unlocks nothing) but it is a judgment call by the same review team. | §1.4 — mitigations, and the architectural change that makes the argument as strong as it can be. |
| ★★ | **Android knock-on does NOT follow — it inverts.** Since **30 June 2026** Google's 10% service fee applies **regardless of billing method**, and using Play Billing adds a **further 5% billing fee** that external links don't pay. | Play Billing = **15%**, external links = **10%**. Moving to Play Billing costs 5% of Android revenue *forever* to avoid a build that is **already half-shipped** (#706/#707). Recommendation: don't. §5. |
| ★★ | **The `expo-iap` config plugin will not run.** `mobile/ios/` is committed and EAS never prebuilds — `app.json` `plugins` and `ios.*` keys are inert for the iOS build. `mobile/android/` is *not* committed, so the same plugin *does* apply there. | Any iOS-side plugin effect must be hand-landed in `ios/`. §3.3. This asymmetry is the single most likely source of a silent "it built but purchases don't work" day. |

---

## 1. ★ The $1 consent charge

### 1.1 What the repo actually does today

The $1 is **not** a standalone charge. It is a **one-time line item on the same
Stripe Checkout invoice** as the trialled recurring price:

- `backend/apps/subscriptions/views.py:142-161` — server-owned trial policy. A
  never-subscribed household gets `trial_days=7` **and** `trial_fee_price_id`
  (`STRIPE_PRICE_ID_TRIAL_FEE`). Promo codes are force-disabled at `:150-155`
  precisely so a 100%-off code cannot zero the $1 and void the consent.
- `backend/apps/subscriptions/services.py:767-771` → `_stamp_consent_from_invoice`
  (`services.py:1039-1074`). **The hook is `billing_reason == "subscription_create"`.**
  That invoice carries $1 (one-time) + $0 (trialled recurring) = **one $1 invoice**.
- It stamps `Household.coppa_consent_at`, `coppa_consent_method =
  STRIPE_CHARGE`, `coppa_verification_ref = <PaymentIntent id>`
  (`users/models.py:105-113`), and writes an immutable `VPC_VERIFIED`
  `ConsentAuditEntry` deduped on that PaymentIntent id.
- Under-13 profiles **inherit** household consent and copy the real charge ref
  onto their own `Profile.coppa_verification_ref`.
- The $1 is **non-refundable** and disclosed as such at the point of purchase
  (`mobile/app/(setup)/payment.tsx:117`) — deliberately, because the consent
  model depends on a *settled* charge.

So the consent proof token we hold today is a **Stripe PaymentIntent id**, and
the whole audit chain hangs off it.

### 1.2 The COPPA law, stated plainly

The operative method is **16 CFR § 312.5(b)(2)(ii)**:

> Requiring a parent, in connection with a **monetary transaction**, to use a
> credit card, debit card, or **other online payment system that provides
> notification of each discrete transaction to the primary account holder**.

**Your two research passes are both right, and they are answering different
questions.** That is why they came back contradictory:

**The pass that said "a monetary transaction satisfies (b)(2)(ii) regardless of
processor" is reading the rule text, and the rule text supports it.** Apple is
plainly "an online payment system", and Apple emails a receipt for every discrete
purchase to the Apple ID account holder. On the four corners of (b)(2)(ii), an
IAP fits.

**The pass that cited the FTC's FAQ is reading staff guidance about a *different*
mechanism, and it is also right about that mechanism.** The FTC's 2014 FAQ
revision addressed using an **app-store account number or password** as the
consent signal, and said that allowing a parent to enter app-store credentials
*"without more, would not be enough to guarantee that it is the parent, and not
the child, entering the information"* — the third party must use means
*"reasonably calculated to ensure the person providing consent is the parent."*
That is about **credentials**, not about **money moving**. It does not, on its
face, negate (b)(2)(ii).

Two further FTC positions matter and cut in our favour on the narrow question:

- A developer **may** rely on a third party such as an app store to obtain
  consent, *"as long as [they] ensure that COPPA requirements are being met"* —
  but **the developer remains ultimately liable**.
- *"Nothing forecloses operators from using a common consent mechanism so long as
  it meets the Rule's basic notice and consent requirements."*

### 1.3 ★ Where IAP genuinely weakens us — and it is not the payment

The defect is not §312.5. It is **§312.4(b) direct notice**, and it is the
Ask-to-Buy problem you already identified. The FTC's own condition on relying on
a third party is that the operator still *"provide parents with a direct notice
outlining [the developer's] information collection practices **before** the
parent provides his or her consent."*

Under Ask to Buy / Family Sharing, the purchase is **initiated on the child's
device** and **approved from the parent's device**. The approving parent sees
Apple's approval prompt — product name and price. They **never see our direct
notice**. Our notice (`mobile/app/(auth)/direct-notice.tsx`) was rendered on the
*child's* screen, to the child.

With Stripe Checkout the same person who reads our notice is the person who
enters the card and settles the charge, and we hold the PaymentIntent id as proof
of that single continuous act. With IAP we hold an `originalTransactionId` that
proves *a purchase happened* and proves nothing about *who saw the notice*.

Two further IAP-specific erosions, both concrete:

- **Refunds.** Apple grants refunds unilaterally on the customer's request. A
  refunded $1 retroactively undermines the "settled monetary transaction" the
  consent record rests on. Under Stripe *we* control refunds, and the $1 is
  contractually non-refundable — see `reference_dollar_one_vs_vpc_refund`. We
  would learn of an Apple refund only via `REFUND` in ASSN v2, and would then be
  holding an audit entry for a charge that no longer exists.
- **Intro-offer eligibility is Apple's to decide, not ours.** Each Apple ID gets
  **one introductory offer per subscription group**, ever. A parent who used the
  offer on a previous account gets no discounted first transaction at all. Under
  design (b) that means the consent-bearing transaction amount is
  non-deterministic and outside our control.

### 1.4 ★ But design (b) fails before any of that — on ASC mechanics

Per Apple's own App Store Connect help, introductory-offer durations are
constrained **by the standard subscription duration**. For a **1 Month**
subscription:

| Offer type | Durations available for a 1-month subscription |
|---|---|
| Free Trial | 3 days; 1 or 2 weeks; 1, 2, 3, or 6 months; 1 year |
| Pay As You Go | 1–12 **months** |
| **Pay Up Front** | **1, 2, 3, or 6 months; 1 year** |

**There is no 1-week Pay-Up-Front offer.** Confirmed against a second
independent source (*"Pay Upfront doesn't offer weekly plans"*).

So "$1 for the first week, then $7.99/month" **cannot be expressed as an Apple
introductory offer.** The three IAP-expressible shapes and why each fails:

| Shape | Problem |
|---|---|
| 1-week **Free Trial** → $7.99/mo | First transaction is **$0**. No monetary transaction ⇒ **no VPC at signup**. We would collect child PII for 7 days with no consent, then obtain it only if they don't cancel. **Hard COPPA fail**, not a grey area. |
| **$1 Pay Up Front for 1 month** → $7.99/mo | Works mechanically and gives a real monetary transaction. But it changes the product from "$1 for a week" to "$1 for a month" — a revenue decision, Bryson's call, not ours. Still carries the §312.4(b) notice defect in §1.3. |
| Separate $1 consumable "verification" IAP, then the subscription | Two purchases = the double interaction Bryson already rejected. Also **3.1.1 requires IAP to unlock features or functionality** — a paid IAP that unlocks nothing is itself a likely rejection. |

> ★ This corrects the mechanism stated in `APPLE_3_1_1_PAYMENT_OPTIONS_RECON.md`
> (July 2026), which attributed the failure to pay-as-you-go's 1-month minimum
> granularity. The *conclusion* there was right; the *reason* is that pay-up-front
> has no sub-month option for a monthly subscription. Worth correcting because
> someone will eventually retry this and reach for pay-up-front.

### 1.5 ★ Verdict — which is better supported

**Take (a). Keep the $1 on Stripe as VPC; IAP covers only the $7.99/$39.99
subscription.**

Being precise about *why*, because the honest answer is not "the law says so":

1. **(b) is not buildable as specified.** No 1-week pay-up-front exists. Every
   IAP-expressible substitute either destroys the VPC ($0 free trial) or changes
   the product (1-month-for-$1) or invites a fresh 3.1.1 rejection (standalone
   verification IAP). This alone settles it.
2. **On the law itself, I will not tell you it is settled, because it isn't.**
   §312.5(b)(2)(ii) plausibly covers an IAP on its text. The FTC FAQ your other
   pass cited is about app-store *credentials*, not money, so it does not refute
   that. What is *not* satisfiable under IAP is the separate §312.4(b)
   requirement that the consenting parent receive our direct notice first — and
   Ask-to-Buy breaks that structurally, not incidentally. **That is a real,
   specific, articulable defect, and it is the strongest thing I found against
   (b).** It is still a counsel question, not a settled one.
3. **You said you'd rather take (a) and be certain than (b) and be clever. That
   instinct is correct here and the mechanics happen to agree with it.** (a)
   preserves an audit chain that already exists, already has an immutable ledger,
   already has a real proof token, and has already been reasoned about across
   four prior recons.

**★ The price of (a), stated honestly:** it leaves a non-IAP card charge in the
signup funnel of an app rejected four times under 3.1.1. That is a real risk and
I would not present (a) as safe. See §1.6.

### 1.6 ★ Making (a)'s 3.1.1 argument as strong as it can be

The argument is: **3.1.1 governs unlocking "features or functionality"** —
*"If you want to unlock features or functionality within your app… you must use
in-app purchase."* The $1 unlocks **nothing**. It is a regulatory verification
charge, like a background-check fee. Every feature is unlocked by the IAP
subscription.

That argument is much stronger if the $1 is **architecturally separate from the
subscription**, and today it is not — it rides the same invoice.

**★ Concrete consequence for the build:** under (a) the recurring line moves to
Apple, so the $1 must become a **standalone Stripe charge**. That means
`_stamp_consent_from_invoice`'s `billing_reason == "subscription_create"` hook
(`services.py:1052`) **no longer fires** — there is no subscription-create invoice
on the Stripe side any more. This is a required change, not an optional one.

**Good news — the shape we need is the one we deleted.** The retired $0.50 VPC
flow was exactly a standalone PaymentIntent, and its scaffolding survives:

- `handle_webhook_event` still **subscribes to `payment_intent.succeeded`** and
  deliberately no-ops it (`services.py:671, 685-692`), with a comment saying the
  only PaymentIntents we ever originated were the retired COPPA charges.
- `ConsentAuditEntry.Action.VPC_INITIATED / VPC_VERIFIED / VPC_FAILED` survive
  (`compliance/models.py:42-44`).
- `Profile.VerificationMethod.STRIPE_CHARGE` survives (`users/models.py:209`).
- `VPCError` and the compliance views survive.

So the consent leg is a **partial revert of a flow this repo has already shipped
once**, re-pointed at a $1 non-refundable charge instead of a $0.50 refunded one.
That materially de-risks the consent half of the work.

**Do not** re-introduce the native Stripe PaymentSheet to collect that $1 —
`@stripe/stripe-react-native` was removed in `#698` specifically to clear the
aggregated privacy-manifest contradiction (`project_apple_311_third_rejection`).
The $1 must stay a **browser link-out** to Stripe Checkout, same as today.

---

## 2. ★ Entitlement reconciliation — the part that will bite

You are right that this is #672 doubled. Here is the exact surface.

### 2.1 The good news: there is exactly one definition of entitled

`is_entitled` is computed in **one place**:

```python
# backend/apps/subscriptions/models.py:149-152
@property
def is_entitled(self) -> bool:
    return self.status in {self.Status.TRIALING, self.Status.ACTIVE}
```

Everything else reads it: the gate (`permissions.py:66`), the serializer
(`serializers.py:50`), `MySubscriptionView`, the client seed
(`subscriptionStore.ts:176`), the poll (`:264`), and the reconcile command.
**One property to change.** That is the single biggest thing working in our
favour.

### 2.2 The bad news: four structural mismatches

**(i) Apple's key is an Apple ID. Ours is a Household.**

`Household.owner` is a **OneToOneField** (`users/models.py:73`) — one user, one
household. But one **Apple ID** can sign into any number of HouseHeld accounts.
Apple's durable key is `originalTransactionId`, scoped to the Apple ID, and
`Transaction.currentEntitlements` on device answers *"is this Apple ID
subscribed"* — **not** *"is this household subscribed."*

★ **This is the bleed vector, and it is worse than #672 because it is a server
fact, not a client one.** #672 was a stale in-memory flag that the server
correctly overrode. Here, if we bind naively, the server itself would be wrong.

Required: a uniqueness constraint on `original_transaction_id` and an explicit
policy for "this Apple subscription is already bound to household X, and household
Y just presented it." Apple has no notion of un-binding; only we do.

**(ii) `HouseholdSubscription` is a Stripe mirror, field by field.**

`stripe_customer_id`, `stripe_subscription_id`, `stripe_schedule_id`,
`pending_plan`, `cancel_at_period_end` — and two **partial unique constraints**
on the Stripe ids (`models.py:133-144`). There is no `provider` column. Two
options:

| Option | Shape | Trade |
|---|---|---|
| **Extend** `HouseholdSubscription` | add `provider` (`stripe`/`apple`) + `apple_original_transaction_id` + `apple_product_id` | Keeps the OneToOne and the single `is_entitled`. Rows become partly-null by provider. **Recommended.** |
| Separate `AppleSubscription` model | new table, `is_entitled` becomes a resolver over two | Cleaner rows, but now two sources feed one answer and every reader must go through the resolver. More places to get wrong. |

**(iii) The no-stacking invariant is Stripe-only.**

`CHECKOUT_BLOCKING_STATUSES` (`views.py:97-103`) refuses a second Stripe
checkout while `trialing/active/past_due` — because Stripe stacks subscriptions
per customer and `cancel()` only reaches the one the mirror points at.
**Nothing stops an Apple purchase stacking on a live Stripe subscription.** The
same guard must cover the IAP path, in both directions.

**(iv) The web build has no StoreKit.**

We ship an Expo web build (root `vercel.json` → `mobile/dist`), and it is the
Path A bounce host and the manage-subscription destination
(`externalCheckout.ts:41`). **Stripe cannot go away.** Dual-source is not a
transition state; it is the permanent steady state.

### 2.3 The four scenarios you asked about

| Scenario | What should happen | What makes it hard |
|---|---|---|
| **Household has both** (Stripe active + Apple active) | `is_entitled` = OR. **Then actively remediate** — bill-both is a refund incident, not a display bug. Alert, don't silently absorb. | Genuinely reachable: parent subscribes on web, forgets, taps Subscribe on iPhone. §2.2(iii) is the prevention; detection is the backstop. |
| **Apple subscriber cancels** | Apple cancellations happen **in iOS Settings**, not in our app. We learn via ASSN v2 `DID_CHANGE_RENEWAL_STATUS` / `EXPIRED`. Entitlement must persist to `expiresDate`, then lapse. | ★ Our Cancel button (`subscription/index.tsx`) hits `POST /subscriptions/cancel/` → `stripe.Subscription.modify`. For an Apple-provider row that endpoint is **wrong and will raise**. It must become a deep link to `https://apps.apple.com/account/subscriptions`. Same for Resume, Switch-plan, Keep-Annual — all five money paths in `APPLE_311_THIRD_REJECTION_RECON.md §1` need per-provider branching. `is_billing_managed` (`models.py:167-186`) is the existing precedent for "render text, not a control." |
| **Subscribed on web, then reinstalls** | Entitlement is **server-side, keyed to the household**, so login restores it. No StoreKit restore needed. ★ **3.1.3(b) makes this legitimate once IAP exists** — *"may allow users to access content, subscriptions, or features they have acquired… on your web site, **provided those items are also available as in-app purchases within the app**."* | Today that clause is being *violated*; after this work it is being *used*. That is the clause the fourth rejection is about. |
| **Subscribed on Apple, then signs in on web** | Web reads the same server entitlement. Works — *if* the Apple binding wrote to the household. | Fails if binding is device-local. Apple receipt validation **must** be server-side (ASSN v2 + App Store Server API), never "the app says it's entitled." Non-negotiable under the CLAUDE.md money rule: *never gate on client state alone*. |

### 2.4 How `is_entitled` should resolve

```
is_entitled = stripe_entitled OR apple_entitled
```

with `apple_entitled` derived from **server-verified** Apple state
(`expiresDate` in the future, not revoked), never from the client. Fail-closed
on unknown. Keep it as the single property on `HouseholdSubscription` so the
one-definition property in §2.1 survives.

★ And the reconcile backstop already exists as a pattern:
`reconcile_stripe_subscriptions` (`management/commands/`) was written after a
sandbox subscription survived the live cutover reading `is_entitled` **forever**.
An Apple equivalent is owed from day one, not deferred — the failure mode is
identical and we have already been bitten by it once.

---

## 3. StoreKit 2 in Expo with a committed `ios/`

### 3.1 Write our own, or take a package?

**Take `expo-iap`.** Writing our own StoreKit 2 module means owning JWS
verification, the transaction listener, `currentEntitlements`, and the
unfinished-transaction queue — that is the part that produces "the customer paid
and got nothing" bugs, and it is not where our value is.

> ★ **This does not contradict `PLAY_EXTERNAL_CONTENT_LINKS_RECON`**, which said
> *"Do NOT reach for `expo-iap`."* That was about the **billing-program**
> functions (`enableBillingProgram`, `launchExternalLink`) for Play's external
> content links, which `expo-iap` lacks. For **actual IAP** it is the right tool.
> Two different APIs; don't let the earlier line veto this one.

### 3.2 What it pulls in — and the privacy manifest

| Check | Finding |
|---|---|
| Runtime npm deps | **None.** Peer deps only: `expo`, `react`, `react-native`, plus two optional `@amazon-devices/*` peers for Amazon Appstore (not installed unless we ask for them). Verified against the npm registry, v5.6.0, published 2026-09-11. |
| Native iOS | `openiap-apple`, a thin **StoreKit 2** wrapper. StoreKit is a **first-party Apple framework**. |
| Native Android | `openiap-google` → Play Billing Library 9.x. |
| **Privacy manifest** | ★ **This is the good news.** The `#698` problem was that `StripeFinancialConnections` declared `NSPrivacyCollectedDataTypePaymentInfo` and Sentry declared diagnostics, so Apple's **aggregated** report contradicted our empty `NSPrivacyCollectedDataTypes`. StoreKit is Apple's own framework and does not contribute a third-party SDK manifest. **Confidence: medium-high, not verified.** The check is cheap and must be run: build the IPA, then re-run the `reference_privacy_manifest_ipa_check` procedure **including its synthetic positive control**, and confirm the count stays 0/N. Do not accept a clean grep without the positive control. |
| License / maintenance | MIT. ★ The `hyochan/expo-iap` repo was **archived 2026-08-04**; development moved to the OpenIAP monorepo. Not abandoned — relocated, and publishing actively (v5.6.0 three days ago). Still a supply-chain item for the tier-2 checklist. |

### 3.3 ★ The two repo-specific landmines

**(1) The config plugin will not run on iOS.**

`mobile/ios/` is committed and EAS never prebuilds
(`reference_eas_no_prebuild`). `app.json` `plugins` entries and `ios.*` keys are
**inert** for the iOS build. `expo-iap` ships an `app.plugin.js`.
`mobile/android/` is **not** committed, so the same plugin **does** apply on
Android.

What *does* work on iOS: the Podfile uses `use_expo_modules!` +
`use_native_modules!` autolinking (`ios/Podfile:26-45`) and `ios/Pods/` is **not**
tracked (`Podfile.lock` **is**). So the pod itself autolinks on EAS's
`pod install`. Required: `npm i` → `pod install` locally → **commit the
regenerated `Podfile.lock`**.

What may **not** work: OpenIAP's setup docs say *"you must manually enable the
In-App Purchase capability in Xcode after running `npx expo prebuild`."* We never
prebuild. **Unverified whether iOS still requires an explicit capability** — for
modern iOS targets it is largely implicit, but if it is needed it is a
`project.pbxproj` / `HouseHeld.entitlements` edit by hand. `HouseHeld.entitlements`
currently holds **only** `aps-environment`. **Settle this on day one with a
throwaway sandbox build; do not discover it at submission.**

**(2) Deployment-target / SDK skew.**

OpenIAP's validated setup targets **Expo SDK 57 / iOS 16.4+**. We are on **SDK 54**
(`expo: ~54.0.0`, hardcoded `runtimeVersion: exposdk:54.0.0`) with
`platform :ios, '15.1'`. A compatible **older pinned `expo-iap`** is almost
certainly required — 246 versions are published, so the version exists; which one
is an unverified lookup. **Do not let this turn into an SDK 55 upgrade** — that
invalidates every existing dev build (CLAUDE.md).

### 3.4 OTA status

**Binary only.** Native module on the money path. Per
`feedback_native_dep_not_ota` and the CLAUDE.md OTA rule, this forces a binary
cut and **must not** ship via `eas update`. It also lands on top of `main`'s
already-unpublished branded-splash JS, which is another reason this batch rides a
binary.

---

## 4. App Store Connect side

### 4.1 What gets created

One **subscription group** (so monthly ↔ annual are an upgrade/downgrade within
the group, which is what makes Switch-to-Annual an Apple-native operation rather
than our `always_invoice` call), containing:

| Product | Price | Notes |
|---|---|---|
| Monthly | $7.99 | Reference name, product id, duration 1 month, localization, review screenshot |
| Annual | $39.99 | Same. Marks the upgrade tier in the group. |

Per-product requirements: localized display name + description, **a review
screenshot per product**, price tier, and availability. Under design (a), **no
introductory offer** is configured — the $1 stays on Stripe.

★ Apple also requires, **in the binary**, on the screen that sells the
subscription: title, **length**, **price and price-per-unit**, and **functional
links to the privacy policy and Terms of Use (EULA)**. Our legal links 302 to
iubenda (`project_legal_pages_iubenda_redirect`) — verify they resolve from the
purchase screen specifically, not just from Settings.

### 4.2 ★ Does IAP add a review cycle?

**Not an extra cycle — but it adds a way to fail the one we already have.**

- **The first** auto-renewable subscription **must be submitted together with an
  app version.** It is reviewed as part of that binary's review. So it does not
  add a separate round-trip.
- Once approved, **later** products can be submitted independently of a binary.
- ★ **The failure mode to plan for:** products and binary can be rejected
  *separately*. A binary rejection flips the attached IAPs to **"Developer Action
  Needed"**, and they must be **resubmitted alongside the resubmitted binary** —
  people routinely resubmit the binary, leave the IAPs behind, and get
  *"the required binary was not submitted"* or a 2.1 "IAP not present in binary"
  rejection. Given we are at four rejections, budget for this explicitly.
- ★ **Second failure mode:** *"Reviewer cannot complete purchase although sandbox
  works fine."* App Review buys against a **special review environment**, not
  sandbox. Sandbox passing proves less than it feels like it does. Review notes
  must give an exact purchase walkthrough, and the flow must not be blocked by our
  master-PIN gate for a reviewer who does not know the PIN.

### 4.3 Also ASC-side, non-obvious

- **App Store Server Notifications V2** URL must be configured (production **and**
  sandbox) — this is how entitlement stays correct.
- An **In-App Purchase key** (`.p8`) must be generated for the App Store Server
  API. ★ A `.p8` is already loose in the repo root (`AuthKey_ZYS87CN7P3.p8`) —
  that is the ASC API key. The new one must go to Heroku config, never the repo.
  `.gitignore` covers `*.p8`; confirm before creating it.
- **Paid Apps Agreement** must be active and banking/tax complete. `1.0.7` already
  hit an **ASC agreement 403** (`project_binary_1_0_7_testflight`) — check before
  starting, not at submission.

---

## 5. ★ Android knock-on — it does not follow, it inverts

**Short answer: no. Adding Play Billing would cost us money, not save it.**

Google's June 2026 restructure (effective **30 June 2026**, US/UK/EEA):

> "the service fee starts at **10% on your first $1M** (USD) in annual earnings.
> This 10% service fee **also applies to all auto-renewing subscriptions**."
>
> "For transactions that use **Google Play's billing system, an additional
> billing fee applies**… in the United States… the billing fee is set at **5%**."
>
> "For transactions processed via alternative billing or **external web links,
> the billing fee does not apply**."

| Path | Fee | Reporting build | Enrolment |
|---|---|---|---|
| External content links | **10%** | Yes — `externaltransactions` | Yes (~7 days, approval pending) |
| **Google Play Billing** | **15%** | No | No |

So Play Billing does **not** remove the 10%; it **adds 5%**. The "permanent fee
avoided" in the premise is not available — **the 10% is unavoidable either way.**

And the 9–12 days is **not** 9–12 days of remaining work:

- **Phase 1 is already built and released** — `ExternalTransactionReport`,
  `AndroidLinkToken`, migration 0004, `POST /subscriptions/android-link-token/`,
  `reporting.py` (gate, routing, payload, outbox, `drain_outbox`), the drain
  command, 66 tests. #706/#707, v399–v401.
- Remaining: the Play API client (blocked on Play Console permissions — Bryson),
  the Android-only native module for minting link tokens, a Heroku Scheduler
  entry, and the refund mapping. Call it **3–5 days**, not 9–12.

Trading a 3–5 day remaining build for **+5% of Android revenue in perpetuity**
is the wrong trade at any plausible revenue.

**Three further points:**

1. **The COPPA question does not gate it differently.** Play Billing has the
   *same* §312.4(b) defect as IAP — Family Link approval is Google's screen, and
   the approving parent never sees our direct notice. It is not better on COPPA;
   it is the same problem with a different logo.
2. **The $1 would hit the same wall.** Play's intro-offer pricing has its own
   constraints, and consent-charge-on-Stripe + subscription-on-Play reproduces
   design (a) on Android — which is fine, and is what the external-links path
   already gives us with no extra build.
3. ★ **Consumption-only is still the cheap Android escape hatch** and is unaffected
   by any of this (`ANDROID_CONSUMPTION_ONLY_SCOPE.md`). The recommendation there
   — consumption-only first, enrol later — **still stands and gets stronger**,
   because Play Billing is now the most expensive of the three options.

**Recommendation: leave Android on external content links. Do not open Play
Billing.** It is a separate decision from iOS and should not be bundled into it.

---

## 6. Category change to Productivity + dropping the Kids designation

### 6.1 Repo footprint: effectively nil

I grepped `app.json`, `eas.json`, `Info.plist`, and the mobile tree. **There is
no Kids-Category flag, no age-rating declaration, and no category string in the
repo.** Category, age rating, and the Kids designation are **100% App Store
Connect metadata.** The only "kids" strings are marketing copy in
`backend/apps/landing/templates/landing/home.html`.

**So the change itself is zero code.** What it *permits* is a different question.

### 6.2 ★ What must NOT be removed

The 1.3 work is **load-bearing for other reasons**:

| Built for 1.3 | Why it stays |
|---|---|
| `MasterPinGate` on the VPC route | It is the **S-1 PIN** control. Removing it re-opens "kid mode → avatar → 3 taps to a live card sheet." |
| `ParentalGateChallenge` on the signup $1 CTA | Guards a real charge before any master PIN exists. |
| `BirthYearGate` | **COPPA**, not 1.3. Under-13 detection. |
| No child PII to third parties | **COPPA §312.4 / §312.8.** Was never only a 1.3 rule. |
| `@stripe/stripe-react-native` removal | Fixes the aggregated-privacy-manifest contradiction, which is a **3.1.1/privacy** problem independent of 1.3. |

★ **COPPA does not care what App Store category we pick.** The app is still
directed to children in part; every COPPA control stays exactly as-is.

### 6.3 What it genuinely unlocks — and one caution

1.3's *"should not include third-party analytics"* stops applying. That makes
**re-enabling Sentry** a live option — currently disabled in prod
(`TELEMETRY_ENABLED=false`, DSN deleted; `project_sentry_kids_flip`).
**Flagging, not recommending** — it is a separate decision with its own COPPA
review, and `sendDefaultPii: false` plus the scrubber would need re-verifying
before any flip.

★ **One caution on the category change itself.** Guideline 1.3 says: *"once
customers expect your app to follow the Kids Category requirements, it will need
to continue to meet these guidelines in subsequent updates, even if you decide
to deselect the category."* **We have never shipped publicly** — four rejections,
no release — so there are no customers with that expectation. The clause should
not bite. But it is Apple's judgment, and if a reviewer applies it anyway,
nothing in §6.2 changes and we lose only the §6.3 option. Low risk, correctly
priced at zero code either way.

---

## 7. Estimate, and what I am least confident about

### 7.1 Breakdown (design (a), iOS only, Android unchanged)

| # | Workstream | Days | Notes |
|---|---|---:|---|
| 1 | **Spike: dependency + capability + SDK-54 pin** | **1–2** | ★ Do this *first, alone*. Pin a compatible `expo-iap`, `pod install`, commit `Podfile.lock`, settle the IAP-capability question (§3.3), one throwaway sandbox build that completes one purchase. **If this spike overruns, every number below is wrong.** |
| 2 | Backend: provider column, Apple binding, migration | 2 | `provider`, `apple_original_transaction_id` (+ unique constraint), `apple_product_id`. Extend `is_entitled`. |
| 3 | Backend: ASSN v2 endpoint + JWS verification | 3 | Apple's `app-store-server-library` (PyPI 3.1.2 — `PyJWT`, `cryptography`, `pyOpenSSL`, `requests`; supply-chain review needed). Signature verification, cert chain, the 10+ notification types that move entitlement. |
| 4 | Backend: $1 decoupled to a standalone PaymentIntent | 2 | §1.6. Partial revert of the retired $0.50 flow; re-point `payment_intent.succeeded` from no-op to the consent stamp; keep idempotency + row lock + immutable audit. **Money + COPPA path.** |
| 5 | Mobile: purchase, restore, transaction listener | 3 | `(setup)/payment.tsx` and `(admin)/subscription/subscribe.tsx`. Unfinished-transaction queue is where the "paid, got nothing" bugs live. |
| 6 | Mobile: per-provider branching on all 5 money controls | 2 | Cancel/Resume/Switch-Annual/Switch-Monthly/Keep-Annual → Apple deep link or explanatory text. Extend the `is_billing_managed` precedent. |
| 7 | Reconciliation: both-providers detection + Apple reconcile command | 2 | §2.3. Mirrors `reconcile_stripe_subscriptions`. Owed day one, not deferred. |
| 8 | Tests (tier 2: full) | 3 | Backend money/COPPA/entitlement coverage to hold the 75% gate; RNTL for the purchase surfaces. |
| 9 | ASC setup, sandbox walk, review notes, binary cuts | 2–3 | §4. Plus the IPA privacy-manifest re-verify **with positive control**. |
| | **Total** | **20–22 working days** | ~4–4.5 calendar weeks at one PR in flight |

**Excluded** (deliberately, so the number isn't quietly optimistic): App Review
round-trips, Leke's device gates (real sandbox purchase, restore, cancel-in-Settings
→ lapse), Play work, the Sentry decision, and the branded-bounce-domain work still
HELD on the Play critical path.

★ **This is meaningfully larger than the 8–10 days of the Android
consumption-only scope.** The July recon called Path B *"large + broken twice"*;
one of those breaks (the $1) is solved by design (a), the other (entitlement
rework) is real and is items 2/3/7 above.

### 7.2 ★ What I am least confident about — ranked

1. **★★★ That adding IAP actually cures the rejection.** This is the one that
   worries me. Four rejections, and the stated reason has *moved each time*
   ("isn't available to purchase using IAP" → "can be purchased using payment
   mechanisms other than IAP" → now the fourth). The 3.1.3(b) reading is strong
   and I quoted it verbatim in §2.3 — but **I have not seen the fourth
   rejection's actual wording**, only your summary. If the live objection is
   really 1.3, or the $1 itself, or something in the aggregated privacy report,
   then 20 days of IAP work does not fix it. **Before authorising the build:
   paste me the verbatim fourth rejection, and consider one App Review reply
   asking which clause — that is days, against weeks of build.**
2. **★★ That (a)'s $1 survives review.** §1.6. The argument is good and the copy
   already frames it as verification. But it is the same team, the same
   guideline, a fifth look. I would put this at "probably fine, would not bet the
   quarter on it." **If it fails, the only remaining shape is $1 pay-up-front for
   one month (§1.4) — a product change requiring Bryson.**
3. **★★ The COPPA verdict itself.** I have given you the strongest version of both
   readings and a defensible lean. I do not think it is settled, and I am not
   qualified to settle it. **The §312.4(b) direct-notice/Ask-to-Buy defect is the
   specific thing to put in front of counsel** — it is sharper and more answerable
   than "does IAP count as a monetary transaction."
4. **★ The iOS capability / SDK-54 pin (§3.3).** Unverified both ways. Cheap to
   settle, which is why it is item 1 in the estimate — but if `expo-iap` has no
   SDK-54-compatible release, the options are an SDK upgrade (forbidden without a
   new dev build) or our own module (+5–8 days), and the total moves a lot.
5. **★ That `expo-iap` adds no privacy-manifest declaration.** Medium-high
   confidence from reasoning (StoreKit is first-party), **not verified against a
   built IPA.** Given `#698` was caused by exactly this class of thing, and given
   `reference_privacy_manifest_ipa_check` documents two separate false-clean
   traps, treat this as unverified until a real IPA says otherwise.
6. **The Google fee numbers (§5).** The 10%-plus-5% structure is quoted from
   Google's own June 2026 developer blog and corroborated by the external-content-links
   help page. A third Google support page returned older "around 30%" framing,
   which I read as stale content rather than a contradiction — **but the
   conclusion is directional and large (10% vs 15%), so it survives moderate
   error in the exact numbers.**

---

## 8. ★ ADDENDUM — the verbatim 4th rejection (added 2026-09-14, after §1–7)

Submission `237c62be-e49c-4761-81c9-959af714bc7d` · reviewed 2026-09-10 ·
version **1.0.5 (1.0.14)** · devices **iPhone 17 Pro Max** and iPad Air 11-inch (M3).

### 8.1 Parsing the preamble

> "Not we understand the nature of the 3.1.1 (a) but the app in review is not a
> reader and that rule applies to call-to-action links that lead the user outside
> of the app for purchasing content. In this case being in the US, the app still
> needs to have In-App Purchase implemented as well as having a purchase mechanism
> on your end which falls in compliance with the App Store guidelines."

The reviewer is rejecting a **3.1.1(a) defence** and doing it correctly:

1. **3.1.1(a) is about links, not about exemption.** Verbatim, it permits
   "buttons, external links, or other calls to action" — it never says an app
   that links out is relieved of offering IAP.
2. **The only clause that exempts an app from IAP is 3.1.3(a), Reader Apps**, and
   they are telling us we are not one. Verbatim, a reader app is one that lets a
   user "access previously purchased content or content subscriptions
   (**specifically: magazines, newspapers, books, audio, music, and video**)."
   A chore-delegation app is plainly outside that list. **The reviewer is right
   and there is no counter-argument available.**
3. **Next Steps names 3.1.3(b)** — the clause quoted in §2.3: web-acquired
   subscriptions may be honoured in-app *"provided those items are also available
   as in-app purchases within the app."*

★ **This closes the recon's #1 uncertainty (§7.2).** There is no clause under
which HouseHeld is exempt from offering IAP. Adding IAP is not a gamble on a
reading; it is the named remedy.

★ **And note what is *not* the complaint.** The 3.1.1 body sentence — "can be
purchased in the app using payment mechanisms other than In-App Purchase" — is
**identical to the third rejection's**, even though `#698` removed the in-app
charge (Switch-to-Annual → browser). The preamble settles which it is: they
explicitly accept call-to-action link-outs. So that line is the canned 3.1.1
template paragraph, and the operative complaint is the **absence of IAP**, not a
surviving in-app charge. `#698` did its job. Re-auditing for another in-app charge
is cheap insurance, but nothing here indicates one.

### 8.2 Q1 — does "as well as having a purchase mechanism on your end" let the web checkout stay?

**Yes for the architecture. No as a blessing of ours.**

"…needs to have In-App Purchase implemented **as well as** having a purchase
mechanism on your end **which falls in compliance** with the App Store guidelines."

The coexistence is confirmed: IAP **and** our own mechanism, side by side. That is
exactly design (a)'s shape, and it is consistent with 3.1.1(a) (US storefront,
no entitlement) plus 3.1.3(b) (honour web purchases if also sold as IAP).

★ But *"which falls in compliance"* is a **restrictive clause, not an
endorsement.** It states a condition our mechanism must satisfy; it does not
assert that it currently does. **It validates the architecture and says nothing
about the $1.** Uncertainty #2 in §7.2 is unchanged — arguably slightly raised,
since they have now flagged the condition in writing.

### 8.3 Q2 — the iPhone 17 Pro Max in the device list

**Agreed, the compatibility-mode theory is dead. I would go further: the iPad
entry was never a usable signal in either direction.**

Verified in-repo:

| Commit | Date | `TARGETED_DEVICE_FAMILY` |
|---|---|---|
| `79b7f39` / `e03858b` (#674) | 2026-08-26 | `"1,2"` → **`"1"`** |
| `39349af` (#698) | 2026-09-07 | `"1"` → `1` (reformat only, semantically identical) |

So the reviewed build (1.0.5 (1.0.14), from `#698`/`#699`) was **iPhone-only**.
Apple listing an **iPad Air 11-inch (M3)** for an iPhone-only app means they ran
it in **iPad compatibility mode** — routine, and it means that entry could never
have carried evidentiary weight. ★ It also confirms the `#674` iPad drop landed
correctly and is not an open item.

**What the iPhone entry changes:** nothing in the recommendation, one thing in
confidence. They saw the app natively on current hardware and objected — and the
objection is **factually correct**: there is no IAP. It removes the last
"they misread our app" explanation and pushes §7.2's #1 risk down.

### 8.4 The 1.3 text — three things

1. **Apple *instructs* the removal** ("please resubmit the app without the Kids
   category designation"). Bryson had already approved it; it is now not a
   judgment call. ★ And §6.3's caution is **void**: 1.3's "continues to apply even
   if you deselect the category" turns on customers expecting it — we have never
   shipped publicly, and Apple itself is directing the removal.
2. ★ **It is zero code and it does not depend on the IAP work.** 1.3 is cured by
   an ASC metadata change alone. It ships on the next submission; it does not wait
   4–5 weeks behind StoreKit.
3. ★★ **THE TRAP, written down deliberately.** Apple characterises the app as
   *"for adults to manage their kids"* with *"the kids part … a minor feature."*
   **That is Apple's marketing-category judgment and it has no bearing on COPPA.**
   COPPA attaches on being directed to children **or actual knowledge** of
   under-13 users — we collect DOB and create child profiles, so we have actual
   knowledge. **Every control in §6.2 stays exactly as-is.** Recorded because
   "Apple says it's an adult app" is precisely the sentence that later gets used
   to justify relaxing a gate.

### 8.5 ★★ Q3 — does the verbatim text move the estimate? Yes, upward

Not because of anything Apple added, but because it converts a problem I
deferred into a **day-one design decision**: **the $1 forces a double payment
interaction on the IAP path.**

Today signup is **one** Stripe Checkout — $1 one-time + $0 trialled recurring on
one invoice (§1.1). Under design (a) the recurring line moves to Apple, so a new
iOS user's path becomes:

1. link out to Stripe, pay $1 (consent), return to the app, **then**
2. Apple's purchase sheet for $7.99/mo.

★ **That is the double interaction Bryson rejected** when it was
$0.50-VPC-then-subscribe. §7.1 item 4 scoped the *backend* decoupling but not the
funnel consequence or the choice. Three ways out:

| | Shape | Cost / catch |
|---|---|---|
| **a1** | $1 on Stripe always, then IAP for the subscription | Double interaction at signup. **+1–2 days** funnel/UX. Bryson must re-accept what he previously rejected. |
| **a2** | $1 on Stripe always; subscription via IAP **or** web link-out, user's choice | Matches the preamble most literally ("IAP **as well as** a mechanism on your end"). Double interaction on the IAP leg only. **+2–3 days** — two funnels, plan-parity logic. |
| **c** | **Differential product by platform**: web = "$1 / 7 days, then $7.99"; IAP = "$7.99/mo, no trial, no $1" | No double interaction. But VPC on the IAP path then rests on the **$7.99 IAP charge**, reopening the §312.4(b) Ask-to-Buy defect (§1.3). **+2–3 days**, and needs **both** Bryson (pricing) and counsel (COPPA). |

★ **Price parity is not required, which helps (c).** Apple's own External Purchase
Link Entitlement text contemplates items being *"available for a comparatively
lower price"* on the developer's site. So a cheaper/trial-bearing web offer is not
per se an Apple problem — it is a product and COPPA question.

★ **And 3.1.3(b) parity is satisfied on the reading I would defend:** "those
items" are the **$7.99/mo and $39.99/yr subscriptions**, both of which become
IAPs. The $1 and the 7-day trial are **pricing/promotion on the web leg**, not
separate items. Defensible, not risk-free.

**Revised estimate: 22–26 working days** (from 20–22). Delta = **+2–4 days** for
funnel reconciliation and per-path consent branching. Everything else in §7.1
stands, and item 1 is still the spike that must run first and alone.

★ **What comes *off* the plan:** §7.2's recommendation to reply to App Review
asking which clause. **They have answered.** That saves a review round-trip in
calendar time, not dev days.

### 8.6 Revised confidence (supersedes §7.2's ranking)

| Was | Now |
|---|---|
| **#1 — does IAP actually cure the rejection?** | ★ **Dropped to low.** They named 3.1.3(b), stated IAP is required, accepted link-outs, and closed the reader-app route. This is as explicit as App Review gets. |
| #2 — does (a)'s $1 survive? | ★ **Now #1**, and merged with the a1/a2/c choice above. Unchanged by the text, mildly raised by *"which falls in compliance."* **Bryson's and counsel's call, not mine.** |
| #3 — the COPPA verdict | Unchanged. Still the §312.4(b) Ask-to-Buy question for counsel. |
| #4 — iOS capability / SDK-54 pin | Unchanged. Still the day-one spike. |
| #5 — `expo-iap` privacy manifest | Unchanged. Still unverified until a real IPA says otherwise. |

---

## 9. ★ SPIKE RESULTS — §7.1 item 1, executed (2026-09-14)

Branch `spike/expo-iap-capability-spike`, commit `7cba02a`. Dependency pinned,
`Podfile.lock` regenerated and committed. **No app code calls expo-iap.**
Supersedes §3.3's open questions and §7.2's items 4 and 5.

### 9.1 Version — **`expo-iap@5.6.0` (latest)**, determined by building, not by changelog

★ **Compatibility could not be read off metadata, and the obvious signals are
all decoys:**

| Signal | What it says | Verdict |
|---|---|---|
| `peerDependencies.expo` | `"*"` on **all 246** versions | Useless |
| Podspec `s.platforms` | `:ios => '13.4'` on **every** version, latest included | Not the constraint. The podspec carries a comment: *"DO NOT MODIFY iOS platform version from 13.4 … The iOS 15.0+ requirement is enforced at build time in source code via `@available` annotations."* Our 15.1 clears StoreKit 2's 15.0 floor. |
| Publish date vs SDK window | SDK 54 = 2025-09-10 → SDK 55 = 2026-02-25 | Suggestive only |
| `s.dependency 'ExpoModulesCore'` | **unversioned** | ★ This is why only a build answers it: CocoaPods resolves to whatever we have (3.0.29), so an ABI mismatch surfaces as a **Swift compile/link error**, never as a resolution failure. |

**So I built both ends of the range.** Both succeed:

| | 3.4.9 (last release while SDK 54 was current) | **5.6.0 (latest)** |
|---|---|---|
| Release build | ✅ | ✅ |
| `ExpoIapModule : ExpoModulesCore.AnyModule` witness tables in binary | ✅ | ✅ |
| Listed in generated `ExpoModulesProvider.swift` | ✅ | ✅ |
| `initConnection()` at runtime | ✅ `true` | ✅ `true` |
| `getStorefront()` at runtime | — | ✅ **`"USA"`** (real StoreKit round trip) |
| Manifests declaring a data type | 0/12 | 0/12 |

**Pinned 5.6.0**: identical results, and it is the maintained line (the
`hyochan/expo-iap` repo is archived → OpenIAP monorepo, still publishing).
3.4.9 is the proven fallback if 5.6.0 ever regresses.

★ **Migration fact for the build:** 3.x → 5.x renamed the purchase request
platform key **`ios` → `apple`**. Caught at runtime by the spike harness:
`requestPurchase({request:{ios:{sku}}})` fails on 5.6.0 with the library's own
validation error naming the expected `apple` shape. Any code written against a
3.x example will fail this way.

### 9.2 ★ Capability — **none needed. No entitlement, no pbxproj capability edit.**

Two independent confirmations:

1. **The plugin's own source.** `plugin/build/withIAP.js` → `withIapIOS()` does
   exactly two things: adds the CocoaPods CDN source to the Podfile, and removes
   a stale local-OpenIAP pod entry. **It touches neither entitlements nor
   pbxproj.** The only entitlements it can ever write live in
   `withIosAlternativeBilling.js` and are
   `com.apple.developer.storekit.external-purchase*` — the **External Purchase**
   programme, gated on an explicit `countries` option. ★ **That is not what we're
   doing and must stay off.**
2. **Apple DTS, verbatim:** *"`com.apple.developer.storekit` isn't a real
   entitlement, and there is no In-App Purchase entitlement … implementing
   In-App Purchase doesn't require an In-App Purchase entitlement."* The
   capability is enabled by default for an **explicit** App ID — ours
   (`com.benmore.househeld`) is explicit by construction, since `aps-environment`
   requires one.

`HouseHeld.entitlements` is therefore **unchanged** — still only
`aps-environment`. **The "enable it in Xcode after prebuild" instruction in
OpenIAP's docs is a no-op for iOS and does not apply to us.**

★ **The plugin not running on iOS turns out to be a benefit, not a risk.** From
3.4.13 the podspec conditionally pulls `OnsideKit` on `ENV['EXPO_IAP_ONSIDE']`,
which **only the plugin sets**. Verified on the 5.6.0 binary: `otool -L` names no
Onside, and **0** OnsideKit symbols. The extra marketplace SDK cannot reach our
binary.

★ **`pod install` DOES modify `project.pbxproj`** — two lines, adding
`openiap-versions.json` to the `[CP] Copy Pods Resources` input/output paths.
Resource bookkeeping, not a capability. Committed so the tree matches what
`pod install` produces. That 63-byte file (version numbers only) ships inside
the `.app`.

### 9.3 Privacy manifest — **clean, with the documented controls fired**

Followed `reference_privacy_manifest_ipa_check` exactly. Trap 1 (zsh
word-splitting) avoided by doing it in Python over `os.walk`; trap 2 (the plural
container key `NSPrivacyCollectedDataTypes` matching innocent manifests) avoided
by keying on the **singular** `<key>NSPrivacyCollectedDataType</key>`.

```
positive control -> ['NSPrivacyCollectedDataTypeCrashData']   PASS (fired)
negative control -> []                                       PASS (silent)
built .app: 12 manifests scanned, 0 declaring
```

★ **12 is the same denominator as the 1.0.14 baseline (0/12).** expo-iap and
openiap add **zero** manifests. Corroborated structurally: the `openiap` pod is
**16 Swift source files + LICENSE + README** — no binary xcframework, no bundled
SDK — and it uses **no required-reason APIs**, which is why our committed
`PrivacyInfo.xcprivacy` came back **byte-identical** after the aggregation step ran.

★ Still owed, per the memory's own warning: re-run this on a **real EAS IPA**.
A simulator `.app` is the right aggregation input but is not the artefact Apple
scans.

### 9.4 ★ Purchase — partially proven; the completing purchase is Leke's gate

**What ran:** a throwaway harness (since removed; `_layout.tsx` restored) in a
Release simulator build.

| Call | 5.6.0 result |
|---|---|
| `initConnection()` | ✅ `true` |
| `getStorefront()` | ✅ **`"USA"`** |
| `fetchProducts([monthly, annual])` | `count: 0` |
| `requestPurchase(...)` | validation error (3.x `ios` key — see §9.1) |
| `getActiveSubscriptions()` | `count: 0` |

★ **`getStorefront() -> "USA"` is the real proof**: a genuine value returned from
StoreKit, through openiap, through the Expo module bridge, into JS — on SDK 54.
The native path works.

**Why no completed purchase, stated plainly:** zero products exist to buy.
Products require **either** a `.storekit` Configuration file — which is attached
by **Xcode's scheme runner**, a GUI mechanism (`simctl` has no `storekit`
subcommand; `-StoreKitConfigurationFilePath` as a launch argument does nothing;
`StoreKitTest.framework` is an XCTest-only API, `SKTestSession`) — **or** real
ASC products plus a Sandbox Apple Account on a physical device. **All three of
those are CC-can't per CLAUDE.md** (browser/console steps, iOS device
verification).

**So the completing purchase moves to Leke's device gate**, unchanged from where
CLAUDE.md already puts it. Runbook: create the two subscriptions in ASC → create
a Sandbox tester → sign in on device → run a build with the purchase surface.
**★ Nothing in the spike is blocked on it**, because the risk it would retire
(module doesn't work on SDK 54) is already retired by §9.1.

### 9.5 ★ A pre-existing defect found on the way — not caused by expo-iap

**`Debug` iOS builds of this repo do not link, with or without expo-iap.**
28 undefined symbols, all RN Fabric debug-introspection
(`facebook::react::Props::getDebugProps`, `DebugStringConvertible` vtable,
`VTT for YogaStylableProps`), referenced from `libExpoModulesCore.a`,
`libRNScreens.a`, `libRNGestureHandler.a`, `libRNDateTimePicker.a`,
`libreact-native-safe-area-context.a`, `libRNWorklets.a`,
`libexpo-dev-launcher.a`, `libexpo-dev-menu.a`.

**Attribution is unambiguous: 0 of the 28 are referenced from `ExpoIap` or
`openiap`.** Root cause: the Podfile sets `RCT_USE_PREBUILT_RNCORE=1`, and the
prebuilt `React.framework` defines **3758** symbols but **zero**
`DebugStringConvertible` / `getDebugProps` — it is release-stripped, so a Debug
app build referencing those symbols cannot link. **Release builds are
unaffected** (proven four times here). Nobody has hit it because everything
ships via EAS Release.

Not in scope to fix. Logged because the next person to try `npx expo run:ios`
will hit it and will suspect their own change. The likely remedy is
`ios.buildReactNativeFromSource: true` in `Podfile.properties.json` — **untested.**

### 9.6 What this does to the estimate

**§7.1 item 1 is done and came in at the low end (≈1 day, inside the 1–2 day
allowance).** Its two open questions are now closed answers, not risks. The
remaining **21–25 days** of §8.5's 22–26 stand unchanged — the spike retired
risk, it did not remove downstream work.

**§7.2 / §8.6 risk list updates:** item 4 (capability / SDK-54 pin) → **closed**.
Item 5 (privacy manifest) → **closed at the `.app` level; owed on a real IPA.**
The top two risks are untouched, because they are Bryson's and counsel's, not
engineering's.

---

## 10. ★ PHASE H — three approval gates (design a1), 2026-09-14

Design **a1** locked by Leke: $1 stays on Stripe as VPC; $7.99/$39.99 become
IAPs with a **7-day free trial on the Apple side** (shape pending Bryson).
Parent authorises twice, is charged once. **Nothing below is implemented.**

### 10.1 Gate A — the Apple-binding collision policy

**Keys available.** `originalTransactionId` (stable across renewals, Apple-ID
scoped, the series key) · `appAccountToken` (a UUID **we** set at purchase,
carried into the transaction, renewals and ASSN — Apple's designed
account-linking field; `expo-iap@5.6.0` exposes it on both request and result) ·
`transactionId` (per transaction).

**Proposed columns on `HouseholdSubscription`** (extend, not a new model, so the
single `is_entitled` survives):

| Column | Notes |
|---|---|
| `provider` | `stripe` \| `apple`, default `stripe` |
| `apple_original_transaction_id` | **partial unique**, same idiom as `unique_stripe_subscription_id` |
| `apple_account_token` | `UUIDField`, unique, nullable |
| `apple_product_id` | |
| `apple_expires_at` | drives `apple_entitled` |
| `apple_is_revoked` | refund/revoke |
| `apple_auto_renew` | for the cancel-state UI |
| `apple_environment` | ★ `Sandbox` \| `Production` |

★ **`apple_environment` is not bookkeeping.** ASSN v2 carries `environment`, and
a **Sandbox** notification must never entitle a production household. Direct
analogue of `reference_stripe_pk_test_on_production`. Fail-closed: unknown
environment never entitles.

★ **`apple_account_token` is a freshly minted UUID4, NOT `household.id`.**
Tempting to reuse (already a UUID) and wrong: it would ship an internal
identifier to Apple and into client-visible transaction data, and it could never
be rotated to break a binding. **Minted once per household and stable** —
deliberately not per-purchase, because of the documented StoreKit bug where
`appAccountToken` returns a stale first value on later purchases. With a stable
per-household token, that bug is harmless: the stale value is the correct value.

**The policy — "first bind wins; transfer is explicit; never double-entitle."**

| # | Rule | Why |
|---|---|---|
| **1** | **Binding is written only from a JWS-verified transaction** (ASSN payload, or a client-presented signed transaction verified server-side). The client may *trigger* a bind, never *assert* one. | Directly answers "it's a server fact, not a client one." A device-local `currentEntitlements` read may **only** trigger a server sync — it must never set `isEntitled`. That is the #672 bleed, one layer down. |
| **2** | **Bind on first verified transaction.** No row holds `X` → bind to the household from `appAccountToken`, else the authenticated caller's household. Row already holds `X` **for this household** → idempotent no-op. | The no-op branch is the renewal path; it must be silent and cheap. |
| **3** | ★ **Collision → REFUSE + ALERT. Never auto-transfer.** `X` held by household A, household B presents it: do **not** entitle B, do **not** un-entitle A. Write an immutable conflict audit row (A, B, `X`, source, time) and alert. Return a specific error to B. | Auto-transfer is the abuse vector **and** it would silently strip a paying family's access through no action of their own. **Silently moving an entitlement is worse than refusing.** |
| **4** | ★ **`appAccountToken` is a hint, never the key.** Resolution order: `apple_original_transaction_id` → `appAccountToken` → authenticated caller. Never the reverse. | The staleness bug above, plus transactions that legitimately arrive with no token (renewals predating the field, restores, Ask-to-Buy edges). |
| **5** | **Unbinding is explicit and audited.** No implicit unbind, ever. | |
| **6** | ★ **Full-account deletion releases the binding** (+ audit row). | Otherwise a deleted household permanently locks that Apple ID out of the product. Same family as `project_child_deletion_chore_orphans`. Re-bind abuse is bounded: each cycle destroys a household, and Apple still bills one subscription entitling one household at a time. |
| **7** | **`is_entitled` stays one property, fail-closed.** `stripe_entitled or apple_entitled`; `apple_entitled` = `apple_expires_at` in future **and** not revoked **and** environment matches. Unknown → `False`. | Preserves §2.1's single definition. |
| **8** | **No cross-provider stacking.** Refuse a Stripe checkout when Apple-entitled, and surface "already subscribed" before the purchase sheet. If an Apple purchase lands anyway: **entitle it** (money moved — honour it), flag for reconciliation, guide the parent to cancel one. | We cannot block Apple's flow server-side; `CHECKOUT_BLOCKING_STATUSES` must cover both directions. |

★ **The most likely real-world collision is not abuse — it is a duplicate
signup.** A parent who forgets their password and creates a second HouseHeld
account on the same Apple ID hits Rule 3. So the refusal copy must point at
**account recovery first**, support second — not read as an accusation.

### 10.2 Gate B — supply-chain review: `app-store-server-library`

| Check | Finding |
|---|---|
| Publisher | **`github.com/apple/app-store-server-library-python`** — Apple org, MIT, 266 stars, 19 releases since 2023-06-08, latest **3.1.2** (2026-06-01). Actively maintained. |
| ★ PyPI provenance | **No attestations, no trusted-publishing provenance.** PyPI metadata also has `project_urls: null` and no author — **PyPI itself gives no link back to Apple.** The name↔org association is by reputation, not cryptography. **Mitigation: exact version pin + `uv.lock` hashes.** |
| Already in our tree | `PyJWT 2.13.0` ✓ · `requests 2.33.0` ✓ · `attrs 25.4.0` ✓ · `certifi` ✓ |
| **New transitive** | `cryptography>=43` (PyCA, Rust core — ubiquitous, heavily audited) · `pyOpenSSL>=23.1.1` (PyCA, thin OpenSSL wrapper, being superseded by `cryptography`) · `cattrs>=23.1.2` (attrs ecosystem) · ★ **`asn1==3.2.0`** |
| ★ The one to watch | **`asn1` is pinned EXACTLY** (`==3.2.0`) while upstream is at 3.3.0. It is `andrivet/python-asn1`, MIT, small and niche. A hard pin on a low-profile package is the classic supply-chain soft spot. Apple's pin is deliberate, and we cannot loosen it. **Flag, don't block** — but it is the package to watch on any advisory feed. |
| ★ Not in the package | **Apple's root certificates are NOT bundled.** `SignedDataVerifier` requires the caller to download them from the Apple PKI site and pass them in. So we must **commit Apple Root CA certs (or fetch-and-pin) and own a rotation plan.** Nobody would guess this from "pip install", and it is a real build item. |
| Alternative considered | Hand-roll JWS + x5c chain verification on `cryptography` alone, avoiding 3 of the 4 new packages. **Rejected:** chain validation against Apple's root is security-critical crypto on a money path, and CLAUDE.md's security posture is against hand-rolling it. Apple's library also gives the App Store Server API client we need later anyway. |

**Recommendation: approve**, conditional on — exact version pin, `uv.lock`
hashes committed, root certs handled explicitly, and `asn1` noted in the
dependency-watch list.

### 10.3 Gate C — ★ proposed disclosure copy

**Why this copy must change at all — it is load-bearing, not cosmetic.**

Under a1 the **$1 no longer buys the week; Apple's trial is free.** So every
string that says the $1 buys the first week is now (a) factually wrong and, more
seriously, (b) **an assertion that we sell access outside IAP** — the exact
thing we have been rejected for four times (§1.6). Two phrases do this today:
`"$1 today for the first week"` and `"$1 charge to start your 7-day trial"`.

★ **Second forced change: cancellation moves to Apple.** "cancel anytime in
Settings → Subscription" points at *our* in-app Settings. An Apple-billed
subscription is cancelled in **iOS Settings → Apple Account → Subscriptions**.
Copy that sends a parent to the wrong place is wrong on consumer-protection
grounds, not just imprecise.

★ **Recommendation: KEEP the `/free/i` ban.** Four reasons: day-one out-of-pocket
is still **$1**, so "free trial" beside "$1 today" reproduces exactly the
contradiction the ban was created to kill; the house idiom already exists
("nothing more to pay", used in the plan-switch dialogs); Apple requires price,
duration and auto-renew disclosure, **not** the word "free"; and — decisively
while **Bryson is still confirming the trial shape** — copy that avoids "free"
survives the trial becoming paid-up-front, copy that says "free" breaks.
*Honest counter:* the subscription trial genuinely is free now, so avoiding the
word is slightly coy. "Nothing more to pay" is clearer than "free" anyway.

| # | Screen | Current (pinned byte-exact) | **Proposed** |
|---|---|---|---|
| 1 | payment hero, monthly | "We charge a non-refundable $1 today to verify your card and confirm parental consent. Your subscription renews at $7.99/month after the 7-day trial — cancel anytime in Settings." | "We charge a non-refundable $1 today to verify your card and confirm parental consent. It does not pay for your subscription. Your 7-day trial costs nothing more, then the App Store charges $7.99/month — manage your subscription in Settings." |
| 2 | payment hero, annual | …"$39.99/year after the 7-day trial"… | same as #1 with **$39.99/year** |
| 3 | payment caption | "Non-refundable · first-week trial · cancel anytime in Settings → Subscription" | "Non-refundable · parental consent only · not a subscription payment" |
| 4 | intro | "A non-refundable $1 today for the first week, then $7.99/month. Cancel anytime." | "A non-refundable $1 today confirms parental consent, not a subscription payment. Your 7-day trial costs nothing more, then $7.99/month." |
| 5 | account | /Verify your card with a non-refundable \$1 charge to start your 7-day trial\./ | "Verify your card with a non-refundable $1 charge to confirm parental consent." |
| 6 | account | /\$7\.99\/month subscription isn.t charged until the trial ends/ | ★ **UNCHANGED** — still accurate and implies nothing about what the $1 buys. Fewer edits to approved copy is better. |
| 7 | labels | "Today" · "$1.00" · "After day 7" · "$7.99 / month" · "$39.99 / year" | ★ **UNCHANGED** — all still correct. |

★ Verified: no proposed string contains `free` in any casing
("nothing more to pay", "costs nothing more", "non-refundable" → `refund`, not
`free`). **The `/free/i` assertions stay and still pass.**

★ **APPROVED 2026-09-14 with one amendment (Leke):** the cancel path uses
**Apple's own phrasing — "manage your subscription in Settings"** — rather than
invented wording on a screen that has been reviewed five times. The real path is
Settings → [name] → Subscriptions, and "manage" covers cancel. Row #1/#2 above
reflect the amendment. Everything else approved as proposed, **including keeping
the `/free/i` ban.**

`SetupFunnelChargeDisclosure.test.tsx` must be updated **in the same commit** with
the new literals — that is the point of pinning them.

### 10.4 ★ The migration, and a decision it forces

Per `DEFERRED.md` §"CORRECTION (2026-09-08, #707)": a pre-merge
`heroku run python manage.py migrate` is a **guaranteed false pass** — `heroku
run` boots from the *current release's slug*, which predates the migration, so it
prints `No migrations to apply.` and measures nothing. The shape that works:

```bash
git fetch origin
git push heroku origin/develop:main                      # ONE release, applies it
heroku releases:output vNNN --app househeld-prod-api     # grep "Applying", NOT "migrat"
heroku run "python manage.py showmigrations subscriptions" --app househeld-prod-api
# then merge the release PR; both phases must log "No migrations to apply."
```

★ **But DEFERRED.md also says the real fix — retiring one of the two deploy
mechanisms — "should happen BEFORE the next migration, so the next one needs no
workaround at all. Still Leke's call." This is the next migration.** Either
retire `deploy-backend.yml` first, or accept the three-release workaround again.
Flagging it now rather than at release time.

---

## 11. ★ ITEM 5 — the purchase-flow state model (approved 2026-09-14, built)

★ **Written down because it was not.** This model was proposed and approved in
conversation during the previous session but never persisted, so the next session
was told to "read the state model in the recon doc" and found §1–10 with no such
section. That is the failure this section exists to prevent.

### `(setup)/payment.tsx` — `idle | redirecting | activating | consented`

`consented` is new. It means **the $1 has settled but no subscription exists
yet** — the direct consequence of a1 splitting one purchase into two.

★ **It reads SERVER state, never local**, via a new `consent_recorded` boolean on
`HouseholdSubscriptionSerializer`. A parent who paid the $1 and closed the app
returns on a cold launch with no client memory at all; the server flag is the
only thing that stops them being charged a second time for consent they have
already given. Deliberately a boolean rather than `coppa_consent_at` — the client
needs "does consent exist", not the audit timestamp.

| Reached by | Screen |
|---|---|
| Cold launch after abandoning between steps | `consented` |
| Returning from the browser having paid the $1 (iOS) | `consented` |
| Cancelling Apple's sheet | `consented` + "You haven't started your subscription yet." |
| Cancelling the $1 in the browser | `idle`, nothing charged |

★ **The routing subtlety that caused a real bug during the build:** the
foreground-return handler decides success by **polling entitlement**, so
`ecOutcome === 'success'` means the household genuinely IS subscribed. Diverting
that branch to `consented` stranded a paying customer on a buy-screen. The
`consented` hand-off belongs in the NOT-entitled branch, which on iOS is the
expected outcome of step one. Caught by `criterion 4: safety net`.

**Return handoff:** automatic by two independent paths — the `househeld://`
deep link, and an `AppState` re-foreground fallback. The bounce page's button is
a third, tap-based fallback. Unchanged from Path A.

**CTAs:** step one `Pay $1 to continue` (was `Pay $1 and start trial` — the $1 no
longer starts the trial, Apple does). Step two **`Continue to the App Store`**,
deliberately not "Start your 7-day trial": Apple's sheet is what starts it, and
we must not promise a price the sheet could contradict.

★ **Escape hatch, not a dead end:** `consented` carries a "Use the web instead"
link to the Stripe path, for anyone who cannot or will not complete an IAP.

### `(admin)/subscription/subscribe.tsx` — two options, both kept

**"Subscribe with Apple"** (iOS only) and **"Subscribe on the web"** (the
existing Stripe link-out, labelled `Continue` when IAP is unavailable). No
consent step — any household here already completed the $1.

★ **Both stay**, per Apple's own wording on the fourth rejection: *"In-App
Purchase implemented as well as having a purchase mechanism on your end."*
Removing the web path would also break the Expo web build and Android outright —
neither has StoreKit.

### The disclosure block

Apple requires title, length, price, **price-per-unit**, auto-renew and
**functional** legal links on the screen that sells the subscription. One
component (`SubscriptionLegalDisclosure`) so the two purchase surfaces cannot
drift. Annual carries a second figure because price and price-per-unit differ
there ($39.99/year = $3.33/month); on monthly they coincide.

★ **No "manage your subscription in Settings"** — post-purchase guidance reads
oddly on the screen that sells the thing, and nothing exists to manage yet.

★ **Links verified**: both `302` to iubenda and resolve `200` with real content
(72KB / 62KB). What remains unproven is that `Linking.openURL` opens them on a
real device — that belongs in the device gate.

### ★ Copy pins: TWO files, always

`SetupFunnelChargeDisclosure.test.tsx` pins the copy; `ExternalCheckoutNotice.test.tsx`
pins the same strings in a negative-parity block for a different reason. **A copy
change must update both or CI goes red** — it did on #722, and again on this
build when the two CTA labels changed. The interstitial's button reads
`Continue in browser`, so a bare `Continue` pin is always the screen CTA.

## Sources

- [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) — 3.1.1, 3.1.1(a), 3.1.3, 3.1.3(b), 1.3 quoted verbatim
- [Set up introductory offers — App Store Connect Help](https://developer.apple.com/help/app-store-connect/manage-subscriptions/set-up-introductory-offers-for-auto-renewable-subscriptions/) — duration table
- [Offer auto-renewable subscriptions — App Store Connect Help](https://developer.apple.com/help/app-store-connect/manage-subscriptions/offer-auto-renewable-subscriptions/)
- [Submit an In-App Purchase — App Store Connect Help](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-in-app-purchase/)
- [16 CFR § 312.5 — Parental consent (eCFR)](https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-312/section-312.5)
- [Complying with COPPA: FAQs (FTC)](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions)
- [FTC Updates COPPA FAQs on Obtaining Verifiable Parental Consent (Hunton)](https://www.hunton.com/privacy-and-cybersecurity-law-blog/ftc-updates-coppa-faqs-obtaining-verifiable-parental-consent)
- [FTC Updates COPPA FAQs — Revisions to Part H (Davis Wright Tremaine)](https://www.dwt.com/blogs/privacy--security-law-blog/2014/07/ftc-updates-coppa-faqs-again--revisions-to-part-h)
- [Expanded billing choice and lower fees on Google Play (Android Developers Blog, June 2026)](https://android-developers.googleblog.com/2026/06/play-expanded-billing.html)
- [Enrolling in the external content links program for users in the US (Play Console Help)](https://support.google.com/googleplay/android-developer/answer/16470497?hl=en)
- [expo-iap (GitHub, archived → OpenIAP monorepo)](https://github.com/hyochan/expo-iap) · [OpenIAP Expo setup](https://openiap.dev/docs/setup/expo) · npm registry metadata for `expo-iap@5.6.0`
- [Apple subscription offers guide (Adapty)](https://adapty.io/blog/apple-subscription-offers-guide/) — corroborating duration table
- PyPI: `app-store-server-library` 3.1.2

**Repo cross-references:** `APPLE_311_THIRD_REJECTION_RECON.md`,
`APPLE_3_1_1_PAYMENT_OPTIONS_RECON.md`, `APPLE_KIDS_1_3_RECON.md`,
`PLAY_EXTERNAL_CONTENT_LINKS_RECON.md`,
`PLAY_EXTERNALTRANSACTIONS_REPORTING_SCOPE.md`,
`ANDROID_CONSUMPTION_ONLY_SCOPE.md`, `EXTERNAL_PURCHASE_DISCLOSURE_RECON.md`
