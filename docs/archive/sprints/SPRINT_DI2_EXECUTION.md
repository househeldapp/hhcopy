# Sprint DI-2: Scheduling + Chart + PIN + Sort + Reward Presets — Execution Document

**Sprint:** DI-2 (Design Iteration Week, Sprint 2 of 2 — FINAL)
**Duration:** ~2-3 days
**Scope:** Custom scheduling option, reward suggestion presets, chore chart improvements, PIN flow tweaks, sort by status
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** All previous sprints complete (P1-P4, CR1-CR5, BF1, DI-1)

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors.

### Relevant Tokens for This Sprint

```
Day-of-month grid active   → Colors.primary (#2563EB) bg + Colors.white text
Day-of-month grid inactive → Colors.surfaceSecondary (#F1F5F9) bg + Colors.textSecondary text
Rule chip/tag              → Colors.primary (#2563EB) outline + Colors.primary text
Rule remove X              → Colors.error (#ef4444)
Chart effort dots          → existing EffortIndicator colors
Chart lookback dates       → Colors.textTertiary (#94A3B8)
Sort chip active           → Colors.primary (#2563EB) bg + Colors.white text
Sort chip inactive         → Colors.surfaceSecondary (#F1F5F9) bg + Colors.textSecondary text
Status sort: incomplete    → top (Colors.error)
Status sort: pending       → middle (Colors.info)
Status sort: complete      → bottom (Colors.success)
Reward preset card         → Colors.surfaceSecondary (#F1F5F9) bg
PIN setup modal            → Colors.surface (#FFFFFF) card
Forgot Master PIN link     → Colors.primary (#2563EB)
```

---

## 2. Item Specifications

### #1: Custom Scheduling Option (LARGE)

**Bryson's ask:**
- Monthly should be simple day-of-month selection ("the 1st", "the 15th")
- "Custom" is a new 4th recurrence type for chaining multiple rule-based word problems (e.g., "1st Monday AND 3rd Friday")
- The current ordinal + day-of-week (from CR3) moves from Monthly to Custom

**Changes to frequency selector:**

```
Recurrence Pattern:
[Daily] [Weekly] [Bi-Weekly] [Monthly] [Custom]
```

#### Monthly (simplified)

**Old:** Ordinal + day-of-week ("2nd Tuesday of every month")
**New:** Simple day-of-month selection ("the 15th of every month")

**UI:**
```
Monthly Schedule:
Which day of the month?

[1] [2] [3] [4] [5] [6] [7]
[8] [9] [10] [11] [12] [13] [14]
[15] [16] [17] [18] [19] [20] [21]
[22] [23] [24] [25] [26] [27] [28]

Preview: "15th of every month"
```

- Grid of 28 day buttons (1-28)
- Single select
- Active: Colors.primary bg + Colors.white text
- Inactive: Colors.surfaceSecondary bg + Colors.textSecondary text
- Default: 1
- Preview text below: "Xth of every month" (with proper ordinal suffix: 1st, 2nd, 3rd, 4th...28th)

**Data model for simplified monthly:**
```typescript
{
  recurrencePattern: 'monthly',
  monthlyDay: number; // 1-28 (simple day of month)
}
```

The old `monthlyRules: [{ ordinal, dayOfWeek }]` moves to Custom.

#### Custom (new — rule chaining)

**Purpose:** Chain multiple rule-based scheduling word problems together.

**UI:**
```
Custom Schedule:
Add rules to build your schedule.

┌──────────────────────────────────────────┐
│  Rule 1: 1st Monday                [✕]  │
│  Rule 2: 3rd Friday               [✕]  │
└──────────────────────────────────────────┘

[+ Add Rule]

┌────────────────────────────────────────┐
│  Week:  [1st] [2nd] [3rd] [4th]       │
│  Day:   [Mon] [Tue] [Wed] [Thu]       │
│          [Fri] [Sat] [Sun]            │
└────────────────────────────────────────┘

Preview: "1st Monday and 3rd Friday of every month"
```

**How it works:**
1. User starts with the ordinal + day-of-week selector (SAME UI as old MonthlyDayPicker from CR3)
2. User picks an ordinal (1st-4th) + day (Mon-Sun) → creates Rule 1
3. Taps "+ Add Rule" → ordinal/day selector resets, user picks another combo → Rule 2
4. Each rule shows as a chip/tag with the rule text + remove (✕) button
5. No duplicate rules allowed
6. Must have at least 1 rule

