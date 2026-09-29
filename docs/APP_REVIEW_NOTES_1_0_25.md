# App Review Notes — build 1.0.25

Paste the fenced block below into App Store Connect →
**App Review Information → Notes**. Everything outside the block is internal
context and must not be pasted.

★ **The demo password is deliberately NOT in this file.** gitleaks blocks it,
and a production App Review credential does not belong in the repo. The live
value is in App Store Connect → App Review Information → Demo Account
(`demoAccountPassword`), which is also where the reviewer reads it from.
Substitute it into the block below immediately before pasting.

**Length:** 3,760 characters with the real password substituted. The notes ASC currently holds are 3,654, which is
proven-accepted; Apple documents the field at 4,000. If ASC refuses the paste,
tighten Guideline 1.3 item 4 — that is the easiest ~110 characters to lose
without dropping substance.

---

## The note to paste

```
WHAT THIS BUILD DOES
1. Subscriptions are Apple in-app purchases. $7.99/month and $39.99/year, both
   with a 7-day free trial, purchased through StoreKit inside the app.
2. Restore Purchases is on the "Choose a Plan" screen, below both purchase
   options. It restores a subscription bought with the same Apple Account on
   any device.
3. Once subscribed, Household Settings > Subscription shows "Manage
   Subscription", which opens Apple's own sheet inside the app to change or
   cancel. It appears only for an active subscription, so it is not on screen
   until the purchase below is completed.
4. The website checkout remains as a second option, shown alongside the Apple
   purchase. It is a link-out to Safari under 3.1.1(a) for United States
   storefront apps, and it is never the only way to subscribe.
5. Every purchase is verified server-side against Apple's signed transaction
   before any access is granted. The app never grants access from a local
   StoreKit read.

HOW TO REACH THE IN-APP PURCHASE
1. Sign in with the demo account below.
2. Select the parent profile "Dad" and enter Master PIN 4829. The PIN is a
   parents-only gate; subscription and payment settings sit behind it.
3. Go to Household Settings > Subscription. This screen shows "Cancelled - no
   active billing period" and a Resubscribe button.
4. Tap Resubscribe. The "Choose a Plan" screen opens, with "Subscribe with
   Apple" first, "Subscribe on the web" as the alternative below it, and
   "Restore Purchases" below both.
5. Tap "Subscribe with Apple" and complete the purchase.

THE $1 CHARGE IS PARENTAL CONSENT, NOT CONTENT
Creating a household begins with a one-off $1 charge on our website. This is
verifiable parental consent for COPPA, collected under the FTC's "monetary
transaction" method at 16 CFR 312.5(b)(2)(ii), which requires a transaction
that notifies the primary account holder. It confirms a payment instrument
belonging to an adult before any child profile can be created.

It unlocks no digital content, features or functionality: a parent who pays it
and stops has exactly the same access as one who does not. It is charged once,
at account creation, before any child profile exists. The subscription that
unlocks the app is separate and is the Apple in-app purchase above; paying the
$1 grants no entitlement. It is non-refundable and stated as such beforehand.
The demo account below has already completed this step, so reviewers will not
encounter it.

GUIDELINE 1.3 - ANSWERS
1. Analytics SDKs: none. No analytics SDK is linked in this build.
2. Advertising: none. No ad SDK, no ad network, and no ads of any kind.
3. Attribution or third-party tracking: none. No attribution or tracking SDK
   is linked. NSPrivacyTracking is false and IDFA is never requested.
4. Data shared with third parties: none for advertising or analytics. Data
   goes only to our own backend, to Apple for in-app purchase, and to Stripe
   for the $1 parental-consent charge.
5. @stripe/stripe-react-native and @sentry/react-native are both absent from
   the binary. The privacy report for this build declares no collected data
   types. The app is iPhone-only.

THE ALLOWANCE SCREEN IS NOT A PAYMENT SCREEN
Household Settings > Points & Allowance > Pay Now is a points ledger. "Pay
Points" records an allowance a parent hands over offline. No money moves
through the app and no payment processor is involved. Dollar figures there are
a points-to-dollars reference only.

DEMO ACCOUNT - PLEASE USE THIS ONE TO TEST PURCHASING
Email: review@demo.household
Password: <FILL FROM ASC BEFORE PASTING — see note below>
Master PIN: 4829

This household is deliberately NOT subscribed, so the Apple purchase flow can
be tested end to end. The parent profile is Dad. Kid profiles need no PIN.
```

