# RECON — third 3.1.1 rejection: cause identified, plus everything else a reviewer could reach

**Status:** READ-ONLY recon. No code changed, no builds. HOLD.
**Date:** 2026-09-07
**Rejection wording (3rd):** "The in-app purchase can be purchased in the app using payment
mechanisms other than In-App Purchase."
**Rejection wording (prior):** "The in-app purchase isn't available to purchase using IAP."

---

## Verdict

**Your hypothesis is CONFIRMED.** Switch to Annual charges the saved card immediately,
in-app, with no browser hand-off, and it is **visible to a reviewer on both the demo
household and a real trial account**. It matches the new wording literally.

**But three more things came out of the sweep, and two of them are as serious:**

| ★ | Finding | Why it matters |
|---|---|---|
| ★★ | **`@stripe/stripe-react-native` is compiled into the binary** and `StripeProvider` wraps the entire app (`_layout.tsx:125`), passing `merchantIdentifier="merchant.com.househeld.app"`. The linked pods include `StripePaymentSheet`, `StripeApplePay` and `StripeFinancialConnections`. **Nothing in the app uses any of it** (`_layout.tsx:105-110` says so). | A full third-party payment SDK — including a payment sheet and bank-linking — is literally in the app. This is the most defensible reading of "payment mechanisms other than In-App Purchase" available to a reviewer, and it survives the Switch-to-Annual fix. |
| ★★ | **`StripeFinancialConnections/PrivacyInfo.xcprivacy` declares `NSPrivacyCollectedDataTypePaymentInfo`** and `ProductInteraction`; **Sentry's declares `CrashData` + `PerformanceData` + `OtherDiagnosticData`**. Our own `HouseHeld/PrivacyInfo.xcprivacy` declares `NSPrivacyCollectedDataTypes` as an **empty array**. | The aggregated privacy report Apple generates from the binary **contradicts our app manifest and our review-notes answers**. This is almost certainly why the 1.3 questions keep coming back — see §3. |
| ★ | **Guideline 3.1.3(b) is a second, separate argument** and it maps exactly onto the *previous* rejection wording. | 3.1.1(a) permits the link-out. **3.1.3(b) does not.** See §2 — this is the one that could produce a fourth rejection. |

**The good news:** removing `@stripe/stripe-react-native` fixes both ★★ items at once, and
the code comment already says nothing uses it. The `#678` disclosure copy is genuinely
strong and is probably *not* the cause any more.

---

## 1. Every path that charges or schedules a charge without a browser hand-off

All five are in-app, no browser, reachable from `(admin)/subscription/index.tsx`.

| # | UI | Client path | Backend | What Stripe actually does |
|---|---|---|---|---|
| 1 | **Switch to Annual** (primary, full-width) | `index.tsx:199-209` → `handleSwitchConfirm:118` → `switchPlan` → `services/subscriptions.ts:200` `POST /subscriptions/switch-plan/` | `services.py:441-445` | `stripe.Subscription.modify(items=[…], proration_behavior="always_invoice")` — **invoices and charges the saved card at the moment of the swap.** The docstring at `:427-435` is explicit that this is the point of it. |
| 2 | **Switch to Monthly** (active annual) | `index.tsx:211-222` → `handleDowngradeConfirm:137` | `services.py:520, 545` | `SubscriptionSchedule.modify(..., proration_behavior: "none")` — **schedules a future charge at a new price.** Nothing billed today. |
| 3 | **Switch to Monthly** (while trialing) | same | `services.py:478-482` | `stripe.Subscription.modify(..., proration_behavior="create_prorations")` — writes proration line items billed on the next invoice. **Alters the amount of a future charge.** |
| 4 | **Resume Subscription** | `index.tsx:280`, `:329` → `handleResume:101` | `services.py:308` | `stripe.Subscription.modify(cancel_at_period_end=False)` — **reinstates a recurring charge that was going to stop.** |
| 5 | **Keep Annual** | `index.tsx:189-194` → `cancelPlanChange` | `services.py:615, 652` | `SubscriptionSchedule.release` — reverts to the annual price. **Reinstates the higher future charge.** |

**Not a purchase — leave alone:** Cancel Subscription (`index.tsx:288-302`, `:344-352` →
`services.py:265`, `modify(cancel_at_period_end=True)`) only *stops* a charge.

**#1 is the one that matches the rejection sentence exactly**: money leaves the customer's
card as a direct result of a tap inside the app.

---

## 2. Is it reachable by a reviewer? Yes — and I traced exactly why