**Data model for custom:**
```typescript
{
  recurrencePattern: 'custom',
  monthlyRules: MonthlyRule[]; // array of { ordinal, dayOfWeek } — reuse existing type
}
```

This is the SAME `monthlyRules` array from CR3, just moved under the 'custom' pattern instead of 'monthly'.

**Preview text:** Join rules with " and " — "1st Monday and 3rd Friday of every month"

#### Migration

- Move `MonthlyDayPicker` component usage from 'monthly' condition to 'custom' condition
- Create new `MonthlyDayGrid` component (or inline) for the simplified 1-28 grid under 'monthly'
- Update `SchedulePreview` to handle both:
  - monthly → "15th of every month"
  - custom → "1st Monday and 3rd Friday of every month"
- Update mock data: any chore using old monthly ordinal+DOW format → change to 'custom' pattern. Simple monthly chores → use new monthlyDay format.
- Update type: add 'custom' to RecurrencePattern union, add `monthlyDay?: number` to Chore type

---

### #3: Reward Suggestion Presets

**Files:** New `src/constants/rewardTemplates.ts`, reward creation screen

**Create a preset list for rewards, same pattern as chore presets.**

**Reward Templates:**

```typescript
export interface RewardTemplate {
  name: string;
  icon: string;
  category: string;
  suggestedPoints: number; // default price, parent adjusts
}

export const REWARD_TEMPLATES: RewardTemplate[] = [
  // Entertainment
  { name: 'Movie Night', icon: '🎬', category: 'Entertainment', suggestedPoints: 150 },
  { name: 'Extra Screen Time (30 min)', icon: '📱', category: 'Entertainment', suggestedPoints: 50 },
  { name: 'Extra Screen Time (1 hour)', icon: '📱', category: 'Entertainment', suggestedPoints: 100 },
  { name: 'Video Game Time (30 min)', icon: '🎮', category: 'Entertainment', suggestedPoints: 50 },
  { name: 'Video Game Time (1 hour)', icon: '🎮', category: 'Entertainment', suggestedPoints: 100 },
  { name: 'YouTube Time', icon: '📺', category: 'Entertainment', suggestedPoints: 30 },

  // Treats & Food
  { name: 'Ice Cream Trip', icon: '🍦', category: 'Treats & Food', suggestedPoints: 200 },
  { name: 'Pick a Snack', icon: '🍪', category: 'Treats & Food', suggestedPoints: 30 },
  { name: 'Choose Dinner', icon: '🍕', category: 'Treats & Food', suggestedPoints: 100 },
  { name: 'Fast Food Trip', icon: '🍔', category: 'Treats & Food', suggestedPoints: 200 },
  { name: 'Bake Together', icon: '🧁', category: 'Treats & Food', suggestedPoints: 150 },

  // Privileges
  { name: 'Stay Up Late (30 min)', icon: '🌙', category: 'Privileges', suggestedPoints: 75 },
  { name: 'Stay Up Late (1 hour)', icon: '🌙', category: 'Privileges', suggestedPoints: 150 },
  { name: 'Skip a Chore', icon: '⏭️', category: 'Privileges', suggestedPoints: 100 },
  { name: 'Friend Sleepover', icon: '🏠', category: 'Privileges', suggestedPoints: 300 },
  { name: 'No Bedtime Reading', icon: '📖', category: 'Privileges', suggestedPoints: 50 },
  { name: 'Choose the Music', icon: '🎵', category: 'Privileges', suggestedPoints: 25 },

  // Activities
  { name: 'Park Trip', icon: '🏞️', category: 'Activities', suggestedPoints: 150 },
  { name: 'Bike Ride', icon: '🚴', category: 'Activities', suggestedPoints: 100 },
  { name: 'Arts & Crafts Time', icon: '🎨', category: 'Activities', suggestedPoints: 75 },
  { name: 'Board Game Night', icon: '🎲', category: 'Activities', suggestedPoints: 100 },
  { name: 'Swimming', icon: '🏊', category: 'Activities', suggestedPoints: 150 },

  // Shopping
  { name: 'Small Toy (under $10)', icon: '🧸', category: 'Shopping', suggestedPoints: 100 },
  { name: 'New Book', icon: '📖', category: 'Shopping', suggestedPoints: 75 },
  { name: 'Clothing Item', icon: '👕', category: 'Shopping', suggestedPoints: 200 },
  { name: 'Dollar Store Trip', icon: '🛍️', category: 'Shopping', suggestedPoints: 50 },

  // Money
  { name: '$1 Cash', icon: '💵', category: 'Money', suggestedPoints: 10 },
  { name: '$5 Cash', icon: '💰', category: 'Money', suggestedPoints: 50 },
  { name: '$10 Cash', icon: '💰', category: 'Money', suggestedPoints: 100 },
  { name: '$20 Cash', icon: '💸', category: 'Money', suggestedPoints: 200 },
];
```

