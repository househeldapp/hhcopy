# Resubmission assets — iPad test spec + App Review notes

Companion to `APPLE_311_THIRD_REJECTION_RECON.md`. Phase H deliverables that need no
build. **Item 0 is a device check only Leke can run, and its answer decides item 4's scope.**

---

## ★ ITEM 0 — the iPad windowing test (Leke, ~5 minutes)

### Why this gates scope

Our entire 3.1.1(a) defence rests on the reviewer _perceiving_ that payment happens outside
the app. On iPhone, `Linking.openURL` replaces HouseHeld full-screen with Safari —
unmistakable. On iPadOS 26 the windowing model changed: iPhone-only apps
(`TARGETED_DEVICE_FAMILY = "1"`) run in an iPhone-sized **window**, so Safari may open as a
**separate window while our window stays visible**. If that's what a reviewer saw three
times, no caption fixes it.

- **Hand-off is obvious** → item 4 is a label change (~0.25 day).
- **Hand-off is ambiguous** → we need a pre-tap interstitial screen (~+1 day) and it likely
  explains all three rejections.

### Setup

1. iPad Air, iPadOS 26. Install the current TestFlight build (1.0.13 or whatever is latest).
2. **Settings → Multitasking & Gestures → set "Windowed Apps"** (not "Full Screen Apps").
   This is the default on iPadOS 26 and therefore what a reviewer most likely had. If you
   can, run the test in **both** modes — the difference is the finding.
3. Sign in as a parent who is **not** yet subscribed (or use the review account) so the
   `$1` CTA is reachable at `(setup)/payment`, or go
   Admin → Subscription → Subscribe/Resubscribe.

### What to do

Tap **"Pay $1 and start trial"** (or **Continue** on the resubscribe screen) and then
**stop and observe before doing anything else.**

### ★ What to look for — answer these five

| #   | Question                                                                                                     | Why it matters                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| 1   | Does HouseHeld **disappear**, or is its window **still visible** behind/beside Safari?                       | The core question. Still-visible = ambiguous.                                   |
| 2   | Does Safari open **full-screen**, in its **own window**, or as a **sheet/overlay on top of our window**?     | A sheet-like overlay is the worst case — it reads as in-app.                    |
| 3   | Is the **Safari UI unmistakable** — address bar showing `checkout.stripe.com`, Safari toolbar, tab controls? | If the URL bar is visible, a reviewer can tell. If it's chromeless, they can't. |
| 4   | Is there any **visible app-switch animation** (zoom out / window shuffle), or does it just appear?           | A transition is a cue; instant appearance is not.                               |
| 5   | In **Full Screen Apps** mode, does behaviour differ from Windowed mode?                                      | Tells us whether the reviewer's multitasking setting is the variable.           |

### How to record it

Screen-record it (Control Centre → Screen Recording) and grab a still at the moment Safari
appears. **That screenshot is also worth attaching to the resubmission** — it's direct
evidence the hand-off is external, which is exactly what they keep disputing.

### Verdict to report back

> "HouseHeld [disappeared / stayed visible]. Safari opened [full-screen / own window /
>
> > overlay]. Address bar [visible / not visible]. Windowed and Full-Screen behaved
> > [the same / differently]."

---

## ITEM 5 — App Review notes (paste-ready)

**Do not paste this until the binary actually matches it.** Every claim below is
machine-checkable, and that is the point — the previous notes were re-asked because the
binary contradicted them. Bracketed values need filling.

### FINAL — Review Notes field (matches PR #698 as built)