### On the demo household — visible, via a fallback bug

`seed_demo.py:515` creates the subscription with **no plan FK and no `billing_interval`**:

```python
HouseholdSubscription.objects.create(
    household=household,
    status=HouseholdSubscription.Status.ACTIVE,
    current_period_end=now + timedelta(days=365),
)
```

`billing_interval` defaults to `""` (`models.py:96-101`), and `resolved_billing_interval`
(`models.py:155-165`) returns `""` because the plan FK is also null. Then on the client:

```ts
// subscriptionStore.ts:120-121
if (s.billingInterval === 'yearly' || s.billingInterval === 'monthly') return s.billingInterval;
return s.plan?.interval === 'yearly' ? 'yearly' : 'monthly';   // ← plan is null → 'monthly'
```

So `billingCycle` resolves to **`'monthly'`**, and `canSwitchToAnnual` (`index.tsx:65-69`)
becomes **true**. The button renders.

### On a real trial account — also visible

A genuine $1-trial household has `billing_interval` mirrored to `'monthly'` off the live
Stripe price, so `canSwitchToAnnual` is true there too. The `trial` branch renders
`renderPlanSwitchActions()` at `index.tsx:293`. **Whichever account the reviewer used, the
button was there.**

### Exactly what the reviewer sees and what happens on tap

1. Green "Active" (or blue trial) card → plan name → "Renews {date}".
2. A **primary, full-width blue "Switch to Annual" button** — visually identical to an IAP
   button, with **no `ExternalCheckoutNotice`** anywhere near it.
3. Tap → `ConfirmDialog` titled **"Switch to Annual"**, message (`index.tsx:508`):
   > "You'll switch to the annual plan now — the unused part of your current month is
   > credited toward it. Your plan becomes $39.99/year."
   Confirm label: **"Switch"**. **No mention of a browser, Safari, or our website.**
4. Tap Switch → `POST /subscriptions/switch-plan/` → the demo row has
   `stripe_subscription_id=""` → `SubscriptionError` → `apiErrorAlert(err, 'Could Not
   Switch Plans')`.

★ A reviewer sees a **priced, confirmed, in-app plan purchase with no hand-off** — and then
an error, which additionally reads as a broken purchase. That is sufficient on its own to
produce this rejection, and it is the most likely proximate cause.

---

## 3. Arguing against us — the second and third cases

### ★ The strongest case after the Switch-to-Annual fix: Guideline 3.1.3(b)

Verbatim:

> **3.1.3(b) Multiplatform Services.** Apps that operate across multiple platforms may
> allow users to access content, subscriptions, or features they have acquired in your app
> on other platforms or your web site, including consumable items in multi-platform games,
> **provided those items are also available as in-app purchases within the app.**

We are a multiplatform service: the same Expo codebase ships as a **web app** (root
`vercel.json` → `expo export --platform web`), a parent can subscribe there, and the iOS app
grants entitlement to that subscription. **The subscription is not available as an in-app
purchase.** That is a clean 3.1.3(b) failure, and — this is the important part —
**3.1.1(a) does not cure it.** 3.1.1(a) governs *links and calls to action*:

> These entitlements are not required for developers to include buttons, external links, or
> other calls to action in their **United States storefront** apps.

It permits us to *steer*. It says nothing about being excused from *offering* IAP. Two
different requirements, and our review notes currently argue only the first.

★ **The previous rejection wording — "The in-app purchase isn't available to purchase using
IAP" — is 3.1.3(b) almost verbatim.** So this isn't hypothetical: they may have already
made this argument once, and we may have answered a different one.

### The case from the binary: 3.1.1 proper

> If you want to unlock features or functionality within your app … you must use in-app
> purchase. **Apps may not use their own mechanisms to unlock content or functionality.**

Our entitlement is unlocked by a Stripe subscription. Combined with `StripePaymentSheet`,
`StripeApplePay` and `StripeFinancialConnections` sitting in the binary and a
`merchantIdentifier` being handed to `StripeProvider` at app root, a reviewer can argue the
app *ships* a non-IAP payment mechanism regardless of whether a code path reaches it. The
well-documented Apple pattern here is "your binary includes [payment framework] but we were
unable to verify any integration" — we are the mirror image of that complaint, and we can
remove the cause for free.

### Why the disclosure is probably *not* the cause any more (item 4)

`ExternalCheckoutNotice` is strong and correctly placed — inside `ScreenFooter`, **above**
the button, unscrollable (`payment.tsx:408`, `subscribe.tsx:229`):