**On reward creation screen:**
- Add a "Suggested Rewards" button/section at the top (same pattern as chore presets)
- Tapping opens a modal or inline list of preset rewards grouped by category
- Selecting a preset auto-fills: name, icon, category, and default point price
- Parent can then adjust any values before saving
- "All Users" toggle stays at default (ON)

---

### #4: Chart Name Full Width + Effort on Left

**File:** `ChoreChart.tsx`

**Current:** Chore names constrained to 120px (`LEFT_COL_WIDTH = 120`). Effort indicator removed in CR3.

**Changes:**

1. **Chore name spans full width of the gray bar:**
   - Instead of a fixed 120px left column, let the chore name text span the full width of the row
   - The name appears across the gray header bar for each chore section
   - Remove the fixed LEFT_COL_WIDTH constraint for the name
   - Name text: `numberOfLines={1}`, `ellipsizeMode="tail"` (keep from CR3)

2. **Effort level on the left side:**
   - Add effort dots (●●○ or similar) to the LEFT of the chore name in the header bar
   - Small size, inline with the name
   - Layout: `[effort dots] [chore name text..............]`
   - Use existing EffortIndicator component or inline effort dots

Bryson said: "Try placing chore name across the full width of the gray bar. Add effort level info on the left side so it's not empty." This is experimental — he wants to see how it looks.

---

### #5: Chore Chart Lookback

**File:** `ChoreChart.tsx`, `calendarStore.ts`

**Current:** Chart starts from today and shows 7-30 days forward. Has zoom in/out buttons.

**Changes:**

1. **30 days back + 30 days forward:**
   - Chart date range: 30 days before today through 30 days after today
   - Total scrollable window: ~60 days
   - Default scroll position: today should be visible (centered or near center)

2. **Remove +/- zoom buttons:**
   - Remove the zoom in/out controls (chart.tsx ~lines 88-116)
   - Users scroll horizontally instead
   - The chart is always 60 days wide

3. **Past dates styling:**
   - Past dates can have a slightly different background (Colors.surfaceSecondary or subtle opacity) to distinguish from future
   - Or keep same styling — Bryson can iterate

**Implementation:**
```typescript
// Date range generation:
const today = new Date();
const startDate = subDays(today, 30);
const endDate = addDays(today, 30);
const dates = eachDayOfInterval({ start: startDate, end: endDate }); // ~61 days
```

---

### #6: Forgot PIN → Set New PIN Before Login

**File:** `app/profile-select.tsx`

**Current flow:** Forgot PIN → enter master PIN → choose "Set new PIN?" (Yes → enters app, No → removes PIN and enters app). Neither option sets a new PIN before login.

**New flow:** Forgot PIN → enter master PIN → MUST set new PIN → THEN enters app.

```
Forgot PIN?
  → Enter master PIN
  → Master PIN correct
  → "Set Your New PIN" screen/modal
    → Enter new 4-digit PIN
    → Confirm new PIN
    → PINs match → save new PIN → enter app
    → Cancel → go back to profile selection (don't log in)
```

**Changes:**
1. After successful master PIN entry in the forgot flow:
   - Don't enter the app yet
   - Show a PIN creation screen/modal: "Set Your New PIN"
   - 4-digit input + confirm input (reuse existing PinInput)
   - "Save" button → validates match → saves via `setProfilePin()` → enters app
   - "Cancel" → returns to profile selection without logging in
2. Remove the old "Would you like to set a new PIN? Yes/No" Alert
3. The new PIN replaces the old one

---

### #7: Change PIN on User's Own Profile

