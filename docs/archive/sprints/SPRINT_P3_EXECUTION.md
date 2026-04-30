# Sprint P3: Points, Rewards, Allowance Polish — Execution Document

**Sprint:** P3 (Phase 2, Sprint 3 of 4)
**Duration:** ~2 days
**Scope:** 5 items — point value range expansion, tap-to-type on increment controls, point conversions visible everywhere, rewards search bar, allowance payment date display
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** Phase 1 (M1–M4) + Sprints P1 + P2 complete

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors, spacing, typography, or shadow definitions.

### Relevant Tokens for This Sprint

```
Point/currency displays    → Colors.secondary (#ebad25) — gold for points/coins
Input borders              → Colors.border (#E2E8F0)
Input focus border         → Colors.primary (#2563EB)
Disabled state             → Colors.textTertiary (#94A3B8)
Search bar background      → Colors.surfaceSecondary (#F1F5F9)
Search bar placeholder     → Colors.textTertiary (#94A3B8)
Payment date text          → Colors.textSecondary (#64748B)
Next payment highlight     → Colors.info (#3b82f6)
```

### Point-to-Dollar Conversion Reference

The app uses a **10:1 ratio** (10 points = $1.00):
```
Points  →  Dollars
10      →  $1.00
50      →  $5.00
100     →  $10.00
250     →  $25.00
500     →  $50.00
```

Bryson wants the range to support up to **100 points with 50-cent increments**, meaning the stepper goes in increments of **5 points** (5 points = $0.50). Maximum is **500 points = $50.00**.

Wait — re-reading Bryson's feedback: "Range of 1-100 points with 50-cent increments, supporting up to $50 equivalent (e.g., 250 points = $2.50, 450 points = $4.50)."

This is ambiguous. His examples suggest the existing 10:1 ratio stays but he wants to be able to set values up to 500 points ($50). The "1-100" may refer to dollar range, not point range. Let's implement:
- **Minimum:** 0 points ($0.00)
- **Maximum:** 500 points ($50.00)
- **Stepper increment:** 5 points ($0.50)
- **Manual entry:** any integer from 0-500
- **Conversion always visible:** "X pts = $Y.YY"

---

## 2. Item Specifications

### M1: Point Value Range Expansion

**Files:** Every screen with point value input:
- Chore creation (`app/(admin)/chores/create.tsx`) — reward points field
- Chore edit (`app/(admin)/chores/edit/[id].tsx`) — reward points field
- Reward creation (`app/(admin)/rewards/create.tsx`) — point cost field
- Reward edit (`app/(admin)/rewards/edit/[id].tsx`) — point cost field
- Manual point adjustment (`app/(admin)/allowance/adjust.tsx`) — adjustment amount field
- Any other screen with point inputs

**Changes:**

1. **Update stepper constraints:**
   - Minimum: 0
   - Maximum: 500
   - Step increment: 5 (each tap of +/- changes by 5 points = $0.50)
   - Find all places where max/min/step are defined and update

2. **Update validation:**
   - Manual text entry (from M2 below) should accept 0-500
   - Values outside range: clamp to 0 or 500
   - Non-numeric input: reject

3. **Dollar conversion display must update:**
   - Ensure the "$X.XX" display recalculates correctly for all values 0-500
   - Formula: `dollars = points / 10`
   - Display format: `$${(points / 10).toFixed(2)}`

---

### M2: Tap-to-Type on +/- Increment Buttons

**Files:** Same screens as M1 — every point value input component

**Current behavior:** Only +/- buttons to change values. Tedious for large values.

**New behavior:** Tapping on the **number/value display itself** opens a text input so you can type a custom amount directly.

**Implementation:**

Find the point stepper component (likely a reusable component, or repeated inline). The pattern should be:

```
[ - ]  120 pts ($12.00)  [ + ]
         ↑ tap here to type
```

