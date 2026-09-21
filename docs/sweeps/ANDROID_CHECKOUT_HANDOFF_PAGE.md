# Android checkout handoff page — `linkUri` points at us, not Stripe

**Risk tier:** 2 (money path, new endpoint, new model).
**Status:** BUILT, CI-green locally. Device gate OPEN. **Production release HELD.**
**Branch:** `feature/android-checkout-handoff-page` → `develop`.

---

## The problem

The Android link-out shipped in #751 passes the raw Stripe URL as Play's `linkUri`.
Play **displays that URL to the parent** on its user-choice screen, so what a parent
sees mid-purchase is a wall of `checkout.stripe.com/c/pay/cs_live_…` — different every
attempt, so it can never become familiar — sitting beside Play's own warning that "the
developer will be responsible for all aspects of payments including refunds".

**Not a compliance breach.** Digital-content-offer links do not need declaring;
established from Google's docs and the Console's own text. This is a trust and UX
problem on the most sensitive screen in the funnel.

## The fix

`linkUri` becomes `https://househeld-web.vercel.app/checkout?c=<16-char code>`. The page
exchanges the code for the Stripe URL and forwards. Same shape as the existing
`payment-return` bounce page, reversed: that one bounces back INTO the app after Stripe,
this one bounces OUT to Stripe.

### Why the session is NOT created at redeem time

The rejected alternative was to mint an *intent* and have the page's request create the
Checkout Session. It reads cleaner and avoids orphan sessions on abandonment, but it
drags the 409 already-subscribed guard, the server-owned trial determination (`is_new`,
`$1` + 7-day) and household resolution into an **unauthenticated** request, and moves
the error surface with them — "You already have an active subscription" would render in
a browser tab instead of on the screen the parent is standing on. Too large a money-path
change for a cosmetic gain. Orphan sessions on abandonment are unchanged from today.

## Lifetime semantics — the two windows are anchored differently

| Window | Anchor | Value | What it is for |
|---|---|---|---|
| `expires_at` | mint | 30 min | bounds the FIRST redeem |
| grace | `redeemed_at` | 10 min | bounds RETRIES of that redeem |

Worst case a code is live for 40 minutes.

★ **The TTL is sized for Play's Family Link consent screen, not for slow reading.**
HouseHeld is child-directed, so that screen is in-path, and it can involve a second
device and a second person. Anything under ~5 minutes breaks precisely the case we
cannot afford to break.

★ **What "single use" means here.** The code maps to exactly one session, permanently,
and dies promptly. It does **not** mean the second HTTP request fails. Redeem marks
`redeemed_at` on first read but keeps serving the *same* URL for the grace window,
because the failure that actually bites is *marked consumed, then the response is lost
in flight* — a closed tab, a dropped tunnel — which under strict burn-once is a dead end
for a parent who did nothing wrong. Re-serving the identical URL to the identical code
grants no capability the first redeem did not already grant. Never re-servable: a
different session, a later session, or anything past the grace window.

## The page's four states

None of them is blank; a blank screen mid-payment is the failure this page exists to prevent.

| State | Screen |
|---|---|
| resolving | spinner, "Taking you to secure checkout", names Stripe |
| forwarding | same + **Continue to secure checkout** button (browsers silently block programmatic redirects — the `payment-return` lesson) |
| expired / used | "This checkout link has expired… tap Subscribe again to get a fresh one." No retry: a fresh code is the only fix |
| network / 5xx | "We couldn't start checkout" + **Try again**, which works because of the grace window |

★ The "nothing tappable, cannot name `househeld.app`" constraint from the in-app fallback
copy does **not** apply here. That governs *in-app* surfaces under Play policy; this page
is already in the external browser, past the link-out.

## Security

* **Open redirect, closed.** `checkout_url` is captured server-side from the session just
  created and is never read from the request body. Covered by
  `test_a_client_supplied_url_cannot_become_the_redirect_target`.
* **Code in the body, not the path** — an unauthenticated GET would write a live bearer
  capability into every access log and proxy log in between.