**File:** `app/(app)/profile/index.tsx` (or user profile screen)

**Current:** PIN management only accessible through admin Settings → Manage Profiles → Edit. Users can't change their own PIN from their own profile view.

**Change:** Add a "Change PIN" button to the user's own profile page.

**UI:**
- In the profile page (where badge collection, streak tracking, leaderboards, etc. are listed)
- Add a "Change PIN" row/button in the settings area
- Tapping opens a PIN change flow:
  1. Enter current PIN (4 digits) → validate
  2. Enter new PIN (4 digits)
  3. Confirm new PIN
  4. Save → toast "PIN updated"
- Master PIN also works in step 1 (override)

**For profiles without PIN:**
- Show "Set a PIN" instead of "Change PIN"
- Flow: new PIN → confirm → save

**This should be accessible to ALL profiles** (parents and children) — everyone can manage their own PIN from their own profile.

---

### #8: Forgot Master PIN Button (UI Placeholder)

**Files:** All screens that show a master PIN entry: `app/(admin)/_layout.tsx`, `app/profile-select.tsx` (forgot PIN recovery)

**Change:** Add a "Forgot Master PIN?" text link on master PIN entry modals.

**UI:**
- Below the numeric keypad on master PIN entry screens
- Text: "Forgot Master PIN?" in Colors.primary
- Tapping shows an Alert or modal:
  ```
  "Master PIN Recovery"

  "An email with your master PIN will be sent to the account email
  address. This feature will be available once the app is connected
  to the server."

  [OK]
  ```
- This is a **UI placeholder only** — no actual email sending until backend integration with Resend
- The button and message should exist so Bryson can see the flow

---

### #10: Sort by Status (Default)

**File:** `app/(app)/chores/index.tsx`, `choreStore.ts`

**Current sort options:** All, By Room, By Category

**Change:** Add "By Status" and make it the DEFAULT sort.

**Sort options (new):**
```
[By Status] [By Room] [By Category] [All]
```

**Status sort order:**
1. **Incomplete** (top) — chores that need to be done
2. **Overdue** — past due, still incomplete (sub-sort within incomplete by overdue first)
3. **Pending** (middle) — awaiting approval
4. **Complete** (bottom) — done/approved

**Implementation:**

Add `'status'` to the SortMode type:
```typescript
type SortMode = 'status' | 'room' | 'category' | 'all';
```

Default: `'status'`

**Grouping by status:**
```typescript
const STATUS_ORDER = {
  'overdue': 0,
  'incomplete': 1,
  'upcoming': 2,
  'awaiting_approval': 3,
  'rejected': 4,
  'approved': 5,
};
```

**Within each status group:** sort by due date (earliest first).

**Display:** Group headers like "Incomplete (3)", "Pending (2)", "Complete (5)" with the count.

**"All" sort** (flat list) can remain as a sort option but is no longer the default.

---

## 3. Claude Code Prompt