**Option A (inline edit — recommended):**
- The point value display is normally a `Text` component
- Wrap it in a `Pressable`
- On press: replace the `Text` with a `TextInput` pre-filled with current value
  - `keyboardType="number-pad"`
  - `autoFocus={true}`
  - `selectTextOnFocus={true}` (so user can immediately type a new value)
- On blur or submit: validate (0-500 range, integer), update the value, switch back to `Text` display
- On blur with invalid input: revert to previous value

**Option B (modal overlay):**
- On press: show a small modal/bottom sheet with a number input
- Input pre-filled with current value
- "Done" button to confirm
- Dismiss to cancel

**Recommendation:** Option A (inline edit) — simpler, faster interaction, no modal overhead.

**Component approach:**
If there's a shared `PointStepper` or `IncrementControl` component, update it once. If the stepper is repeated inline across screens, create a reusable component:

```typescript
// src/components/ui/PointStepper.tsx
// Props: value, onChange, min, max, step, showConversion
// UI: [ - ] [tappable value display] [ + ]
//      Tap value → inline TextInput
//      Below: "$X.XX" conversion text (if showConversion=true)
```

**Dollar conversion text should be tappable too** — Bryson said "make the conversion text clickable and pull up an entry overlay to enter the amount." So tapping "$12.00" should also open the same text input, but for dollar entry:
- User types dollar amount (e.g., "15.00")
- Convert to points: `points = dollars * 10`
- Clamp to valid range
- Update the point value

This means the tappable area covers both the point number AND the dollar text.

**Apply to ALL point input locations:**
- Chore creation/edit: reward points
- Reward creation/edit: point cost
- Manual point adjustment: amount
- Any other +/- stepper for points

---

### M7: Keep Point Conversions Visible on All Point Inputs

**Files:** Same screens as M1/M2

**Current state:** Some point inputs show the dollar conversion, some don't.

**Change:** EVERY point input field in the app must show the dollar conversion text below or beside the point value.

**Format:**
```
120 pts
$12.00
```

**Where to check and ensure conversion is visible:**

1. **Chore creation** — reward points stepper → must show "$X.XX" below
2. **Chore edit** — reward points stepper → must show "$X.XX" below
3. **Reward creation** — point cost stepper → must show "$X.XX" below
4. **Reward edit** — point cost stepper → must show "$X.XX" below
5. **Manual point adjustment** — adjustment amount → must show "$X.XX" below
6. **Reward card in shop** — point cost display → should show dollar equivalent
7. **Redemption flow** — point cost display → should show dollar equivalent
8. **Point balance display** (header, profile) — show "$X.XX" equivalent

**Conversion formula:** `$${(points / 10).toFixed(2)}`

**Styling:**
- Conversion text: `Colors.textSecondary`, `Typography.bodySmall` (12px)
- Positioned directly below the point value
- On reward cards: can be inline, e.g., "150 pts ($15.00)"

---

### M13: Rewards Search Bar

**Files:** Rewards tab (`app/(app)/rewards/index.tsx`)

**Change:** Add a search input at the top of the reward list so users can quickly find a reward.