```
HouseHeld contains no in-app payment mechanism. All payment happens on our
website in Safari. The previous build's in-app plan-change buttons have been
removed, and every payment action now leaves the app.

WHAT CHANGED IN THIS BUILD
1. The in-app plan-change buttons are gone. Switch to Annual, Switch to
   Monthly, Resume Subscription and Keep Annual previously changed a
   subscription without leaving the app; subscription management now opens our
   website in Safari. Cancel Subscription remains in the app because it only
   stops a future charge and takes no payment.
2. @stripe/stripe-react-native is removed from the binary entirely. The Stripe
   payment sheet, Apple Pay and Financial Connections frameworks are no longer
   linked.
3. @sentry/react-native is removed from the binary entirely.
4. Before any payment link opens, the app now shows a full-screen confirmation
   that the user is leaving HouseHeld and that payment happens on our website
   in their browser.
5. The privacy report for this build declares no collected data types.

GUIDELINE 1.3 - ANSWERS
1. Analytics SDKs: none. No analytics SDK is linked in this build.
2. Advertising: none. No ad SDK, no ad network, and no ads of any kind.
3. Attribution or third-party tracking: none. No attribution or tracking SDK
   is linked. NSPrivacyTracking is false and IDFA is never requested.
4. Data shared with third parties: none for advertising or analytics. Data goes
   only to our own backend, and to Stripe when a parent chooses to subscribe on
   our website.

GUIDELINE 3.1.1
Payment is completed on our website in Safari, not in the app. Under 3.1.1(a)
no entitlement is required for United States storefront apps to include such a
link. Before the button is tapped the screen states: "Opens your web browser to
complete payment on our website - this is not an App Store purchase. Apple
doesn't process it, and you'll manage or cancel the subscription in HouseHeld."

WHERE TO SEE IT
New account: the sign-up flow reaches the payment screen as its last step.
Existing account: Parent tab > Subscription > Subscribe (or Resubscribe).
Either button shows the leaving-the-app confirmation, then opens Safari.
To see subscription management: Parent tab > Subscription > "Manage
subscription in your browser".

THE ALLOWANCE SCREEN IS NOT A PAYMENT SCREEN
Parent tab > Points & Allowance > Pay Now is a points ledger. "Pay Points"
records an allowance a parent hands over offline. No money moves through the
app and no payment processor is involved. Dollar figures there are a
points-to-dollars reference only.

DEMO ACCOUNT
Email: [REVIEW_EMAIL]
Password: [REVIEW_PASSWORD]
Master PIN: [REVIEW_PIN]
The parent profile is [PROFILE_NAME]. Kid profiles need no PIN.
Note: this demo household has no payment account attached, so the Subscription
screen shows explanatory text in place of billing controls.
```

★ **The privacy-report line is now VERIFIED and included** (bullet 5), against
build `245f8a2d` / `1.0.14` / commit `6680e864`. In the shipped IPA, 0 of 12
bundled `PrivacyInfo.xcprivacy` files declare a collected data type, and no
`NSPrivacyCollectedDataTypeXxx` value string appears anywhere in the bundle —
both checks run with positive controls, because the first attempt produced a
false clean (see the recon's verification notes). The app's own manifest
declares `NSPrivacyCollectedDataTypes` as an empty array and `NSPrivacyTracking`
false. No Stripe or Sentry artefact is present, and `otool -L` on the main
binary names neither.

★ The last DEMO ACCOUNT line pre-empts a reviewer asking why the demo household
has no billing buttons. Without it the `is_billing_managed` text branch reads as
a broken screen.

### Notes on the notes

- **Length:** ~330 words vs the previous long-form version. The four 1.3 answers are one
  line each and numbered to match how they ask them.
- **★ Removed deliberately:** the extended 3.1.1(a) legal argument. It reads as advocacy,
  it isn't what they asked, and it competes with the answers for attention. Two sentences
  is the whole position.
- **★ Every claim is verifiable from the binary**, which is the fix for the re-asking:
  "no analytics SDK is linked" can be checked; "Sentry is disabled at runtime" could not.
- **The allowance paragraph is pre-emptive** — nobody asked, but "Pay Now" beside dollar
  figures in a kids' app is exactly the kind of thing that generates a fourth question.
- **Attach the iPad screenshot** from item 0 if it shows Safari with the address bar. Direct
  evidence beats prose.
- Do not say "free trial" anywhere — the first week costs $1 and the copy pins on that.

### ★ One claim to re-check before pasting

"The privacy report for this build declares no collected data types" must be verified
against the **built IPA**, not `package.json` — see the recon's acceptance criteria. If any
bundled `PrivacyInfo.xcprivacy` still declares an `NSPrivacyCollectedDataType`, soften that
line rather than assert it.