```
Sprint DI-2: Scheduling + Chart + PIN + Sort + Reward Presets (FINAL)

Context: HouseHeld family chore app. All previous sprints complete.
ALL MOCK DATA. Use ONLY existing design tokens from src/constants/ —
no new hex values. SafeAreaView from 'react-native-safe-area-context'.
StatusBar barStyle="dark-content".

Apply these 8 changes:

--- LARGE ---

#1. Custom Scheduling Option — Rework monthly + add Custom:

MONTHLY (simplified):
- Replace ordinal+day-of-week with simple day-of-month grid (1-28)
- Grid: 4 rows x 7 columns, single select
- Active: Colors.primary bg + Colors.white text
- Inactive: Colors.surfaceSecondary bg + Colors.textSecondary text
- Default: 1
- Preview: "15th of every month" (with ordinal suffix)
- Data: monthlyDay: number (1-28) on the Chore type

CUSTOM (new recurrence pattern):
- Add 'custom' to RecurrencePattern type union
- Uses the OLD MonthlyDayPicker (ordinal + day-of-week)
- But allows MULTIPLE rules chained together
- UI: list of rule chips (e.g., "1st Monday [✕]", "3rd Friday [✕]")
  + [Add Rule] button below
  + ordinal+day selector to create each rule
- Data: monthlyRules: MonthlyRule[] (reuse existing type)
- Preview: "1st Monday and 3rd Friday of every month"
- No duplicate rules, min 1 rule
- Remove ✕ on rule chips to delete individual rules

Frequency options: [Daily] [Weekly] [Bi-Weekly] [Monthly] [Custom]

Update BOTH create and edit screens.
Update SchedulePreview for monthly (day number) and custom (rule list).
Update mock data: move ordinal+DOW chores to 'custom', create simple
monthly chores with monthlyDay.

--- MEDIUM ---

#3. Reward suggestion presets:
Create src/constants/rewardTemplates.ts with ~25-30 preset rewards
organized by category (Entertainment, Treats & Food, Privileges,
Activities, Shopping, Money). Each: name, icon, category, suggestedPoints.

On reward creation screen: add "Suggested Rewards" button/section at top.
Tap → modal or inline list grouped by category.
Select preset → auto-fills name, icon, category, default price.
Parent adjusts values before saving. Same pattern as chore presets.

#4. Chart name full width + effort on left:
In ChoreChart.tsx:
- Remove fixed LEFT_COL_WIDTH = 120 constraint for chore names
- Let chore name span full width of the gray header bar
- Add effort dots (EffortIndicator or inline ●●○) to LEFT of name
- Layout: [effort dots] [chore name text...............]
- Keep sticky behavior, ellipsis on long names

#5. Chart lookback 30 days:
In ChoreChart.tsx + calendarStore.ts:
- Date range: 30 days before today + 30 days after today (~60 days)
- Remove zoom in/out buttons (chart.tsx ~88-116)
- Users scroll horizontally through the full range
- Default scroll position: today visible (centered or near start)
- Past dates: optional subtle styling difference

#6. Forgot PIN → set new PIN before login:
In profile-select.tsx forgot PIN flow:
- After correct master PIN: DON'T enter app
- Show "Set Your New PIN" modal with 4-digit input + confirm
- PINs match → save via setProfilePin → THEN enter app
- Cancel → back to profile selection (no login)
- Remove old "Would you like to set a new PIN? Yes/No" Alert

#7. Change PIN on user's own profile:
In app/(app)/profile/index.tsx:
- Add "Change PIN" row in the profile settings area
  (alongside badge collection, streaks, leaderboard links)
- If has PIN: "Change PIN" → enter current PIN → new PIN → confirm → save
- If no PIN: "Set a PIN" → new PIN → confirm → save
- Master PIN works as override in current PIN step
- Accessible to ALL profiles (parents and children)

#8. Forgot Master PIN button (placeholder):
On ALL master PIN entry modals (admin gate, profile select recovery):
- Add "Forgot Master PIN?" text link below keypad (Colors.primary)
- Tap → Alert: "Master PIN Recovery — An email with your master PIN
  will be sent to the account email. This feature will be available
  once connected to the server." [OK]
- UI placeholder only, no actual email sending

#10. Sort by Status (default):
In chores/index.tsx + choreStore.ts:
- Add 'status' to SortMode type
- Sort options: [By Status] [By Room] [By Category] [All]
- Default: 'status' (not 'all')
- Status sort order: Overdue → Incomplete → Upcoming → Pending →
  Rejected → Complete
- Within each group: sort by due date (earliest first)
- Group headers: "Incomplete (3)", "Pending (2)", "Complete (5)"

--- VERIFICATION ---

After all changes:
- TypeScript: 0 errors
- No new hardcoded hex colors
- Monthly: day-of-month grid (1-28), preview "15th of every month"
- Custom: multiple rules, ordinal+day selector, rule chips with ✕
- Reward presets: modal with ~25-30 suggestions, auto-fills on select
- Chart: names full width, effort on left, 30-day lookback, no zoom buttons
- Forgot PIN: forces new PIN before login (no skip)
- Change PIN on user profile page
- Forgot Master PIN placeholder on all master PIN modals
- Sort by Status is default, correct order
- All DI-1 + BF1 + CR1-CR5 + P1-P4 changes still work
```

---

## 4. Sprint DI-2 Completion Checklist

### #1: Custom Scheduling

**Monthly (simplified):**
- [ ] Monthly recurrence shows day-of-month grid (1-28)
- [ ] Grid is single-select
- [ ] Active: Colors.primary + white text. Inactive: surfaceSecondary + textSecondary
- [ ] Default: 1
- [ ] Preview: "Xth of every month" with proper ordinal suffix
- [ ] No ordinal+day-of-week selector on Monthly (moved to Custom)
- [ ] monthlyDay field exists on Chore type
- [ ] Same UI on edit screen, pre-populates