> "Opens your web browser to complete payment on our website — this is not an App Store
> purchase. Apple doesn't process it, and you'll manage or cancel the subscription in
> HouseHeld."

That is unambiguous and it explicitly disclaims App Store processing. I do not think a
reviewer reads that and concludes IAP. **One residual weakness:** the button *label* is
still `"Pay $1 and start trial"` (`payment.tsx:416`) — the price-forward phrasing of an IAP
button. Cheap hardening: `"Continue in browser — $1"`, which puts the hand-off in the
tappable element itself. Worth doing as part of the same binary; not, on its own, the cause.

★ Note the asymmetry that *is* damning: the two link-out CTAs carry a disclosure, and the
five in-app charge actions in §1 carry **none**. If a reviewer compared them, the
inconsistency reads as deliberate.

---

## 3b. The 1.3 repeat questions — the binary contradicts our answers

We answer: no analytics, no advertising, no attribution SDK. **The binary's aggregated
privacy report says otherwise.** Read straight out of the tree:

| Pod (linked) | `NSPrivacyCollectedDataTypes` declared |
|---|---|
| `Sentry` | `CrashData`, `PerformanceData`, `OtherDiagnosticData` |
| `StripeCore` | `ProductInteraction` |
| **`StripeFinancialConnections`** | `ProductInteraction`, **`PaymentInfo`** |
| **`HouseHeld` (ours)** | **`<array/>` — empty** |

Apple aggregates the app manifest **and every linked SDK manifest** into one privacy report
at submission. So the report shows diagnostics, product-interaction and **payment-info
collection** for a **Kids Category** app whose own manifest claims nothing, and whose
developer says "no analytics."

Apple's own stated remedy for Kids-Category analytics findings is to **remove the
functionality**, not to explain that it's disabled. Our answer ("Sentry never initialises")
is a *runtime* claim; the check is at the *binary* level. The two can never meet.

★ **So yes — removing the pods is very likely the actual fix, not another answer.** And
`PaymentInfo` from a bank-linking SDK in a kids' app is the worst single line in that
table: it plausibly drives both the 1.3 questioning *and* the 3.1.1 wording.

Note `NSPrivacyTracking` is `false` and `NSPrivacyCollectedDataTypes` is empty in our
manifest — so once the pods go, our declaration becomes *true* rather than merely
defensible. Telemetry itself is already correctly fail-closed
(`telemetry.ts:36`: requires `EXPO_PUBLIC_TELEMETRY_ENABLED === 'true'` **and** a real DSN),
and there is a `no-restricted-imports` rule keeping `@sentry/react-native` to one file —
which makes removal cheap.

---

## 4. iPad Air in iPhone compatibility mode

`TARGETED_DEVICE_FAMILY = "1"` (`project.pbxproj:408, 439`) — iPhone-only, so all three
reviews ran in compatibility mode, consistent with the iPad-support decision.

What I can state: **iPadOS 26 replaced Split View / Slide Over with a macOS-like windowing
system.** Apps are freely resizable with traffic-light controls, and iPhone-only apps run in
iPhone-sized *windows* rather than owning the screen.

★ **Reasoned inference, NOT verified — flagged as such:** on iPhone, `Linking.openURL`
replaces our app full-screen with Safari, which is unmistakable. In an iPadOS 26 window,
Safari opens as a **separate window while our app window stays visible**. A reviewer could
plausibly read that as an in-app overlay rather than an app switch. That would make the
hand-off ambiguous *exactly* where our whole 3.1.1(a) argument depends on it being obvious.

I could not find a developer report confirming this, and I am not going to assert it. It is
**testable on Leke's iPad in ~5 minutes** and worth doing before resubmitting, because if
true it changes the strategy: no amount of caption copy fixes a hand-off the reviewer
doesn't perceive, and the answer would be a pre-tap **interstitial screen** ("You're about
to leave HouseHeld → Continue") rather than a caption.

---

## 5. Full purchase-adjacent sweep — including the harmless ones

You asked for five harmless surfaces over one missed. Everything reachable:

