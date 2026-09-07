# RECON/SCOPE — consumption-only Android: every surface, and a real estimate

**Status:** READ-ONLY recon. No code changed, no builds. HOLD.
**Date:** 2026-09-04
**Follows:** `PLAY_EXTERNAL_CONTENT_LINKS_RECON.md` §7
**Standard applied:** Google's strict reading — no direct link, no button, no tappable URL to
a purchase. Text-only references permitted.

---

## Headline

**Estimate: 8–10 working days. Tell Bryson two weeks, not five days.**

Three findings change the shape of this from what the brief assumed:

1. **★ The link-outs are not the whole problem.** `Switch to Annual` charges the card
   **immediately, entirely inside the app, with no browser at all**
   (`subscription/index.tsx:199`→`switchPlan`→Stripe `always_invoice`). Under
   consumption-only — "any product or service **cannot be purchased from within the
   app**" — that is a purchase mechanism in the app and has to go regardless of link-outs.
   Two more plan-change actions are grey. Removing browser calls alone would leave us
   non-compliant while looking compliant.
2. **★ The signup answer is "yes they can resume, but only on the phone" — and the leg we'd
   be sending them to spins forever.** There is already a resume path
   (`onboardingGate.ts:57`→`payment.tsx:162`) and it works, because the setup draft is
   device-local. But a parent who pays on the **web** hits what traces as an **infinite
   redirect loop** between `/(setup)/payment` and `/(setup)/complete`, and their household
   is never committed. That defect exists today; consumption-only promotes it from rare
   edge case to the mainline Android path. **This is the reason it isn't a copy swap.**
3. **★ "Parents subscribe on househeld.app" is not true today.** `www.househeld.app` is a
   pre-launch Django marketing site — "Join the waitlist", `#coming-soon`, no checkout
   anywhere. The only web purchase surface is the Expo web build on Vercel
   (`househeld-web.vercel.app`), which is also the Path A bounce host. Pointing parents at
   a `vercel.app` URL is not shippable, so this has a **domain dependency** that is
   already HELD work.

Good news on Q3, Q4 and Q6: privacy/terms links are fine, it is genuinely OTA-able (with
one caveat), and almost none of the work gets thrown away if we later enrol.

---

## 1. Every surface that has to change

### A. Purchase link-outs — browser → Stripe Checkout

| # | Surface | file:line | What it is |
|---|---|---|---|
| 1 | Setup $1 CTA | `app/(setup)/payment.tsx:264` | `openExternalCheckout(url, 'setup')` |
| | └ button | `app/(setup)/payment.tsx:409-421` | "Pay $1 and start trial" |
| | └ disclosure | `app/(setup)/payment.tsx:408` | `ExternalCheckoutNotice` |
| | └ parental gate | `app/(setup)/payment.tsx:435-440` | `BirthYearGate` — only exists to guard this CTA |
| 2 | Resubscribe CTA | `app/(admin)/subscription/subscribe.tsx:165` | `openExternalCheckout(url, 'resubscribe')` |
| | └ button | `app/(admin)/subscription/subscribe.tsx:230-236` | "Continue" + plan picker |
| 3 | **The choke point** | `src/utils/externalCheckout.ts:38` | `Linking.openURL(checkoutUrl)` — the single native exit |

`externalCheckout.ts:38` is the one place every native checkout leaves the app. It is the
right place for a hard platform assertion, but **not** a sufficient fix on its own — a
disabled exit with the buttons still present is a dead-end UI, not compliance.

### B. Routes into the purchase screens — all must go or become text

| # | Surface | file:line | Label |
|---|---|---|---|
| 4 | Lapsed banner | `SubscriptionLapsedBanner.tsx:51` (CTA `:82-91`) | "Subscribe to continue" |
| 5 | Status `none` | `subscription/index.tsx:242` | "Subscribe Now" |
| 6 | Status `cancelled` | `subscription/index.tsx:371` | "Resubscribe" |
| 7 | Status `expired` | `subscription/index.tsx:391` | "Resubscribe" |
| 8 | Change Plan row | `subscription/index.tsx:469` | nav row → subscribe |
| 9 | Post-signup | `app/(setup)/account.tsx:80` and `:152` | `replace('/(setup)/payment')` |
| 10 | Resume gate | `src/utils/onboardingGate.ts:58` | 0 profiles → `/(setup)/payment` |
| 11 | Deep-link return | `app/payment-return.tsx:79, 86, 88` | routes back into both purchase screens |

### C. ★ In-app purchases with NO browser — the category the brief missed

