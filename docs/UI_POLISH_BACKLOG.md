# UI polish backlog — post-verdict

**Status:** HELD until App Review returns a verdict on 1.0.25.
**Why held:** 1.0.25 carries `expo-channel-name: production`. An `eas update` on
that branch reaches the reviewer's device mid-review, and they would be running
code we did not submit. No OTA to production for any reason until the verdict.

All three ship as **one OTA** once the hold lifts.

---

## The toolkit constraint (applies to every screen below)

The Welcome screen's house illustration — the visual reference for this work — is
built from **React Native primitives and icon fonts**, not vector art:

- 11 `View` / `Animated.View` elements compose the house
- `@expo/vector-icons` (`Ionicons`, `MaterialCommunityIcons`) for the $, star,
  gift and tick badges
- `react-native-reanimated` for motion

**Available (present in the binary, verified in `ios/Podfile.lock`):**
`RNReanimated 4.1.6` · `ExpoFont` · `ExpoImage` · `ExpoLinearGradient` ·
`RNGestureHandler`

**NOT available — using either forces a new binary and breaks the OTA:**
`react-native-svg` · `lottie-react-native`

Both are absent from `package.json` *and* `ios/Podfile.lock`. Confirm any new
dependency is JS-only before adding it.

---

## 1. `(setup)/account` — "Welcome back, what should we call you?"

A large empty expanse with a single text field. No illustration, no warmth, and
it is one of the first screens a new parent sees.

## 2. `(setup)/complete` — "You're all set!"

A bare checkmark on an otherwise empty screen at the emotional high point of
onboarding.

**Fold in the copy fix already committed on `fix/onboarding-copy-trial-string`:**
the screen said *"Your trial is active"*, but it is shared by both purchase paths
and only the Stripe $1 flow opens a trial — an Apple IAP has none. Run A landed
here with `trial_ends_at: null` and the copy asserted a trial that did not exist.
Corrected to *"Your subscription is active"*, true on both paths.

## 3. `(admin)/subscription/subscribe` — the "Still Confirming" result state

A grey clock and a five-line paragraph, shown to someone who is anxious about
money. The message is **correct and must not be weakened** — it is the #770 fix,
and the wording is deliberately careful not to assert that a payment succeeded
when the server has not confirmed it. Only the *feel* is wrong.

★ Do not let a redesign reintroduce "Payment Received" or "your payment went
through" on this path. Those strings are guarded by explicit negative assertions
in `__tests__/screens/SubscribeExternalReturn.test.tsx`
(`queryByText('Payment Received') → null`) across three return scenarios. If a
redesign trips those tests, the redesign is wrong, not the tests.

---

## Verified OTA-able

No native module is required for any of the three. Confirmed by inspecting
`WelcomeHero.tsx`, which achieves the reference look with zero vector-art
dependencies.
