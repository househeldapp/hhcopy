# RECON — Google Play external content links programme: what integration actually costs

**Status:** READ-ONLY recon. No code changed, no builds. HOLD.
**Date:** 2026-09-03
**Question:** what does integrating Google's external content links APIs cost us, and is there a way to avoid it?

---

## Headline

1. **The APIs are fully, publicly documented.** Nothing is gated behind onboarding. We can
   build and read the whole surface today. What we *cannot* do before approval is
   **test** it — the eligibility call returns `BILLING_UNAVAILABLE` until the account is
   enrolled.
2. **It is not OTA-able.** It is a Play Billing Library 8.2.0+ native integration →
   new native dependency → binary cut.
3. **The parental-controls requirement costs us nothing.** Google *provides* the gate;
   we only have to not bypass it. Our BirthYearGate and master PIN are untouched and
   not redundant.
4. **★ The transaction-reporting architecture is NOT a problem.** Leke's worry — that our
   checkout settles in an external browser via Stripe webhook and the app never observes
   it — is exactly the shape Google designed for. Reporting is **server-side**, from our
   backend, with a token the app mints *before* linking out. The app never needs to see
   the transaction.
5. **★ The real cost is the backend reporting obligation, not the client integration** —
   and a 10% Play service fee on every subscription from 1 Oct 2026, on top of Stripe.
6. **★ There is a genuine escape hatch** (consumption-only), and it is cheap in
   engineering and expensive in product: **no purchase link in the app at all**, parents
   subscribe on househeld.app and then sign in.

**★ Also established:** the app as it ships today — with the Path A Stripe link-out on the
subscribe screen — is **not compliant on Play** without enrolling. This is not a "nice to
have for lower fees" decision. It is: enrol, or remove the link.

---

## 1. Are the APIs public, or gated behind onboarding?

**Public. Fully documented on developer.android.com.** Answered plainly because it decides
whether we can build before approval:

| | |
|---|---|
| In-app API reference | `developer.android.com/google/play/billing/externalcontentlinks/integration` |
| Backend reporting reference | `developer.android.com/google/play/billing/outside-gpb-backend` |
| REST reference | `developers.google.com/android-publisher/api-ref/rest/v3/externaltransactions` |

Google's *sequence* is declaration form → onboarding → integrate, but the *interface* is
not gated. We can write the whole integration before we have approval.

**The one thing approval gates is verification.** From the integration doc:

> `BILLING_UNAVAILABLE` is returned when the transaction is not eligible for external
> content links, either because the user is not in an eligible country **or the account
> has not been successfully enrolled in the program**.

So: build early = fine. Prove it works = blocked on approval, and Google's approval
latency is not documented anywhere I could find. Treat it as an unknown, not as "a few
days".

---

## 2. What are the APIs?

