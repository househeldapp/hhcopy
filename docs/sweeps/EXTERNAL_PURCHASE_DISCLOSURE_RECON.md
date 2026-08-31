# External-purchase disclosure + obscured plan card — RECON (Phase H)

Risk tier: **2** (payments/entitlement surface + shared UI component change).
Status: **HOLD** — nothing implemented. Two items need Leke's decision:
the disclosure wording, and which layout fix to take.

Context: Apple rejected 1.0.12 under 3.1.1. App is US-only (1 available /
174 not, base country US), so 3.1.1(a) requires no entitlement — we are
contesting. The two UI issues below are real regardless of the appeal outcome.

---

## 1 — Pay CTA gives no pre-tap indication it leaves the app

### Finding

The word "browser" appears on the payment screen **only after** the CTA is
tapped:

| Site | String | When |
|---|---|---|
| `app/(setup)/payment.tsx:380` | `Finish payment in your browser…` | button title, `step === 'redirecting'` — post-tap |
| `app/(setup)/payment.tsx:206` | `It looks like the payment wasn't finished. Complete it in your browser…` | abandonment recovery — post-tap |
| `app/(admin)/subscription/subscribe.tsx:232` | `Finish your payment in the browser — we'll pick up when you return.` | post-tap |

Pre-tap there is nothing. `Pay $1 and start trial` is a full-width
`variant="primary"` `Button` (`Colors.primary` fill, 48pt min height) pinned in
a `ScreenFooter` — visually indistinguishable from an IAP CTA, which is exactly
the pattern-match the rejection turns on.

**Both link-out sites have the gap**, not just the one under review:

- `app/(setup)/payment.tsx:254` → `openExternalCheckout(url, 'setup')` — "Pay $1 and start trial"
- `app/(admin)/subscription/subscribe.tsx:161` → `openExternalCheckout(url, 'resubscribe')` — "Continue"

These are the only two callers of `openExternalCheckout`. Recommend covering
both; App Review looks at the whole app, and the admin re-subscribe path is
reachable from a lapsed account.

### Copy constraints (what the wording must not break)

`mobile/__tests__/screens/SetupFunnelChargeDisclosure.test.tsx` pins:

1. The four `$1` / non-refundable literals, byte-exact (lines 97, 109, 119, 129).
2. `expect(screen.queryByText(/free/i)).toBeNull()` on all three funnel screens
   (lines 140, 146, 152, 223) — **any new string containing the substring
   "free" fails the suite**, including "freely", "hassle-free", "fee-free".

New copy is additive; no pinned literal moves.

### Proposed wording — ★ NEEDS APPROVAL

Placement recommendation: a `variant="caption"` line **inside `ScreenFooter`,
immediately above the button**. Rationale — it is the one position that cannot
be scrolled out of view (see §2: today the reviewer never scrolled), and it
reads as attached to the CTA rather than as more fine print in the body. It
does not sit adjacent to any pinned literal.

**Option A — recommended.** Factual, plain-language, two sentences:

> Opens your web browser to complete payment on our website — this is not an
> App Store purchase. Apple doesn't process it, and you'll manage or cancel
> the subscription in HouseHeld.

Why A: names the mechanism (browser), names the venue (our website), negates
the IAP reading explicitly, and pre-empts the "where do I cancel?" expectation
Apple worries about. The second clause also disambiguates the existing
`cancel anytime in Settings` string, which can be misread as iOS Settings.
No "free". 178 chars ≈ 2 lines at caption size / 375pt.

**Option B — minimal, one line:**

> Opens your web browser to complete payment on our website — not an App Store
> purchase.

**Option C — maximum conservatism, Apple-template-flavoured:**

> This purchase is made outside the App Store. Tapping below opens your web
> browser, where payment is handled by HouseHeld and our processor, Stripe.
> Apple account payment methods, App Store subscription management and App
> Store refunds don't apply.

★ Tradeoff on C: the phrasing tracks Apple's **External Purchase Link
Entitlement** disclosure sheet. We do not hold that entitlement, and our appeal
argues we do not need it on the US storefront. Shipping near-template text
could be read as operating under an entitlement we don't have. A is the
lower-risk position while contesting; C is the one to pick if the appeal fails
and we comply instead.