| # | Surface | file:line | Verdict |
|---|---|---|---|
| 12 | **Switch to Annual** | `subscription/index.tsx:199-209` → `handleSwitchConfirm:118` → `switchPlan` | **Breach. Must go.** Immediate prorated Stripe charge, in-app, no browser. Confirm copy at `:508` says so: "you'll switch to the annual plan now — the unused part of your current month is credited toward it." |
| 13 | Resume Subscription | `subscription/index.tsx:280` and `:329` → `handleResume:101` | **Grey — recommend removing.** Flips `cancel_at_period_end` off, reinstating a future charge that would otherwise not happen. Nothing is charged *now*. Against a strict reading, remove. |
| 14 | Switch to Monthly | `subscription/index.tsx:211-222` → `handleDowngradeConfirm:137` | **Grey.** Parks a Stripe schedule; `:525` — "Nothing is charged or refunded today." Changes a future price rather than making a purchase. |
| 15 | Keep Annual | `subscription/index.tsx:189-194` → `cancelPlanChange` | Costs nothing; only exists to undo #14. Goes with #14. |

Treat #12 as non-negotiable and #13–15 as "remove on Android" unless Leke wants to argue
them — the whole point of the exemption is that it is cheap *because* it's unambiguous.
Keeping a grey action forfeits that.

### D. Explicitly fine — leave alone

- **Cancel Subscription** (`:288-302`, `:344-352`) — not a purchase. Keep.
- **Plans comparison** (`:423-448`) — `PlanCard` with no `onSelect`, informational. Showing
  prices as text is exactly what the exemption permits. Keep.
- **Payment History** (`:451-461`) — administrative. Keep.
- **`/manage-subscription/`** (`settings/base.py:87` → `landing/views.py:70`, linked from
  `trial_ending.html/.txt`) — an **email** link, not app content. Out of scope for the
  exemption, and under consumption-only it becomes our primary recovery channel, so it
  gains importance. Keep, and consider strengthening.
- **Privacy / Terms / password reset** — see §3.

---

## 2. ★ The signup funnel — what actually happens

### How it works today

```
(setup)/intro → account [signup-lite: User + Household, ZERO profiles]
   → members → chores → rewards → allowance → review
   → payment  [$1 Stripe Checkout]
   → webhook stamps household.coppa_consent_at   (subscriptions/services.py:1017-1042)
   → complete [commit-setup: creates ALL profiles + chores + rewards]
```

Two hard constraints, both confirmed in code:

- **`commit_setup` is consent-gated.** `onboarding/views.py:161-164` — 409 while
  `household.coppa_consent_at is None`. Consent is stamped **only** by the
  `subscription_create` invoice webhook (`services.py:1030`).
- **The setup draft is device-local.** `setupStore.ts:12-13` — debounce-persisted to a JSON
  file via `expo-file-system`, master PIN to SecureStore. Deliberate: child PII must not
  reach the server pre-consent (COPPA data-minimisation). **It cannot be moved
  server-side** — that's the constraint that makes this awkward.

### Where an Android parent gets stopped

At `(setup)/payment` — the **penultimate** step, after they have already entered every
child's name, DOB, chores and rewards. They'd see text telling them to go and subscribe on
the web. That is the worst possible position in the funnel for a hand-off.

### Can they resume? Yes — on the phone. The web leg is broken.

**Good news first:** the resume path already exists and needs no new code.
`onboardingGate.ts:57-58` routes a 0-profile household back to `/(setup)/payment`, and
`payment.tsx:162-178` self-corrects — if `getMySubscription()` reports `isEntitled`, it
`replace`s to `/(setup)/complete`, which commits the buffered draft. Consent is already
stamped by then, because `_stamp_consent_from_invoice` fires on **any** new subscription's
first invoice regardless of which surface created it. So:

> Parent builds the draft on the phone → subscribes on the web → **returns to the phone** →
> logs in → lands on payment → entitled → complete → draft commits → household created.
> **This works.**

**★ The bad news is the web leg.** Traced through the code, a parent who pays on the web
never gets a committed household, and the web app ping-pongs:

1. Web has **no local draft** (it's a different device/browser).
2. Login → `nextRouteAfterAuth` → 0 profiles → `/(setup)/payment`.
3. Pays. `successUrl` → `/setup/complete`.
4. `complete.tsx:97` — `if (!hasDraft()) { finishToApp(); return; }` → **commit-setup is
   never called**.
5. `finishToApp` → phase `done` → `navigateNext` (`:121`) → `nextRouteAfterAuth` with
   **0 profiles** → back to `/(setup)/payment`.
6. `payment.tsx:162-178` — entitled → `replace('/(setup)/complete')` → **step 4 again.**

An infinite redirect loop, with the household permanently at 0 profiles until they go back
to the phone. If `profileStore.household` happens to be unhydrated at step 5, the
alternative failure is `/profile-select` with zero profiles — the "broken empty
profile-select" the code comment at `complete.tsx:18-19` was written to avoid.

**Honesty marker:** this is a code trace, not an observed reproduction. I did not run it.
It should be reproduced on the web build before anyone commits to a fix — but the branches
are unambiguous enough that I'd plan for it being real.

This defect is **pre-existing** (it's reachable today by anyone who pays on web with no
draft). Consumption-only makes it the standard Android path, so it becomes ours to fix.

### So: is it a copy swap? No.

The fix is one of two designs, and it's Leke's pick because they differ in product feel,
not just cost:

- **Design A — reorder the Android funnel: subscribe first.** `intro` → account
  (signup-lite) → "subscribe on the web" text step → return entitled → *then* the wizard →
  commit immediately. No draft is ever stranded because there is no draft when they leave.
  Cleaner, and arguably a better funnel than today's. More work: touches setup routing.
- **Design B — keep the order, fix the loop.** Make `complete.tsx`'s no-draft branch
  handle the 0-profile case instead of bouncing (commit a minimal admin-only setup, or land
  on a real "finish setup on your phone" screen). Smaller diff, but leaves the parent
  filling in the whole wizard before being sent away, and Design B's screen is a
  consolation prize.

I'd recommend **A**. It removes the failure mode structurally rather than catching it.

---

## 3. Do Privacy / Terms link-outs breach the exemption?

**No — you were right, and confirmed rather than assumed.** Google's Payments policy
permits administrative link-outs explicitly:

> Developers can refer users to administrative information — like an account management
> page, privacy policy, or to a help center — **as long as the webpage does not eventually
> lead to an alternate payment method** prohibited by the Payments policy.

So the restriction is scoped to purchase-related links. The scope does **not** widen.

**★ But that trailing clause is a live constraint for us, and it points at a conflict with
the plan in §Headline-3.** Our in-app link-outs are:

| Link | file:line | Destination | Status |
|---|---|---|---|
| Privacy | `profile/index.tsx:399` (gated `:103`), `(setup)/account.tsx:261`, `(auth)/direct-notice.tsx:78` | `www.househeld.app/privacy/` → **302 to iubenda** (`landing/views.py:49`) | Clean — chain ends off-domain |
| Terms | `(auth)/direct-notice.tsx:83` | `/terms/` → **302 to iubenda** (`landing/views.py:55`) | Clean |
| Password reset | `(auth)/login.tsx:150` | `www.househeld.app/accounts/password_reset/` (Django) | Clean **today** |

The legal links are safe by construction — they 302 straight off our domain, so no
househeld.app page is ever reached. The password-reset link **does** land on our Django
site, whose `base.html` nav currently offers only "Join the waitlist" and `#coming-soon`
(`landing/base.html:82, 117`). No checkout exists anywhere on it.

**★ Two things follow, and they pull against each other:**

- The moment marketing adds a "Subscribe" / "Get started" CTA to `www.househeld.app`, the
  in-app **password-reset** link starts "eventually leading to" an alternate payment
  method. That's a standing constraint on the marketing site, owned by whoever edits it,
  and nothing in our codebase will catch the regression.
- Which means: **do not put the web subscribe funnel on the same host the in-app links
  reach.** Keep purchase on a separate host (a branded subdomain for the Vercel property —
  the HELD `project_branded_bounce_domain` work) and keep `www.househeld.app` purchase-free.
  Convenient, because that's also the answer to the §Headline-3 domain gap.

---

## 4. Is it genuinely OTA-able?

**Mechanically yes — every change is JS/TS.** Platform checks, conditional rendering, copy
constants, routing. No native module, no new dependency, no `Podfile.lock` or gradle
change, nothing touching `mobile/ios/` (committed) or `mobile/android/` (generated). It
removes capability rather than adding it. One bundle, `Platform.OS === 'android'` gated at
runtime, so iOS is untouched by construction.

**★ One caveat that matters, and it inverts the usual advice:** do **not** rely on OTA for
the first Android submission. An Expo OTA lands on a *later* launch — the embedded bundle
runs first. An AAB whose embedded bundle still contains the purchase link-out is a
non-compliant binary at review time and on every first launch, regardless of what's on the
`production` channel. Android hasn't shipped yet, so the correct move is simply: **build
the change into the next Android binary**, and treat OTA as the mechanism for subsequent
fixes only.

---

## 5. The estimate

| # | Workstream | Days | Notes |
|---|---|---|---|
| 1 | Platform-gate util + copy constants in `src/constants/` | 0.5 | one predicate, one string set; no inline literals per house rules |
| 2 | **★ Setup funnel: Design A reorder (or B loop fix)** | **2–3** | the load-bearing item; touches R2 consent-gated commit — the most delicate path in the app |
| 3 | `(setup)/payment.tsx` + `subscribe.tsx` Android text-only variants | 1 | includes retiring the now-orphaned `BirthYearGate` mount and `ExternalCheckoutNotice` on Android only |
| 4 | `subscription/index.tsx` — remove 5 actions (#12–15 + 4 route CTAs), text substitutes | 1 | five separate status branches, each needing its own true copy |
| 5 | `SubscriptionLapsedBanner` → text-only | 0.5 | it's the lapsed-recovery surface; copy must actually help |
| 6 | **Tests** | **2–3** | ~20 existing test files touch these surfaces; each needs an Android variant, plus a **compliance wall test** asserting no purchase route is reachable on Android |
| 7 | Self-audit, PR, release, device gate | 1 | tier 2 (money/entitlement/COPPA paths touched) |
| | **Total** | **8–10** | ≈ two calendar weeks with review and the device gate |

The 20 test files are `__tests__/screens/SetupFunnelChargeDisclosure`,
`SetupPaymentExternalCheckout`, `SetupPaymentPlansRetry`, `SetupCompleteGate`,
`SubscriptionCheckout409`, `SubscriptionPlanComparison`, `SubscriptionSwitchToMonthly`,
`KidsParentalGates`, plus the `stores/` and `utils/` suites for
`externalCheckoutStore`, `subscriptionStore`, `entitlementStore`, `setupStore`,
`onboardingGate`, `checkoutGuard`. iOS assertions all stay valid — this is additive test
work, not rewrites.

### ★ What I'm least confident about, in order

1. **The funnel reorder (#2).** The 2–3 days assumes Design A and no surprises in the
   consent-gated commit path. That code carries COPPA invariants and a 409-polling
   handshake; if reordering perturbs the consent-wait window, this could reach 5 days. It's
   also the only item where I'm working from a code trace rather than an observed
   reproduction of the bug it fixes.
2. **Whether a Play reviewer accepts our text-only phrasing.** Google's own examples are
   short and blunt ("Go to our website to upgrade your subscription to Premium"). Ours has
   to explain a $1 non-refundable consent charge and a 7-day trial without a link. That copy
   may take a round trip with review, which is calendar time we don't control.
3. **The domain dependency.** "Subscribe on househeld.app" needs a real web purchase surface
   on a presentable host. That's not in my estimate at all — it's separate, HELD, and it
   gates the copy in #3–5, because the copy has to name a URL.
4. Whether Leke wants to keep any of the grey actions #13–15. Keeping them means arguing a
   position with Google instead of being obviously compliant, and I'd want that decided
   before #4 starts, not during.

**★ The domain item is the one most likely to make "two weeks" wrong**, and it's not
engineering days — it's a dependency. Worth naming to Bryson separately rather than
folding into the number.

---

## 6. Reverse path — what gets thrown away if we later enrol?

**Very little. This is genuinely cheap in throwaway terms.**

| Item | Fate on enrolling |
|---|---|
| Platform gate + copy constants (#1) | **Deleted** — ~0.5 day discarded |
| Android text-only variants (#3, #4, #5) | **Deleted** — ~2.5 days discarded |
| Android-variant tests (#6) | Mostly **deleted**; the compliance wall test inverts to assert the *enrolled* contract |
| **★ Setup funnel reorder / loop fix (#2)** | **KEPT — permanently.** The web-leg loop is a real defect on its own; fixing it is owed regardless. Subscribe-before-wizard is arguably the better funnel even with in-app purchase restored. |
| The `externalCheckout.ts` choke point | **KEPT** — it's where `launchExternalLink` would slot in |

So roughly **3 of the 8–10 days is discardable**, and the most expensive single item is a
keeper. Nothing in the enrolment work (native module, `externaltransactions` backend
reporting) is touched or duplicated by consumption-only — the two are **additive, not
alternative implementations of the same thing**.

That materially strengthens the §7 recommendation from the previous recon: consumption-only
isn't a detour we'd have to unwind, it's a subset we'd build on.

---

## Recommendation (not acted on)

Ship consumption-only with **Design A**, budget **two weeks**, and track the branded-domain
dependency as a separate blocker rather than inside the estimate.

Decisions needed from Leke before build:
1. **Design A or B** for the funnel (I recommend A).
2. **Grey actions #13–15** — remove for a clean posture, or keep and argue? (I recommend remove.)
3. **Where the web purchase funnel lives**, since the copy has to name it — and it must not
   be `www.househeld.app`, per §3.

---

## Sources

- [Understanding Google Play's Payments policy](https://support.google.com/googleplay/android-developer/answer/10281818?hl=en) — consumption-only definition, administrative-links allowance
- `docs/sweeps/PLAY_EXTERNAL_CONTENT_LINKS_RECON.md` — programme requirements, fees, enrolment