| Surface | file | Charges in-app? | Links out? | Verdict |
|---|---|---|---|---|
| Setup $1 CTA | `(setup)/payment.tsx:264` | No | **Yes** — `Linking.openURL` | Permitted (3.1.1(a), US storefront). Has disclosure. Label could harden. |
| Resubscribe | `subscription/subscribe.tsx:165` | No | **Yes** | Permitted. Has disclosure. |
| **Switch to Annual** | `subscription/index.tsx:199` | **YES — immediate** | No | **VIOLATION** |
| Switch to Monthly | `subscription/index.tsx:211` | Schedules | No | Violation-class |
| Resume | `subscription/index.tsx:280, 329` | Reinstates | No | Violation-class |
| Keep Annual | `subscription/index.tsx:189` | Reinstates | No | Violation-class |
| Cancel | `subscription/index.tsx:288, 344` | No (stops) | No | Fine |
| Lapsed banner | `SubscriptionLapsedBanner.tsx:51` | No | Routes to the link-out screen | Fine — but it's a bare "Subscribe to continue" with **no disclosure** at the banner. Low risk; consider a hint. |
| Payment History | `subscription/history.tsx` | No | No | Fine — read-only receipts. |
| Plan comparison | `subscription/index.tsx:423-448` | No (`PlanCard` with no `onSelect`) | No | Fine — informational prices. |
| **Allowance Pay Now** | `allowance/pay-now.tsx:150` | **No** | No | **Harmless but worth notes.** Points-denominated ledger — `AllowancePayment.amount` is a `PositiveIntegerField`, **no Stripe anywhere in `apps/allowance/`**. Button reads "Pay 250 Points Now"; dollars appear only as a parenthetical conversion (`:129`, `:143`). A reviewer skimming could pattern-match "Pay" + "$". Explain it in the notes. |
| Allowance adjust / distribute / settings | `allowance/*.tsx` | No | No | Fine — points. |
| Reward redemption | `rewards/*` | No | No | Fine — `price_for()` returns **points** (`rewards/models.py:57-58`). |
| Admin: chores, approvals, requests, profiles, notifications/compose, notification-settings, privacy | `(admin)/*` | No | No | Fine — no money surface. |
| Legal / password reset | `profile/index.tsx:399`, `login.tsx:150`, `direct-notice.tsx:78, 83` | No | Yes (administrative) | Fine. Gated behind `BirthYearGate` for 1.3. |
| **Residual VPC** | `compliance/urls.py` | — | — | **Clean, confirmed.** The `$0.50` per-child routes are retired and `compliance/services.py:37-38` no longer imports stripe. Good — this *would* have been a direct violation. |

---

## 6. ★ The fix that keeps in-app signup