Also proposed with the copy:

- An `open-outline` Ionicon inline in the caption (decorative,
  `accessibilityElementsHidden`).
- `accessibilityHint` on the CTA — "Opens your web browser". This needs an
  additive optional prop on `src/components/ui/Button.tsx` (which currently
  exposes no a11y passthrough). Additive and defaulted, but it is a shared
  component — flagging the blast radius rather than sneaking it in.
- **Not proposed:** changing the button title. `Pay $1` is load-bearing legal
  copy and item 3 of the brief puts it out of scope.

---

## 2 — Annual card clipped above the CTA

### Diagnosis: neither hypothesis in the brief. It is plain overflow.

`ScreenFooter` (`src/components/ui/ScreenFooter.tsx`) is a **plain flex sibling**
of the `ScrollView` — no `position: 'absolute'`, no overlay. So nothing is
behind it and no `contentInset` is missing. `payment.tsx` is
`SafeAreaView(flex:1) > [header, ScrollView(flex:1), ScreenFooter]`.

The real cause: **scroll content is ~1.8× the viewport, and the clip boundary
lands in the middle of the Annual card.** The card is reachable by scrolling,
but the fold slices it mid-card directly above a large blue payment button,
with the default iOS scroll indicator (which is invisible until you touch) as
the only cue. Read at a glance, that is "one plan and a payment button".

Computed from `src/constants` tokens at 375pt width, default text size, both
plans present (real feature lists: 5 monthly / 6 annual, from
`backend/apps/subscriptions/management/commands/sync_subscription_plans.py:24-39`):

| Element | Height |
|---|---|
| scroll `paddingTop` (`Spacing.md`) | 20 |
| hero — `h2` + gap + 4 lines of `body` disclosure | 120 |
| gap | 20 |
| "Choose your plan" label + gap | 28 |
| PlanCard — monthly (pad 40, border 4, name 28, price 36, 5 features 136, mb 12) | 256 |
| PlanCard — annual (+ BEST VALUE badge 26, /mo line 28, 6th feature 26) | 336 |
| gap | 20 |
| Today / After-day-7 cost card | ~150 |
| scroll `paddingBottom` (`Spacing.md`) | 20 |
| **total content** | **~970** |

Annual card occupies **y 444 → 780** of that content.

| Device | Viewport for the ScrollView | Annual card visible |
|---|---|---|
| iPad Air, iPhone compat mode (375×667, insets t20/b0) | 667 − 20 − 40 header − 56 footer = **551** | **107 / 336 = 32 %** |
| iPhone 15 Pro (390×852, insets t59/b34) | 852 − 59 − 40 − 90 = **663** | 219 / 336 = 65 % |

★ Two consequences worth stating plainly:

1. **This is not compat-mode-specific.** The Annual card is clipped on a
   current iPhone too — compat mode only took it from 65 % to 32 %. Apple saw a
   sharper version of a defect that is live in production.
2. **The §1 disclosure makes it worse.** A 2-line caption in the footer costs
   36pt of viewport → compat-mode visibility drops 32 % → **21 %**. The two
   items are coupled and must land in one change.

`Text` (`src/components/ui/Text.tsx`) sets no `allowFontScaling={false}` or
`maxFontSizeMultiplier`, so Dynamic Type scales every number in that table.
Overflow grows with text size; any fix that only tunes constants fails "at
every text size".

### Proposed fix — ★ NEEDS A DECISION

**Fix 1 — clearance + a real scroll cue (necessary, not sufficient).**
`paddingBottom: Spacing.lg` on `contentInner` (32; matches all six sibling
setup screens — `payment.tsx` is the lone `Spacing.md` outlier), plus a fade at
the ScrollView's bottom edge so a clipped card reads as "more below" instead of
"cut off". `expo-linear-gradient` is already in `ios/Podfile.lock` — OTA-safe,
no binary implication. Size-independent, so it holds at every text size.
Does **not** get both cards above the fold.

**Fix 2 — compact PlanCard in the picker context (recommended, with Fix 1).**
The two cards repeat five byte-identical feature bullets; that duplication is
what blows the height (136pt + 162pt of the 592pt picker). An additive
`compact` prop rendering badge + name + price + per-month and no bullet list
cuts each card to 120 / 174:

| | today | with Fix 2 |
|---|---|---|
| total content | ~970 | ~672 |
| annual card | y 444–780 | y 188–362 |
| visible, compat mode + disclosure (viewport 515) | 21 % | **100 %** |

Both plan cards then render fully above the fold in the exact environment Apple
reviewed, and the cost card is what scrolls. Feature bullets are already sold
on `/(setup)/intro`, so nothing is lost at signup. `PlanCard` is shared with
`(admin)/subscription/index.tsx` (manage) and `subscribe.tsx` — `compact`
defaults off, so both keep today's rendering.

Fix 2 is a visible content change at the money step, which is why it is a
decision and not something I'll assume.

### Verification plan (build phase)

- Render assertions for the new caption on both link-out screens + a negative
  parity assertion that no pinned `$1` literal moved and `/free/i` still
  matches nothing.
- ★ Geometry is **not** verifiable in jest (Yoga doesn't run there) or by
  screenshot from here. The compat-mode check is an iPad simulator run of an
  iPhone-only build — offering to do that during build; otherwise it is Leke's
  device gate. Numbers above are computed from tokens, not measured on device.

---

# BUILD RESULTS

Built as Option A + Fix 1 + Fix 2. ★ NO OTA.

## ★ MEASURED compat-mode geometry (item 5)

Not computed — **measured**, on the iPad Air 11-inch (M3) simulator running the
iPhone-only build in iPhone compatibility mode. Method: a temporary harness at
the index route seeded the store with production plan data (names/prices/
features byte-identical to `sync_subscription_plans.py`), the real
`(setup)/payment` tree rendered unmodified, and each `PlanCard` reported
`measureInWindow` against the scroll region's own frame. All instrumentation was
removed before commit.

Compatibility mode measures **375×667, insets top 20 / bottom 25** — confirming
the assumption in the recon above.

| | scroll viewport | Annual card | **Annual visible** |
|---|---|---|---|
| **Before** (no disclosure, full cards, `Spacing.md`) | y 61, h 525 → 61–586 | y 513, h 324 | **73 / 324 = 23 %** |
| **After** (disclosure + Fix 1 + Fix 2) | y 61, h 475 → 61–536 | y 377, h 150 | **150 / 150 = 100 %** |

Monthly was 100 % in both.

★ The "before" screenshot reproduces the rejection exactly: the word "Annual"
is sliced mid-glyph by the "Pay $1 and start trial" button, with the monthly
card's five feature bullets filling the screen above it. 23 % against the 32 %
computed from tokens — the token model was slightly optimistic (the footer
measures taller than modelled), so the live defect was **worse** than reported.

After the fix, both plan cards, the new disclosure caption and the CTA all fit
on screen in compat mode with no scrolling at all.

## What landed

| File | Change |
|---|---|
| `src/components/subscription/ExternalCheckoutNotice.tsx` | **new** — Option A copy + a11y hint, exported as constants, one source for both sites |
| `app/(setup)/payment.tsx` | notice in `ScreenFooter` above the CTA (idle only) · `accessibilityHint` · `compact` plan cards · `paddingBottom` md → lg · `ScrollFadeEdge` |
| `app/(admin)/subscription/subscribe.tsx` | notice + hint above the Continue CTA (gated on `plans.length > 0`) |
| `src/components/subscription/PlanCard.tsx` | additive `compact` prop, **default false** |
| `src/components/ui/Button.tsx` | additive optional `accessibilityHint` passthrough |
| `src/components/ui/ScrollFadeEdge.tsx` | **new** — decorative bottom fade, `pointerEvents="none"`, a11y-hidden |
| `src/hooks/useScrollEndFade.ts` | **new** — overflow + not-at-end state; geometry in a ref so a scroll re-renders at most twice |
| `src/constants/colors.ts` | `backgroundFade` token (zero-alpha `background`, not `'transparent'`) |
| `__tests__/screens/ExternalCheckoutNotice.test.tsx` | **new** — 10 tests |
| `__tests__/components/PlanCardCompact.test.tsx` | **new** — 6 tests |

## Self-audit

`tsc` 0 · lint 0 errors (279 pre-existing warnings, none added) ·
`format:check` clean · **jest 175 suites / 1102 tests green**.

- **`compact` defaults OFF** — asserted three ways (prop omitted entirely, omitted
  in the picker shape with `onSelect`, and explicit `compact={false}`), so the
  manage and re-subscribe screens keep today's full card.
- **Negative parity** — the hero disclosure and the `Today · $1.00` caption still
  render byte-for-byte, `queryByText(/free/i)` is still null on the payment
  screen with the new copy present, and both new strings are asserted not to
  contain any form of "free" (the trap: `SetupFunnelChargeDisclosure` would
  break three files away over a "hassle-free").
- **No new dependency.** `expo-linear-gradient` is already in
  `ios/Podfile.lock` — OTA-safe, no binary implication.
- a11y: hint on both CTAs; fade and the notice icon are decorative and hidden.

## Landmines for next time

- ★ **Metro will not start on this shell's Node 19** — `configs.toReversed is
  not a function`, the same fault as `eas update`. Run it under
  `~/.nvm/versions/node/v20.20.2/bin`.
- ★ **`simctl` cannot dismiss the "Open in HouseHeld?" SpringBoard confirm** that
  a dev-client deep link raises, and System Events couldn't see the Simulator
  window to click it. The way around it is a **Release** simulator build (JS
  bundled → boots straight into the app) launched with plain `simctl launch`, no
  URL. A stale confirm survives across launches — reboot the simulator to clear
  it.
- `find`-ing `HouseHeld.app` in DerivedData picks up **stale Release products
  from months ago**; select the configuration directory explicitly.
- `expo run:ios` rewrites `ios/HouseHeld.xcodeproj/project.pbxproj` and
  `ios/Podfile.lock`. Both were reverted — committed `ios/` is authoritative and
  EAS never prebuilds.

## Open — Leke's gates

1. Device gate on a real iPhone: the disclosure reads correctly under Dynamic
   Type (the fade cue is size-independent, but the caption grows).
2. The Apple reply itself — this PR is the UI half of the 3.1.1 response.
3. ★ Follow-up PR (agreed, not folded in): the fade cue on
   `(setup)/chores.tsx` and `(setup)/rewards.tsx`, which suppress
   `showsVerticalScrollIndicator` on content that grows per item.

---

## 3 — Do other pinned-footer screens share it?

**The Modal-footer class (content hidden *behind* an overlay): no — nowhere in
the app.** Every bottom CTA is a flex sibling. Swept all seven `ScreenFooter`
hosts (`(setup)/{payment,account,allowance,chores,members,review,rewards}`,
plus `(admin)/_layout.tsx` which only references it in a comment) and every
`position: 'absolute'` + `bottom:` pair in `app/` and `src/`. The nine hits are
an avatar camera badge (`(app)/profile/edit.tsx:674`), toasts, tab underlines,
splash art, the photo viewer, and `PortalSafeModal` — all overlays by design,
none over a scroll region with a CTA. `(admin)/subscription/subscribe.tsx` puts
its Continue button *inside* the ScrollView, so it has no pinned footer at all.

**The sibling class (content overflows and terminates flush at the clip edge
with no cue): yes, three screens, two of them worse than payment.tsx.**

| Screen | Shares it? | Note |
|---|---|---|
| `(setup)/chores.tsx:192` | **Yes — worse** | `showsVerticalScrollIndicator={false}` removes the only cue, and content grows per chore |
| `(setup)/rewards.tsx:153` | **Yes — worse** | same flag, same growth-per-reward |
| `(setup)/review.tsx:40` | Yes | grows per member; indicator kept |
| `(setup)/members.tsx`, `account.tsx`, `allowance.tsx` | Low | bounded content; `account.tsx` has a nested notice ScrollView, already commented, separate concern |

`chores.tsx` / `rewards.tsx` suppressing the scroll indicator is the same defect
with the cue deliberately switched off. Recommend the Fix-1 fade cue be applied
there too — **but as a follow-up PR**, not folded into a tier-2 payments change
in flight against a live rejection.