---

## Internal notes — do NOT paste

### This is a merge, not a replacement

The previous notes (3,654 chars, still live in ASC) answer questions Apple has
actually asked. Retained verbatim or near-verbatim:

- the full **Guideline 1.3** answers — analytics, advertising, attribution, data
  sharing, the SDK absences, `NSPrivacyTracking false`, IDFA never requested
- the **allowance-screen** clarification — Pay Now is a points ledger, no money
  moves through the app, no processor involved
- the **3.1.1(a)** framing on the web link-out, including *"it is never the only
  way to subscribe"* — load-bearing after four 3.1.1 rejections
- *"Every purchase is verified server-side against Apple's signed transaction
  before any access is granted."* — directly responsive to **2.1(b)**

Added: the COPPA framing with the **16 CFR 312.5(b)(2)(ii)** citation, and the
numbered path to the purchase.

### ★ Removed: the second demo account

`bryson@demo.household` is **already subscribed**, so a reviewer using it sees no
purchase flow at all. That is how an earlier round was lost. One account, one
path — and the remaining account must stay unentitled (Gate 4a).

### ★ Corrections from the 2026-09-29 device check

Three things in the old notes were wrong on screen:

1. **Navigation was "Parent tab > Subscription".** It is **Household Settings >
   Subscription**, and that screen does not show "Choose a Plan" — it shows
   *"Cancelled - no active billing period"* and a **Resubscribe** button. The old
   path skipped a step, and a reviewer landing on Resubscribe could have stopped
   there. Now explicit.
2. **Manage Subscription was described as present.** It is not, for the demo
   account. `renderManageExternally()` is called from exactly two places in
   `app/(admin)/subscription/index.tsx`, both inside the already-subscribed /
   trialing branches, so an unentitled household never renders it. Telling a
   reviewer to look for a control that isn't there is how "subscription
   management is broken" gets written into a rejection. The note now states it
   appears only once subscribed.
3. **Restore Purchases was placed on the subscription screen.** It is on the
   "Choose a Plan" screen, below both purchase options.

### On the "7-day free trial" claim

Verified, not assumed: both products carry `FREE_TRIAL / ONE_WEEK` introductory
offers (`/v1/subscriptions/{id}/introductoryOffers`, ids `6812063151` and
`6812062862`). The claim is accurate and stays.

This also corrects an earlier internal conclusion. Run A showed
`trial_ends_at: null`, which was read as "an Apple IAP has no trial". Wrong — the
notification was `SUBSCRIBED/RESUBSCRIBE`, so that Apple ID was a **returning
subscriber and ineligible for the introductory offer**. The trial exists; that
account could not receive it. The `complete.tsx` copy fix still stands and is
arguably more justified, since the screen cannot know whether a given buyer got
a trial — but the reason recorded in that commit message and in
`UI_POLISH_BACKLOG.md` is wrong and needs amending.

### Credential freshness

Perishable. `create_review_demo_household` prints credentials once and a re-run
mints a new household UUID, silently invalidating this note. Verify immediately
before submitting — not from this line:

```
heroku run -a househeld-prod-api -- python manage.py shell -c "
from apps.users.models import User, Household
u = User.objects.get(email='review@demo.household')
h = Household.objects.get(id='f2a6f171-bed4-4700-b898-6312f43a93b3')
print('password:', u.check_password('<PASSWORD>'))
print('PIN     :', h.check_master_pin('4829'))
print('entitled:', h.subscription.is_entitled, '(must be False)')
"
```

Last verified 2026-09-29: password True, PIN True, `is_entitled` False, profiles
`Dad` (admin) and `Emma` (member).

### What is deliberately NOT claimed

The note does not assert that rejection 7's root cause is fixed. It is not
proven: #773 was real and is fixed, but that chain always produces
`/apple/sync/` calls and the reviewer's session shows zero. The leading
remaining hypothesis is that StoreKit served no purchasable product in the
reviewer's sandbox, which `fetchProducts` having no callers in 1.0.23 made
invisible; the D16 preflight now records that as `preflight-missing-sku`.

What 1.0.25 does carry is the first end-to-end verified Apple purchase on this
project: household `1e4c919d`, 2026-09-29, StoreKit transaction
`2000001244016363`, server-verified and entitled, with the App Store Server
Notification (`SUBSCRIBED/RESUBSCRIBE`) received and recorded.