Bryson requires purchase in the app, so consumption-only is off the table and the $1
link-out stays (it's permitted). The fix is to **route plan changes through the same
link-out path** — plus remove the two SDKs.

### Stripe reality — verified, and it constrains the design

- ★ **A Checkout Session cannot modify an existing subscription.** `mode: 'subscription'`
  creates a *new* one. So `openExternalCheckout` + `createCheckout` **will not work** for
  plan changes — that was the natural guess and it's wrong.
- ★ **The hosted route is the Stripe Billing Customer Portal**
  (`billing_portal.Session.create`) with `features.subscription_update` enabled. It is a
  hosted page on Stripe's domain — a genuine browser link-out, and it also covers cancel,
  resume and payment-method updates, so it can absorb all five §1 actions plus Cancel.

### Shape of the change

1. New backend endpoint `POST /subscriptions/portal-session/` → `billing_portal.Session.create(customer=…, return_url=<existing bounce page>)`.
2. Client: delete the five in-app actions; replace with **one** row — "Manage subscription in
   your browser" — going through `openExternalCheckout` and carrying `ExternalCheckoutNotice`.
3. ★ Guard the no-Stripe-customer case (the demo household has none). Today's bug is exactly
   this: a button that errors. Render **text**, not a broken button.
4. Remove `@stripe/stripe-react-native` + `StripeProviderWrapper` (3 files + `_layout.tsx`).
5. Remove `@sentry/react-native`; `telemetry.ts` becomes a no-op shim (one import site).
6. Harden both pay CTA labels to name the browser.

### Estimate — one binary, one resubmission

| # | Item | Days |
|---|---|---|
| 1 | Backend portal-session endpoint + tests + no-customer guard (tier 2, money path) | 1.5–2 |
| 2 | Client: strip 5 actions, single link-out row, text fallback | 1 |
| 3 | Remove `@stripe/stripe-react-native` + provider (pod re-resolve) | 0.5–1 |
| 4 | Remove `@sentry/react-native`, shim `telemetry.ts` | 0.5 |
| 5 | CTA label hardening (+ interstitial if §4 tests true) | 0.25–1 |
| 6 | Tests: subscription-screen suites, portal tests, **privacy-manifest wall test** | 1.5–2 |
| 7 | Stripe Dashboard Portal config (allowed prices, proration) — not code | 0.5 |
| 8 | Review-notes rewrite (§7) | 0.5 |
| 9 | Binary cut + submit | 0.5 |
| | **Total** | **7–9 days** |

### ★ What I'm least confident about

1. **★★ Whether 3.1.3(b) is the real position.** If it is, none of the above fixes it — the
   only compliant answer is offering IAP alongside, which per
   `APPLE_3_1_1_PAYMENT_OPTIONS_RECON` breaks the $1 non-refundable COPPA verification
   charge. **Recommendation: ask Apple directly in Resolution Center before cutting the
   fourth binary** (see §7). A fourth rejection costs more than a week's delay.
2. **The Customer Portal's proration behaviour is a Dashboard setting, not a per-call
   parameter.** Our `always_invoice` upgrade semantics were tuned deliberately
   (`services.py:427-435` — reverting it "silently gives away a year of annual access").
   The Portal may not reproduce it exactly. Needs sandbox verification, and mind the
   known false-pass trap in read-only Stripe sandbox checks.
3. **Removing Sentry costs all crash visibility** right at launch. That's Leke's call, not
   mine — but "disabled" cannot be proven to Apple's scanner, and "absent" can.
4. **§4 is unverified.** Five minutes on the iPad decides whether item 5 is 0.25 days or a
   full interstitial screen.

---

## 7. ★ What to put in the App Review notes

The notes are being re-asked because **something in the binary contradicts them** (§3b), not
because they're badly written. **Fix the binary first — then shorten the notes.** A longer
answer to a question the scanner disagrees with will be re-asked a fourth time.

Recommended structure, short and in this order:

1. **One sentence answering their exact sentence, first line.** e.g. "HouseHeld contains no
   in-app payment mechanism. All payment happens on our website in Safari; the previous
   build's plan-change buttons have been removed and now link out."
2. **What changed in THIS build**, as three bullets: in-app plan changes removed and routed
   to a hosted browser page; `@stripe/stripe-react-native` removed from the binary
   entirely; `@sentry/react-native` removed. Name the SDKs — that's what their scan sees.
3. **The 1.3 answers as a numbered list matching their question numbers**, one line each, with
   the binary claim they can verify: "no analytics, advertising or attribution SDKs are
   linked in this build — the privacy report contains no collected data types."
4. **The 3.1.1(a) position in two sentences**, plus a pointer to the exact screen and the
   disclosure text, so the reviewer can find the hand-off instead of hunting.
5. **One line pre-empting the allowance screen**: "Allowance is a points ledger; 'Pay
   Points' records an offline chore payment and moves no money."
6. **Demo credentials + the exact tap path** to the subscribe screen. Reviewers who can't
   find the flow guess.

Two things to *stop* doing: don't restate the 3.1.1(a) legal argument at length (it reads as
advocacy, and it isn't what they asked), and don't claim anything about *runtime* behaviour
that the binary can be scanned to contradict.

---

## Recommendation (not acted on)

1. **★ Ask in Resolution Center now**, before building: "Is the concern (a) the in-app plan
   change buttons, or (b) that the subscription is not offered as IAP under 3.1.3(b)?" That
   one answer determines whether the §6 fix is sufficient or whether we have a strategy
   problem.
2. **In parallel, and regardless of the answer:** the §1 removals and both SDK removals are
   correct on their own merits. Nothing uses either SDK, and the privacy-manifest
   contradiction is real.
3. **Test §4 on the iPad** — five minutes, and it could be the whole thing.

Decisions needed: (a) accept losing Sentry crash reporting; (b) accept the Customer Portal's
proration semantics in place of our tuned `always_invoice`; (c) whether to ask Apple first
or build first — I recommend asking first.

---

## Sources

- [App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) — 3.1.1, 3.1.1(a), 3.1.3(a), 3.1.3(b) quoted verbatim above
- [Stripe — Modify subscriptions](https://docs.stripe.com/billing/subscriptions/change) · [Customer management / Portal](https://docs.stripe.com/customer-management)
- [Sentry — Apple privacy manifest](https://docs.sentry.io/platforms/apple/data-management/apple-privacy-manifest/)
- [Apple Developer Forums — Guideline 1.3 Kids Category analytics](https://developer.apple.com/forums/thread/130863)
- [Multitask on iPad with iPadOS 26](https://support.apple.com/en-us/125309)
- In-tree: `ios/Pods/*/PrivacyInfo.xcprivacy`, `ios/HouseHeld/PrivacyInfo.xcprivacy`, `ios/Podfile.lock`