**A Play Billing Library extension** — not a separate SDK, not a Play Services API.
Minimum **Play Billing Library 8.2.1** ("To use the external links APIs you need to use
version 8.2.1 or higher"). 8.2.0 introduced them; 8.2.1 fixed bugs in two of the four
calls. Current library is 9.1.0 (18 Jun 2026).

Four calls, all on `BillingClient`:

| Call | Purpose |
|---|---|
| `enableBillingProgram(BillingProgram.EXTERNAL_CONTENT_LINK)` | declare the programme at client init |
| `isBillingProgramAvailableAsync(...)` | is this user eligible (US + enrolled)? |
| `createBillingProgramReportingDetailsAsync(...)` | mint the `externalTransactionToken` |
| `launchExternalLink(activity, LaunchExternalLinkParams, listener)` | perform the link-out |

`LaunchExternalLinkParams` carries `linkUri`, `linkType`, `launchMode`, `billingProgram`.
`LaunchMode` is either `LAUNCH_IN_EXTERNAL_BROWSER_OR_APP` (Play opens the link) or
`CALLER_WILL_LAUNCH_LINK` (we open it).

These deprecate the older `enableExternalOffer()` / `showExternalOfferInformationDialog()`
family.

### The three named capabilities, and what each costs us

| Capability | Who does the work | Our cost |
|---|---|---|
| **Information screen** | Google Play renders it. "Google Play might render additional information dialogs to the user depending on their user settings when you call this API." | ~zero. Call `launchExternalLink` instead of `Linking.openURL` and let Play draw it. We must also describe the destination in our own UI before linking out. |
| **Parental controls** | Google Play. See §4. | ~zero. |
| **Transaction reporting** | **Us — server-side.** See §5. | This is the real work. |

Note the honest caveat: the "surface an information screen, enable parental controls,
facilitate transaction reporting" phrasing is from the **Play Console help page**. The
**developer docs** describe only the Play-rendered dialogs and the token. There is no
separate "parental controls API" we must call — the capability is a property of routing
the link-out through Play rather than something we implement.

### Deadline that catches us anyway

> By 31 August 2026, all new apps and updates to existing apps must use Billing Library
> version 8 or later (extension available to 1 November 2026 on request).

We ship **no** Billing Library today. If we never monetise in-app on Android, this doesn't
bite. If we ever add anything billing-related, it does.

---

## 3. Expo / React Native support — reported honestly

**Yes, real support exists, and it is better than expected.** `react-native-iap` (Nitro
Modules) has wrapped the Billing Programs API on `main`. Verified in the actual source,
not just docs:

```ts
export const launchExternalLinkAndroid: MutationField<'launchExternalLinkAndroid'>
export const enableBillingProgramAndroid = (program: BillingProgramAndroid): void
export const createBillingProgramReportingDetailsAndroid: MutationField<...>
export const isBillingProgramAvailableAndroid: MutationField<...>
// + LaunchExternalLinkParamsAndroid { billingProgram, launchMode, linkType, linkUri }
```

Their docs list `external-content-link` as a first-class billing-program value, with
launch modes `launch-in-external-browser-or-app` and link type
`link-to-digital-content-offer`.

**Caveats that matter:**

- **`expo-iap` does NOT have it.** I checked its `src/index.ts` — none of the four
  functions are present. The Expo-module variant is the one we'd instinctively reach for,
  and it's the wrong one.
- `react-native-iap@14.7.20` requires **`react-native-nitro-modules ^0.35.0`** — that's a
  *second* new native dependency.
- It is a **full IAP library**. Adopting it to get four functions also pulls StoreKit into
  the **iOS** binary. An IAP SDK present in a binary that offers no IAP is an avoidable
  conversation with Apple review, given we just shipped the external-purchase disclosure
  posture.

**Recommendation if we go ahead: write our own Android-only Expo config plugin + native
module.** Four Kotlin calls against a library we'd add anyway. Smaller, no Nitro, no
StoreKit on iOS, no third-party IAP surface. `react-native-iap` is the fallback / the
reference implementation to read, not the dependency to take.

**This is favourable for us:** `mobile/android/` is **not committed** (0 tracked files) —
it's generated at prebuild. So a config plugin applies cleanly. `mobile/ios/` **is**
committed (22 tracked files) and per house rules EAS never prebuilds it — an Android-only
plugin sidesteps that landmine entirely.

`newArchEnabled: true` in `app.json`, RN 0.81.5 — no architecture blocker either way.

---

## 4. Parental controls — does Google's gate replace ours?

**Google provides the gate. It does not replace ours, and it does not conflict.**

Play's parental control here is for **supervised Google accounts (Family Link)**: when a
supervised user triggers a link-out, Play renders the approval/parental screen itself,
based on the *device account's* settings. We don't call anything and we don't implement
anything.

The two gates govern different things and both remain necessary:

| | Governs | Basis |
|---|---|---|
| **Play's gate** | may *this Google account* follow a link out of the app | Family Link supervision on the device |
| **Our BirthYearGate + master PIN** | may *this household member* reach the subscribe screen at all | our own household roles + COPPA posture |

Our gate is upstream of Play's and scoped to our household model, which Google knows
nothing about. **Nothing of ours becomes redundant. Nothing needs removing.**

The one real obligation: **don't bypass Play's screen.** Using
`LAUNCH_IN_EXTERNAL_BROWSER_OR_APP` lets Play render it. `CALLER_WILL_LAUNCH_LINK` puts
the launch on us — the safer choice for us is to let Play do it.

---

## 5. ★ Transaction reporting vs our webhook architecture

**Server-side, and our architecture is compatible.** This was the flagged worry and it
resolves in our favour.

The reporting call is the **Google Play Developer API `externaltransactions` resource** —
our backend, not the app:

```
POST /androidpublisher/v3/applications/{packageName}/externalTransactions?externalTransactionId={id}
POST .../externalTransactions/{externalTransactionId}:refundexternaltransaction
```

> You should call the `externaltransactions` API to report an external transaction **after
> a payment has been authorized**… This applies to all transactions, including initial
> charges, renewals, refunds, and others.

The token is the only client-side part, and it is minted **before** the link-out:

> The token should be generated **immediately before the user is linked out**… The
> external transaction token should never be cached and you should generate a new token
> each time the user is linked out.

> Persist the external transaction token locally. **Pass it to the external website** when
> `launchExternalLink` is called.

And explicitly, the app is *not* expected to observe the outcome:

> If Launch Mode was set to `LAUNCH_IN_EXTERNAL_BROWSER_OR_APP`, the user was directed
> outside of the app by Play. **This does not give any information on the user's actions
> during the link out, such as if a transaction was completed.**

### How it maps onto what we already have

Our current flow (`mobile/src/utils/externalCheckout.ts` → `Linking.openURL(checkoutUrl)`,
settle via Stripe webhook) needs one extra value threaded through, not a redesign:

1. Android only: mint `externalTransactionToken` immediately before link-out.
2. Pass it to the backend on the create-checkout-session call → store on the Stripe
   Checkout Session / subscription **metadata**.
3. Replace `Linking.openURL` with `launchExternalLink` (Android only; iOS Path A unchanged).
4. Stripe webhook fires → backend reads the token from metadata → `POST externalTransactions`
   with `recurringTransaction.externalTransactionToken` + `externalSubscription.subscriptionType: RECURRING`.
5. **Renewals**: no token. New unique `externalTransactionId` each renewal, with
   `initialExternalTransactionId` pointing at the first one. Our webhook already sees
   `invoice.paid`.
6. **Refunds/cancellations**: `:refundexternaltransaction` against the specific recurrence's ID.

### The parts that are genuinely new work

- **★ $0 must be reported.** Free trials report as zero-dollar transactions. Our $1 signup
  charge and any trial period both become reportable events.
- **Tax address required** — `userTaxAddress.regionCode` (and administrative area) on every
  report. We do not collect this today; Stripe does, via the checkout session. Needs wiring.
- **`externalTransactionId` must contain no PII** — "You must not include any personally
  identifiable information, proprietary, or confidential information as part of this
  external transaction ID." So not the email, not our user id if that's guessable-sensitive.
- **New Google service-account credential** with `androidpublisher` scope on the backend,
  plus the usual secret handling.
- **Idempotency + retries**, because Stripe webhooks are at-least-once and Play's create
  call is not idempotent on its own. Quota is 1,200 QPM — not a constraint for us.
- A **reporting deadline window** (e.g. "within 24 hours") is widely repeated in
  third-party write-ups; **I could not confirm it in Google's own docs** and am not going
  to assert it. Assume prompt reporting is expected; confirm during onboarding.

**Conclusion on Q5: the architecture is not the problem.** The link-out-and-webhook shape
is precisely what the token mechanism exists to bridge. What we owe is a new backend
reporting surface, not a re-architecture.

---

## 6. Realistic size, and OTA vs binary

**Binary cut. Not OTA-able.** New native dependency (Play Billing 8.2.1+, plus either our
own module or `react-native-iap` + Nitro). Per house rules this stops and gets flagged
before anything is added — hence this doc.

Honest estimate — **2–3 weeks of engineering**, not days, plus unknown approval latency:

| Workstream | Estimate | Notes |
|---|---|---|
| Android native module + config plugin (4 calls) | 2–4 days | Android-only; `android/` is generated so the plugin path is clean |
| Client wiring (token → session → `launchExternalLink`) | 1–2 days | small diff on top of existing Path A |
| Backend `externaltransactions` reporting | **5–8 days** | the bulk: service account, initial/renewal/refund/$0 paths, tax address, idempotency, tests (money path = tier 2, full coverage required) |
| Binary cut + TestFlight/internal-track verification | 1–2 days | plus our normal release cycle |
| Enrolment, approval, onboarding | **unknown** | Google-support-driven; not documented; cannot be compressed by us |
| Refunds process, dispute process, customer support | non-engineering | contractual obligations, see §7 |

**Risk tier 2** — money, entitlement, new dependency, new endpoint, backend credential.
Full security checklist and tests required.

Everything is buildable before approval; **nothing is verifiable** before it. That
asymmetry is the schedule risk, and it is the reason this is "months" rather than "weeks"
if we take this path.

### The ongoing cost, which is not an engineering cost

**★ Fee correction confirmed — Leke's 10% figure is right.** From the enrolment page:

- **Recurring subscriptions: 10%** — this is us.
- Other (non-subscription) in-app offers: 10% on new installs, 20% on existing installs
  ("new install" = first Play install/update on or after 30 Jun 2026).
- App downloads: flat per install (Games $3.65, Apps $2.85) — not applicable to us.
- There is additionally a first-$1M-annual-earnings tier; for subscriptions it is 10%
  either way, so it does not change our number.

> Developers enrolled in this programme must report transactions and successful downloads,
> **as well as pay the relevant Play service fee, starting on 1 October 2026**.

So: **10% to Google on top of Stripe's fees**, on every Android-originated subscription,
from 1 Oct 2026. On a $39.99 annual that's ~$4.00/yr/subscriber to Play, for a payment
Google did not process.

Plus the non-engineering obligations, which are real commitments and not checkboxes:

- customer support for users who transacted outside Play,
- **a process to dispute unauthorised transactions**,
- **refunds for external purchases unless the user was clearly told pre-purchase that the
  transaction is non-refundable.**

**★ That last one intersects a decision we've already made.** Our $1 signup charge is
deliberately non-refundable for COPPA reasons. Under this programme that stays permissible
**only** if the non-refundability is clearly disclosed *before* purchase. Worth an explicit
audit of the pre-purchase copy before we would enrol — not an assumption.

---

## 7. ★ The alternative: is there a way to avoid all of it?

**Yes. It's called the consumption-only exemption, and it is real.**

From Google Play's Payments policy, verbatim:

> **Consumption-only means that any product(s) or service(s), whether digital or physical,
> cannot be purchased from within the app.**

Such apps may reference off-app purchasing in **text, without direct links**. Google's own
examples:

> "You can purchase this book directly on our website"
> "Go to our website to upgrade your subscription to Premium"

And sign-in with an externally-purchased entitlement is explicitly fine:

> a user could log in when the app opens and access content paid for somewhere else

So: **if the Android app contains no purchase link at all, the programme does not apply.**
No enrolment, no APIs, no Billing Library, no reporting, no 10%, no binary dependency, no
approval wait. It is optional by Google's own words —

> No, this is an optional programme. If you do not wish to link users to external content
> for purchases or downloads, no action is required.

### What it actually costs us — and this is the honest part

The exemption is strict: **no direct link**. Not a button, not a tappable URL. Text only.
That collides with our product in two places:

1. **★ Signup.** Today the $1 charge is part of the signup flow. Under consumption-only,
   an Android parent must go to househeld.app, subscribe there, and *then* install and
   sign in. That is a materially worse funnel and it is a product decision, not an
   engineering one — Leke's call, not mine.
2. **Lapsed/expired subscribers.** `SubscriptionLapsedBanner` and the resubscribe paths
   would have to become text-only prompts on Android. No tappable recovery.

Engineering cost of the exemption is small — an Android platform check that swaps the
link-out surfaces for copy — and it is **OTA-able**, since it removes a capability rather
than adding a native one.

### ★ The point that forces a decision either way

The current build's Path A link-out is a **direct link to a non-Play payment method**. That
is not permitted on Play without enrolment. So this is not "integrate to save fees" —
it is:

- **Enrol** → 2–3 weeks eng + unknown approval + 10% forever, keeps in-app subscribe; or
- **Consumption-only** → days of eng, OTA, ships now, costs us the in-app funnel on Android.

Doing neither is not an option for a Play release.

---

## Recommendation (for Leke's decision, not acted on)

**Ship Android consumption-only first; enrol later if Android revenue justifies it.**

It unblocks Android in weeks instead of months, removes the approval unknown from the
critical path, and defers a 10% perpetual fee and a tier-2 money-path backend surface
until we know whether Android converts at all. The exemption is OTA-able, so it is also
reversible cheaply — and the enrolment work stays available, unchanged, whenever we want it.

The trade is real and it's a funnel trade: web-first signup for Android parents. That's the
number Leke should weigh against ~$4/yr/subscriber plus three weeks.

---

## Sources

- [About the program — external content links](https://developer.android.com/google/play/billing/externalcontentlinks)
- [In-app integration guidance for external content links](https://developer.android.com/google/play/billing/externalcontentlinks/integration)
- [Backend integration guidance for monetization outside of Google Play Billing](https://developer.android.com/google/play/billing/outside-gpb-backend)
- [externaltransactions REST reference](https://developers.google.com/android-publisher/api-ref/rest/v3/externaltransactions)
- [Enrolling in the external content links program for users in the US](https://support.google.com/googleplay/android-developer/answer/16470497?hl=en)
- [Understanding Google Play's Payments policy](https://support.google.com/googleplay/android-developer/answer/10281818?hl=en)
- [Enrolling in the external payments program (Japan — not us)](https://support.google.com/googleplay/android-developer/answer/16787536?hl=en)
- [Play Billing Library release notes](https://developer.android.com/google/play/billing/release-notes)
- [Policy announcement: December 9, 2025](https://support.google.com/googleplay/android-developer/answer/16671517?hl=en)
- [react-native-iap alternative billing guide](https://hyochan.github.io/react-native-iap/docs/guides/alternative-billing) · [source `src/index.ts`](https://github.com/hyochan/react-native-iap/blob/main/src/index.ts)