* **`AllowAny` is the design.** The caller is a browser Play just opened, mid-payment: no
  session, no JWT, no cookie. Authentication is the code — 80 bits, one session, dead in
  30 minutes.
* **Own throttle scope** (`checkout_handoff`, 60/min) rather than the default `anon`
  100/hour: mobile carriers put many parents behind one NAT address, and a rate tuned for
  credential stuffing would lock out real payers. Brute force is not the threat at 80 bits.
* **Not a new exposure class.** The Stripe URL it replaces is already a bearer capability,
  with a 24-hour life; this one expires in 30 minutes and reads as ours.

## ★ The fail-OPEN inversion

A **missing** handoff code links out to Stripe directly rather than failing closed, and
this deliberately inverts the rule in the same file.

The fail-CLOSED rule next door is justified by an asymmetry that does not hold here. The
Play *reporting token* is minted separately inside `launchPlayLinkOut`; a missing handoff
code costs no compliance and no attribution. It costs a scruffy URL on Play's screen —
visible, harmless, and exactly what shipped before this change. Failing closed would block
a real purchase to avoid an ugly hostname.

★ Which makes this **deploy-before-OTA**: a bundle asking for `with_handoff` against a
backend that does not know the field gets no code back and degrades quietly to today's
behaviour.

## ★ Ablation — run, not asserted

The whole PR is one claim about what string reaches `linkUri`, so the guard was failed on
purpose. Reverting the branch to `const linkUri = checkoutUrl` and running
`__tests__/utils/checkoutHandoffLinkUri.test.ts`:

```
✕ hands Play OUR url and never the Stripe one
Tests: 1 failed, 12 passed, 13 total
```

Exactly one failure, and it is the test carrying the claim. Restored after.

★ The in-file `the central assertion discriminates` test is a **sensitivity check**, not
the ablation — it shows the assertion set rejects a Stripe URL. Do not read it as proof
the guard fires; the manual run above is that proof.

## What is NOT touched

* **iOS.** Apple 3.1.1 wants a real external browser landing on the payment page, there is
  no Play screen to reassure, and 1.0.23 is in review. Pinned by two regression tests so a
  later pass that "unifies the two paths" fails loudly.
* **Web.** `Platform.OS === 'web'` still assigns `window.location.href` directly.
* **The Play token chain.** `playLinkOut.ts` is unchanged — availability → mint → POST →
  launch, all still fail-closed.
* **`prune` scheduling.** Folded into `drain_outbox`, which is already scheduled. A new
  sweep with its own Scheduler entry is a sweep that silently never runs.

## Self-audit

| Check | Result |
|---|---|
| `tsc --noEmit` | 0 errors |
| `eslint app src __tests__` | 0 errors, 346 warnings (all pre-existing) |
| prettier | clean |
| jest | 1285 passed / 190 suites |
| `ruff format` + `ruff check` | clean (renamed `HandoffUnavailable`→`…Error` and fixed a Yoda condition rather than suppressing) |
| `mypy apps/subscriptions config` | Success, 69 files |
| `pytest` (full, `--create-db`) | 1599 passed, coverage 90.27% (gate 75%) |

New deps: none. Public contract changes: `with_handoff` request field and `handoff_code`
response field on `POST /subscriptions/checkout/` (both additive, default off); one new
endpoint.

## Open — device gate

Emulator with Play, same method as the #751 gate:

1. Fresh link-out from the app; confirm Play's user-choice screen shows
   **`househeld-web.vercel.app/checkout?c=…`**, not a Stripe URL.
2. Forwarding lands on Stripe Checkout.
3. An expired/reused code renders the expired screen, not a blank page.
4. Token count still increments — the reporting chain is untouched but it shares the path.

★ **Set the Billing Lab US country override LAST — it expires after 2 hours.**

★ **Release order is hard:** backend deploy → web deploy (Vercel, automatic on `main`) →
verify the live `/checkout` page loads → only then `eas update`. A bundle pointing at a
page that 404s strands a parent mid-payment.

★ **Production release HELD** pending Leke. It triggers Google's first full review of the
app including the name, and that is one-shot.