**UI:**
- Search bar positioned between the header and the reward list/grid
- Sticky at top (doesn't scroll away), or positioned above the ScrollView/FlatList
- Styling:
  - Background: `Colors.surfaceSecondary` (#F1F5F9)
  - Border radius: `BorderRadius.full` (pill shape, 24px)
  - Height: ~44px (comfortable touch target)
  - Left icon: search/magnifying glass icon in `Colors.textTertiary`
  - Placeholder: "Search rewards..." in `Colors.textTertiary`
  - Clear button (X) appears when text is entered
  - Text input: `Colors.textPrimary`
- No border in default state; subtle `Colors.border` border on focus (optional)

**Search behavior:**
- Filter rewards by name (case-insensitive substring match)
- Debounce not needed for mock data (list is small)
- Filter happens as user types (real-time)
- Empty search → show all rewards
- No results → show empty state: "No rewards found" with the search query

**Example:**
```
🔍 Search rewards...              [X]
┌─────────────────────────────────────┐
│  Movie Night          150 pts       │
│  Extra Screen Time     50 pts       │
│  ...                                │
└─────────────────────────────────────┘
```

**Integration:**
- The search bar filters the existing reward list — no new data or API calls
- Works with whatever layout the reward shop currently uses (cards, list, grid)
- Category filter (if any exists) should work alongside search (both applied)

---

### M5: Allowance Show Next/Last Payment Dates

**Files:** Allowance settings/config screen (`app/(admin)/allowance/index.tsx` or equivalent)

**Change:** Display when the next and last allowance payments are/were.

**UI — add a "Payment Schedule" section:**
- Position: at the top of the allowance settings page, or prominently above the configuration controls
- Card or section with:
  ```
  Payment Schedule

  Last payment:  Tuesday, March 18
  Next payment:  Tuesday, March 25
  ```
- "Last payment" in `Colors.textSecondary`, date in `Colors.textPrimary`
- "Next payment" in `Colors.info` (blue highlight for upcoming date)
- If no payment has been made yet: "Last payment: None yet"
- If allowance is disabled: don't show this section (or show "Allowance is currently disabled")

**Date calculation (mock):**

Since we're on mock data, we need to compute these from the allowance config:

```typescript
function getPaymentDates(config: AllowanceConfig): { lastPayment: Date | null; nextPayment: Date | null } {
  if (config.period === 'disabled') return { lastPayment: null, nextPayment: null };

  const now = new Date();

  // For mock purposes, calculate based on period:
  // Daily: last = yesterday, next = today or tomorrow
  // Weekly: last = most recent [distribution day], next = upcoming [distribution day]
  // Monthly: last = distribution day of last month, next = distribution day of this/next month

  // Simple mock approach:
  // lastPayment = a recent past date
  // nextPayment = an upcoming date based on period
}
```

**Simpler mock approach (recommended):** Store `lastPaymentDate` and compute `nextPaymentDate` from the period config in the allowance store:

```typescript
// In allowanceStore or allowance mock data:
lastPaymentDate: '2026-03-18', // static mock date
// nextPaymentDate computed from lastPaymentDate + period:
// daily → +1 day
// weekly → +7 days
// bi_weekly → +14 days
// monthly → +1 month
```

**Date format:** Full weekday + month + day: "Tuesday, March 25" — use `toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })`

---

## 3. Claude Code Prompt

```
Phase 2, Sprint P3: Points, Rewards, Allowance Polish

Context: HouseHeld family chore app. Phase 1 (M1-M4) + Sprints P1-P2 complete.
ALL MOCK DATA. Use ONLY existing design tokens from src/constants/ — no new
hex values. SafeAreaView from 'react-native-safe-area-context'. StatusBar
barStyle="dark-content" on all light screens.

The app uses a 10:1 point-to-dollar ratio (10 points = $1.00).

Apply these 5 changes:

M1. Point value range expansion — Update ALL point input steppers:
    - Min: 0, Max: 500 (= $50.00)
    - Step increment: 5 (each +/- tap = $0.50)
    - Update validation to clamp 0-500
    - Dollar conversion recalculates for all values
    - Apply to: chore creation/edit (reward points), reward creation/edit
      (point cost), manual point adjustment (amount), and any other
      point stepper in the app.

M2. Tap-to-type on point value displays — On EVERY point stepper, make
    the value display tappable for direct entry:

    Create a reusable PointStepper component if one doesn't exist:
    src/components/ui/PointStepper.tsx
    Props: value, onChange, min (0), max (500), step (5), showConversion (bool)

    Layout: [ - ]  [tappable value]  [ + ]
                   [dollar conversion]

    Tap behavior (inline edit):
    - Tapping the point value OR the dollar conversion text replaces the
      Text with a TextInput
    - keyboardType="number-pad", autoFocus, selectTextOnFocus
    - On blur/submit: validate (0-500, integer), clamp if out of range,
      update value, switch back to Text display
    - Invalid input: revert to previous value

    Tapping the dollar text ("$12.00"):
    - Opens same inline edit but user types dollar amount
    - Convert: points = Math.round(dollars * 10)
    - Clamp to 0-500 range

    Replace all existing inline +/- stepper code with this component
    across: chore create/edit, reward create/edit, manual point adjustment.

M7. Point conversions visible everywhere — Ensure EVERY point display
    in the app shows the dollar equivalent:
    - Point steppers: "$X.XX" below the point value (handled by M2 component)
    - Reward cards in shop: show "150 pts ($15.00)" format
    - Redemption flow: show dollar equivalent alongside point cost
    - Point balance in header: show dollar equivalent
    - Profile stats point display: show dollar equivalent
    - Manual adjustment: show dollar equivalent

    Format: "${(points / 10).toFixed(2)}"
    Style: Colors.textSecondary, Typography.bodySmall (12px)

M13. Rewards search bar — Add a search input at the top of the rewards
     tab (app/(app)/rewards/index.tsx):
     - Position: above the reward list, sticky or before ScrollView
     - Pill shape: Colors.surfaceSecondary background, BorderRadius.full
     - Height 44px, search icon left (Colors.textTertiary)
     - Placeholder: "Search rewards..." (Colors.textTertiary)
     - Clear (X) button when text entered
     - Filters rewards by name, case-insensitive, real-time as user types
     - Empty search = show all rewards
     - No results: "No rewards found" empty state
     - Works alongside any existing category filter

M5. Allowance payment dates — Add a "Payment Schedule" info section to
    the allowance settings/config screen:
    - Show "Last payment: [weekday, month day]" and
      "Next payment: [weekday, month day]"
    - Last payment: Colors.textSecondary label, Colors.textPrimary date
    - Next payment: Colors.info (blue) highlight
    - If no payment yet: "Last payment: None yet"
    - If allowance disabled: hide this section or show "Allowance disabled"

    For mock data: add lastPaymentDate to allowance mock/store.
    Compute nextPaymentDate from lastPaymentDate + period:
    - daily: +1 day
    - weekly: +7 days
    - bi_weekly: +14 days
    - monthly: +1 month

    Date format: toLocaleDateString('en-US', { weekday: 'long',
    month: 'long', day: 'numeric' })

--- VERIFICATION ---

After all changes:
- TypeScript: 0 errors
- No new hardcoded hex colors
- PointStepper component (or equivalent) used consistently across all screens
- Every point input: tap value to type works
- Every point display: dollar conversion visible
- Rewards search filters correctly
- Allowance dates display correctly
- All P1 + P2 changes still work
```

---

## 4. Sprint P3 Completion Checklist

### M1: Point Value Range

**Constraints:**
- [ ] All point steppers: minimum value is 0
- [ ] All point steppers: maximum value is 500
- [ ] All point steppers: each +/- tap increments by 5
- [ ] At max (500): + button disabled or does nothing
- [ ] At min (0): - button disabled or does nothing

**Screens updated:**
- [ ] Chore creation: reward points stepper uses 0-500 range, step 5
- [ ] Chore edit: reward points stepper uses 0-500 range, step 5
- [ ] Reward creation: point cost stepper uses 0-500 range, step 5
- [ ] Reward edit: point cost stepper uses 0-500 range, step 5
- [ ] Manual point adjustment: amount stepper uses 0-500 range, step 5

**Conversion:**
- [ ] Value 0 → displays "$0.00"
- [ ] Value 50 → displays "$5.00"
- [ ] Value 500 → displays "$50.00"
- [ ] Value 5 → displays "$0.50"

### M2: Tap-to-Type

**Reusable component:**
- [ ] PointStepper component exists (or equivalent shared component)
- [ ] Used consistently across all point input screens

**Tap behavior:**
- [ ] Tapping point value switches to TextInput
- [ ] TextInput: keyboardType="number-pad"
- [ ] TextInput: autoFocus on appear
- [ ] TextInput: selectTextOnFocus (highlights current value)
- [ ] Typing valid number (e.g., "150") → updates value on blur/submit
- [ ] Typing value > 500 → clamps to 500
- [ ] Typing value < 0 → clamps to 0
- [ ] Typing non-numeric → reverts to previous value
- [ ] Tapping dollar text ("$12.00") also opens text entry
- [ ] Dollar entry: typing "15.00" → converts to 150 points

**Screens where tap-to-type works:**
- [ ] Chore creation: reward points — tap value → type → works
- [ ] Chore edit: reward points — tap value → type → works
- [ ] Reward creation: point cost — tap value → type → works
- [ ] Reward edit: point cost — tap value → type → works
- [ ] Manual point adjustment: amount — tap value → type → works

### M7: Point Conversions Visible

- [ ] Chore creation: dollar conversion below reward points stepper
- [ ] Chore edit: dollar conversion below reward points stepper
- [ ] Reward creation: dollar conversion below point cost stepper
- [ ] Reward edit: dollar conversion below point cost stepper
- [ ] Manual point adjustment: dollar conversion visible
- [ ] Reward cards in shop: show dollar equivalent (e.g., "150 pts ($15.00)")
- [ ] Redemption flow: dollar equivalent alongside point cost
- [ ] Point balance in header: dollar equivalent visible
- [ ] Profile stats: point balance with dollar equivalent
- [ ] Conversion style: Colors.textSecondary, small text (bodySmall / 12px)

### M13: Rewards Search Bar

**UI:**
- [ ] Search bar visible at top of rewards tab
- [ ] Pill shape with Colors.surfaceSecondary background
- [ ] Search icon on left (Colors.textTertiary)
- [ ] Placeholder text: "Search rewards..." (Colors.textTertiary)
- [ ] Clear (X) button appears when text is entered
- [ ] Height is comfortable touch target (~44px)
- [ ] Search bar doesn't scroll away with content (sticky or above scroll)

**Behavior:**
- [ ] Typing filters rewards by name in real-time
- [ ] Filter is case-insensitive
- [ ] Empty search shows all rewards
- [ ] No matching results: "No rewards found" empty state message
- [ ] Clearing search (X button) shows all rewards again
- [ ] Works alongside category filter (if exists) — both filters applied

### M5: Allowance Payment Dates

**Display:**
- [ ] "Payment Schedule" section visible on allowance config screen
- [ ] "Last payment:" label with date in "Tuesday, March 18" format
- [ ] "Next payment:" label with date in same format
- [ ] Next payment date highlighted in Colors.info (blue)
- [ ] Last payment label in Colors.textSecondary
- [ ] If no payment yet: shows "Last payment: None yet"
- [ ] If allowance disabled: section hidden or shows "Allowance disabled"

**Date calculation:**
- [ ] lastPaymentDate exists in allowance mock data/store
- [ ] nextPaymentDate computed from lastPaymentDate + period:
  - Daily config → next = last + 1 day
  - Weekly config → next = last + 7 days
  - Monthly config → next = last + 1 month
- [ ] Dates format correctly with full weekday name

### Cross-Cutting

- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values — all colors use Colors.xxx
- [ ] SafeAreaView from 'react-native-safe-area-context' on any new/touched screens
- [ ] StatusBar barStyle="dark-content" on any new/touched screens
- [ ] P1 changes still work (spot check: flame streak, approvals badge, switch user)
- [ ] P2 changes still work (spot check: chore states, checklist reorder, custom room/category)
- [ ] M1-M4 core flows still work
- [ ] Works on both iOS and Android simulators