**Custom (new):**
- [ ] "Custom" option in recurrence pattern selector
- [ ] 'custom' in RecurrencePattern type union
- [ ] Ordinal (1st-4th) + day-of-week selector present
- [ ] Selecting ordinal+day creates a rule chip
- [ ] Rule chips display: "1st Monday [✕]", "3rd Friday [✕]"
- [ ] "Add Rule" button adds another rule
- [ ] Remove (✕) deletes a rule
- [ ] No duplicate rules
- [ ] Min 1 rule (can't save with 0)
- [ ] monthlyRules: MonthlyRule[] used for custom
- [ ] Preview: "1st Monday and 3rd Friday of every month"
- [ ] Same UI on edit screen, pre-populates rules

**Mock Data:**
- [ ] Former ordinal+DOW monthly chores → now 'custom'
- [ ] At least 1 mock chore with simple monthly (monthlyDay)
- [ ] At least 1 mock chore with custom (multiple rules)

### #3: Reward Presets
- [ ] rewardTemplates.ts exists with ~25-30 presets
- [ ] Organized by category (Entertainment, Treats, Privileges, Activities, Shopping, Money)
- [ ] Each has: name, icon, category, suggestedPoints
- [ ] Reward creation: "Suggested Rewards" button/section visible
- [ ] Tap → shows presets grouped by category
- [ ] Select preset → name, icon, category, price auto-fill
- [ ] Parent can adjust values after selection
- [ ] "All Users" toggle still works after preset selection

### #4: Chart Name Width + Effort
- [ ] Chore names NOT constrained to 120px (or increased significantly)
- [ ] Names span wider in the gray header bar
- [ ] Effort dots visible on the LEFT of the chore name
- [ ] Names still sticky on horizontal scroll
- [ ] ellipsizeMode="tail" still present

### #5: Chart Lookback
- [ ] Chart shows dates BEFORE today (30 days back)
- [ ] Chart shows dates AFTER today (30 days forward)
- [ ] Total range ~60 days
- [ ] No zoom in/out buttons (removed)
- [ ] Chart is scrollable horizontally through full range
- [ ] Today is visible on initial render (not scrolled off screen)

### #6: Forgot PIN → New PIN
- [ ] Forgot PIN → enter master PIN → "Set Your New PIN" screen appears
- [ ] 4-digit PIN input + confirm input shown
- [ ] PINs match → saves new PIN → enters app
- [ ] PINs don't match → error, try again
- [ ] Cancel → returns to profile selection (no login)
- [ ] Old "Set new PIN? Yes/No" Alert GONE

### #7: Change PIN on Profile
- [ ] User profile page has "Change PIN" (or "Set a PIN") row
- [ ] Has PIN: Change flow → enter current (or master) → new → confirm → save
- [ ] No PIN: Set flow → new → confirm → save
- [ ] Toast on success: "PIN updated"
- [ ] Accessible to both parent and child profiles

### #8: Forgot Master PIN Placeholder
- [ ] "Forgot Master PIN?" link visible on admin PIN gate
- [ ] "Forgot Master PIN?" link visible on profile select master PIN entry
- [ ] Tap → Alert with placeholder message about email recovery
- [ ] Alert mentions "available once connected to the server"
- [ ] No actual email sending (placeholder only)

### #10: Sort by Status
- [ ] Sort options: By Status, By Room, By Category, All
- [ ] Default sort: "By Status" (not "All")
- [ ] Status order: Overdue → Incomplete → Upcoming → Pending → Rejected → Complete
- [ ] Group headers with counts: "Incomplete (3)"
- [ ] Within groups: sorted by due date
- [ ] By Room / By Category / All still work (unchanged)

### Cross-Cutting
- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values
- [ ] SafeAreaView + StatusBar on new/touched screens
- [ ] DI-1 changes intact (one-time, wheel pickers, parent my chores, presets 0 pts, etc.)
- [ ] BF1 + CR1-CR5 + P1-P4 changes intact
- [ ] Core flow: register → profile select → home → create chore (all schedule types) → complete → approve
