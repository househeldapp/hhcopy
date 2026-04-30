# Sprint CR5: Approval UIs + Gamification Polish — Execution Document

**Sprint:** CR5 (Change Requests, Sprint 5 of 5 — FINAL)
**Duration:** ~2-3 days
**Scope:** Chore approval UI rework (list → detail popup), reward approval UI rework (detailed popup), leaderboard period filtering, family streak on home page
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** Phase 1 (M1–M4) + Phase 2 (P1–P4) + Sprints CR1–CR4 complete

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors.

### Relevant Tokens for This Sprint

```
Popup overlay              → rgba(0,0,0,0.5)
Popup card background      → Colors.surface (#FFFFFF)
Approve button             → Colors.success (#22c55e)
Reject/Deny button         → Colors.error (#ef4444)
Detail label text          → Colors.textSecondary (#64748B)
Detail value text          → Colors.textPrimary (#0F172A)
Chevron on list items      → Colors.textTertiary (#94A3B8)
Filter chip active         → Colors.primary (#2563EB) bg + Colors.white text
Filter chip inactive       → Colors.surfaceSecondary (#F1F5F9) bg + Colors.textSecondary text
Family streak flame        → Colors.secondary (#ebad25)
Streak broken text         → Colors.error (#ef4444)
Period selector active     → Colors.primary (#2563EB)
```

---

## 2. Item Specifications

### M8: Chore Approval UI Rework

**Bryson's feedback:** "Just like how users are shown a popup before submitting a chore, parents should also see a popup before approving or rejecting a chore. The approvals should simply be a list of pending items with a carrot icon and basic details (>) that you click to see a more detailed popup with the reject/approve buttons at the bottom."

**Current state:** Approvals queue has inline approve/reject buttons directly on each card with expandable feedback input.

**New state:** Two-step pattern — list view → detail popup.

#### List View (replaces current cards)

Each pending chore in the list becomes a **simplified row:**

```
┌──────────────────────────────────────────────────┐
│ 🍽️ Clean Kitchen                                │
│ Emma · 2 hours ago                          ›    │
└──────────────────────────────────────────────────┘
│ 🛏️ Make Bed                                     │
│ Jack · 30 min ago                           ›    │
└──────────────────────────────────────────────────┘
```

**Row contents:**
- Left: emoji icon (from chore.icon) or default icon
- Center top: chore name (bold, `Typography.bodyLarge`)
- Center bottom: completer name + "·" + relative timestamp (`Colors.textSecondary`)
- Right: chevron icon (›) in `Colors.textTertiary`
- Tappable: entire row is a `Pressable`

**No approve/reject buttons on the list.** Just tap to open the detail popup.

#### Detail Popup (modal)

Tapping a list row opens a **bottom sheet or centered modal** with full details:

```
┌──────────────────────────────────────────────┐
│                Clean Kitchen            [X]  │
│──────────────────────────────────────────────│
│                                              │
│  🍽️  (large emoji, 48px)                    │
│                                              │
│  Completed by:    Emma                       │
│  Submitted:       2 hours ago                │
│  Due:             Today, 6:00 PM             │
│  Effort:          ●●○ Medium                 │
│  Reward Points:   30 pts ($3.00)             │
│                                              │
│  Checklist:       3/3 items completed ✓      │
│                                              │
│  📸 Photo Proof                              │
│  [photo thumbnail]  (tap to view full)       │
│                                              │
│  XP Award:        +30 XP on approval         │
│                                              │
│──────────────────────────────────────────────│
│                                              │
│  [    Reject    ]    [    Approve    ]        │
│   (Colors.error)      (Colors.success)       │
│                                              │
└──────────────────────────────────────────────┘
```

**Popup contents:**
- **Header:** chore name (h3) + close X button
- **Emoji icon:** large (48px) centered or next to name
- **Detail rows** (label: value format):
  - Completed by: [avatar + name]
  - Submitted: relative time ("2 hours ago")
  - Due: formatted date + time
  - Effort: effort dots + level text
  - Reward Points: points + dollar conversion
- **Checklist status:** "X/Y items completed" with green check if all done, warning if incomplete
- **Photo proof:** thumbnail(s) if submitted, tappable → full-screen preview (reuse existing PhotoPreviewModal from M4)
- **XP Award:** "+X XP on approval" info text
- **Action buttons at bottom:**
  - **"Reject"** (left, Colors.error bg, white text, rounded)
  - **"Approve"** (right, Colors.success bg, white text, rounded)

**Reject flow:**
- Tapping "Reject" → expand/show feedback text input within the popup
  - Placeholder: "Reason for rejection (optional)..."
  - "Submit Rejection" button replaces the Reject/Approve pair
  - "Cancel" text link to go back to the two buttons
- On submit: close popup, remove from list, toast "Chore rejected"

**Approve flow:**
- Tapping "Approve" → floating "+XX XP" animation (keep existing from M4)
- Close popup, remove from list, toast "Chore approved! +X XP awarded"

---

### M9: Reward Approval UI Rework

**Bryson's feedback:** "Just like the chore approvals, this needs a more detailed popup as well; especially since some rewards require scheduling. The popup should include purchase date and time, cost, and scheduled date and time (purchase date and time for rewards that don't require scheduling) and any other important or aesthetic details."

**Same two-step pattern as chore approvals:** list → detail popup.

#### List View

```
┌──────────────────────────────────────────────────┐
│ 🎬 Movie Night                                  │
│ Jack · 150 pts · 1 hour ago                 ›    │
└──────────────────────────────────────────────────┘
│ 📱 Extra Screen Time                            │
│ Emma · 50 pts · 3 hours ago                 ›    │
└──────────────────────────────────────────────────┘
```

**Row contents:**
- Left: emoji icon (from reward.icon) or default gift icon
- Center top: reward name (bold)
- Center bottom: redeemer name + "·" + points spent + "·" + relative time
- Right: chevron (›)

#### Detail Popup

```
┌──────────────────────────────────────────────┐
│                Movie Night              [X]  │
│──────────────────────────────────────────────│
│                                              │
│  🎬  (large emoji, 48px)                    │
│                                              │
│  Redeemed by:     Jack                       │
│  Cost:            150 pts ($15.00)           │
│  Purchase Date:   Mar 24, 2026 at 12:00 PM  │
│  Scheduled For:   Mar 28, 2026 at 7:00 PM   │
│                                              │
│  Category:        Entertainment              │
│  Limit:           2/month (1 remaining)      │
│                                              │
│──────────────────────────────────────────────│
│                                              │
│  [     Deny     ]    [    Approve    ]       │
│   (Colors.error)      (Colors.success)       │
│                                              │
└──────────────────────────────────────────────┘
```

**Popup contents:**
- **Header:** reward name + close X
- **Emoji icon:** large (48px)
- **Detail rows:**
  - Redeemed by: [avatar + name]
  - Cost: points + dollar conversion (user-specific price from CR4)
  - Purchase Date: when the redemption was requested (formatted date + time)
  - Scheduled For: if the reward has a scheduled date/time, show it. If not scheduled, show "Immediate" or omit this row.
  - Category: reward category (Privilege/Money/Experience/Item)
  - Limit: current usage vs limit (e.g., "2/month (1 remaining)"), or "Unlimited" if no limit

**Deny flow:**
- Tap "Deny" → show reason input in popup
  - Placeholder: "Reason for denial (optional)..."
  - "Submit Denial" button
  - "Cancel" text link
- On submit: close popup, remove from list, toast "Reward denied. Points refunded."

**Approve flow:**
- Tap "Approve" → close popup, remove from list, toast "Reward approved!"

---

### M5: Leaderboard Period Filtering

**Bryson's feedback:** "If we are going to do a leaderboard, we might as well do it correctly. There needs to be filtering by daily, weekly, monthly, yearly (if reasonable), and all time."

**Current state:** Leaderboard shows all-time rankings, sortable by XP/level/completions.

**Change:** Add a period filter that scopes the leaderboard data to a time window.

**UI:**

Add a **period filter row** above or below the existing sort controls:

```
Sort by: [XP] [Level] [Completions]

Period: [Daily] [Weekly] [Monthly] [Yearly] [All Time]
```

**Period chips:**
- Horizontal row of selectable chips
- Active: `Colors.primary` bg + `Colors.white` text
- Inactive: `Colors.surfaceSecondary` bg + `Colors.textSecondary` text
- Default: "All Time" selected

**Period definitions:**
| Period | Time Window |
|---|---|
| Daily | Today only (midnight to now) |
| Weekly | Current week (Monday to now, or Sunday to now depending on locale) |
| Monthly | Current calendar month |
| Yearly | Current calendar year |
| All Time | No time filter (existing behavior) |

**Data filtering:**

For mock data, this is tricky since we don't have timestamped XP transactions per profile. Two approaches:

**Option A (recommended for mock):** Use the existing `totalXp`, `currentLevel`, and mock completion counts, but adjust displayed values based on period:
- **All Time:** show actual values (existing)
- **Monthly/Weekly/Daily:** show a fraction or subset. For mock purposes, you can compute mock period values:
  ```typescript
  // Mock approach: generate plausible period values from totals
  const periodMultiplier = {
    daily: 0.05,    // ~5% of all-time
    weekly: 0.15,   // ~15%
    monthly: 0.35,  // ~35%
    yearly: 0.80,   // ~80%
    allTime: 1.0,   // 100%
  };
  const periodXp = Math.round(profile.totalXp * periodMultiplier[period]);
  ```
- This isn't accurate but gives a visual sense of filtering. Real filtering happens with backend data.

**Option B (more realistic):** Add mock `xpHistory` with timestamps to each profile and filter by date range. More work but more realistic.

**Go with Option A for mock phase.** Simpler, achieves the visual goal, real data comes from backend.

**Rankings update when period changes:**
- Rankings should re-sort based on the period-specific values
- Podium display updates
- A profile with low all-time XP could rank higher in "Daily" if they've been active today

**Sort + period work together:** Sort by (XP/Level/Completions) determines WHAT to rank by. Period determines the TIME WINDOW. Both apply simultaneously.

---

### M6: Family Streak on Home Page

**Bryson's feedback:** "The 'Today's Tasks' card on the home page should display a streak counter in the top right corner with the number of days the whole family has completed all of their chores. If somebody breaks the streak by not completing a chore, yesterday's recap should say '{names} broke the family streak'."

#### Family Streak Counter

**Location:** Today's Tasks overview card on Home Dashboard, top-right corner.

**UI:**
```
┌──────────────────────────────────────────┐
│ Today's Tasks                    🔥 12   │
│ ████████░░ 3 of 5 complete              │
│ "3 chores to do today"                   │
└──────────────────────────────────────────┘
```

- **Position:** top-right of the Today's Tasks card
- **Format:** 🔥 + number (same flame + number format from P1's S7)
- **Color:** `Colors.secondary` (gold) for the flame and number
- **Font:** `Typography.h4` or `bodyLarge` bold for the number

**What it tracks:** Consecutive days where ALL chores across ALL family members were completed (approved). If any chore was missed (remained incomplete/overdue at end of day), the streak resets to 0.

#### Family Streak Data

**Add to mock data / store:**

```typescript
// In a store (profileStore, choreStore, or new familyStore)
interface FamilyStreak {
  currentStreak: number;   // consecutive days all chores completed
  longestStreak: number;   // historical best
  lastCompleteDate: string | null; // last date all chores were done
  streakBrokenBy: string[] | null; // profile names who broke the streak yesterday
}

// Mock values:
const mockFamilyStreak: FamilyStreak = {
  currentStreak: 12,
  longestStreak: 18,
  lastCompleteDate: '2026-03-31',
  streakBrokenBy: null, // null = no one broke it yesterday. ['Emma'] = Emma broke it
};
```

#### Yesterday's Recap Integration

**Location:** Yesterday's Recap collapsible section on Home Dashboard.

**When someone broke the streak:**
- Add a streak-broken message at the top of Yesterday's Recap:
  - "🔥❌ Emma broke the family streak" (single person)
  - "🔥❌ Emma and Jack broke the family streak" (multiple people)
- **Color:** `Colors.error` for the broken streak text
- **When:** `streakBrokenBy` is not null and has names

**When no one broke it:**
- No streak message in recap (or optional: "🔥 Family streak continues! Day 12")
- This is just a nice-to-have positive reinforcement

#### Edge Cases
- **Streak = 0:** Don't show the flame on Today's Tasks card (hide it, consistent with how individual streaks work when 0)
- **First day of using the app:** streak = 0, hidden
- **All chores done yesterday:** streak increments
- **Mock data:** set `currentStreak: 12` for a good visual demo

---

## 3. Claude Code Prompt

```
Change Requests, Sprint CR5: Approval UIs + Gamification Polish (FINAL)

Context: HouseHeld family chore app. Phase 1 + Phase 2 + CR1-CR4 complete.
ALL MOCK DATA. Use ONLY existing design tokens from src/constants/ — no new
hex values. SafeAreaView from 'react-native-safe-area-context'. StatusBar
barStyle="dark-content" on all light screens.

Apply these 4 changes:

--- MEDIUM ITEMS ---

M8. Chore approval UI rework — Replace inline approve/reject cards with
    a two-step list → detail popup pattern.

    LIST VIEW (Pending Chores tab):
    - Each pending chore is a simplified tappable row:
      Left: emoji icon (chore.icon or default)
      Center: chore name (bold) + completer name · relative timestamp
      Right: chevron (›) in Colors.textTertiary
    - No approve/reject buttons on the list
    - Tap row → open detail popup

    DETAIL POPUP (Modal or bottom sheet):
    - Header: chore name (h3) + close X button
    - Large emoji icon (48px)
    - Detail rows (label: value):
      - Completed by: avatar + name
      - Submitted: relative time
      - Due: formatted date + time
      - Effort: effort dots + level text
      - Reward Points: points + dollar conversion
    - Checklist: "X/Y items completed" (green check if all, warning if not)
    - Photo proof: thumbnail if exists (tap → full-screen modal, reuse
      existing PhotoPreviewModal)
    - XP Award: "+X XP on approval" info text

    Bottom action buttons:
    - "Reject" (Colors.error bg, white text, left)
    - "Approve" (Colors.success bg, white text, right)

    Reject → expand feedback input in popup:
      Placeholder "Reason for rejection (optional)..."
      "Submit Rejection" button + "Cancel" link
      On submit: close popup, remove from list, toast "Chore rejected"

    Approve → floating "+XX XP" animation (keep existing), close popup,
    remove from list, toast "Chore approved! +X XP awarded"

M9. Reward approval UI rework — Same two-step pattern for rewards.

    LIST VIEW (Pending Rewards tab):
    - Row: emoji icon, reward name (bold), redeemer · points · timestamp,
      chevron (›)
    - Tap → detail popup

    DETAIL POPUP:
    - Header: reward name + close X
    - Large emoji (48px)
    - Detail rows:
      - Redeemed by: avatar + name
      - Cost: points + dollar conversion (user-specific from CR4)
      - Purchase Date: formatted date + time of redemption request
      - Scheduled For: scheduled date+time, or "Immediate" if not scheduled
      - Category: reward category
      - Limit: "X/period (Y remaining)" or "Unlimited"

    Bottom buttons:
    - "Deny" (Colors.error) + "Approve" (Colors.success)

    Deny → reason input + "Submit Denial" + "Cancel"
    On deny: close, remove, toast "Reward denied. Points refunded."
    Approve → close, remove, toast "Reward approved!"

M5. Leaderboard period filtering — Add time period filter to leaderboard.

    Period chips: [Daily] [Weekly] [Monthly] [Yearly] [All Time]
    Position: below existing sort controls (XP/Level/Completions)
    Active: Colors.primary bg + Colors.white text
    Inactive: Colors.surfaceSecondary bg + Colors.textSecondary text
    Default: "All Time" selected

    For MOCK DATA, use multiplier approach to compute period values:
    - daily: totalXp * 0.05
    - weekly: totalXp * 0.15
    - monthly: totalXp * 0.35
    - yearly: totalXp * 0.80
    - allTime: totalXp * 1.0

    Apply same multiplier to completions count.
    Level stays the same regardless of period (levels don't reset).
    Rankings re-sort when period changes.
    Sort + period work together (sort determines what, period determines when).

M6. Family streak on home page.

    a) Today's Tasks card — add streak counter top-right:
       Format: 🔥 + number (same as individual streak format)
       Color: Colors.secondary (gold)
       Font: bold
       Hidden when streak = 0

    b) Family streak data — add to store or mock:
       FamilyStreak: { currentStreak: number, longestStreak: number,
       lastCompleteDate: string | null, streakBrokenBy: string[] | null }
       Mock: currentStreak=12, longestStreak=18, lastCompleteDate='2026-03-31',
       streakBrokenBy=null

    c) Yesterday's Recap — when streakBrokenBy is not null:
       Add message at top: "🔥❌ [Names] broke the family streak"
       Multiple names: "Emma and Jack broke the family streak"
       Color: Colors.error
       When streakBrokenBy is null: no streak message (or optional positive
       "🔥 Family streak continues! Day 12" in Colors.success)

    d) Edge cases:
       - Streak = 0: hide flame on Today's Tasks card
       - Set mock to currentStreak=12 for demo

--- VERIFICATION ---

After all changes:
- TypeScript: 0 errors
- No new hardcoded hex colors
- Chore approvals: list with chevrons, tap → popup with details + approve/reject
- Reward approvals: same pattern, popup includes purchase date, scheduled date, cost
- Reject/Deny: feedback input in popup, not inline on list
- Leaderboard: period filter chips work, rankings update per period
- Family streak: 🔥 12 on Today's Tasks card, streak broken message in recap
- All CR1-CR4 + P1-P4 changes still work
```

---

## 4. Sprint CR5 Completion Checklist

### M8: Chore Approval UI

**List View:**
- [ ] Pending Chores tab shows simplified rows (not full cards with inline buttons)
- [ ] Each row: emoji icon + chore name (bold) + completer name + timestamp
- [ ] Each row: chevron (›) on the right
- [ ] NO approve/reject buttons visible on the list
- [ ] Tapping row opens the detail popup

**Detail Popup:**
- [ ] Modal/bottom sheet appears on row tap
- [ ] Header: chore name + close X button
- [ ] Large emoji icon (48px)
- [ ] "Completed by:" with avatar + name
- [ ] "Submitted:" with relative timestamp
- [ ] "Due:" with formatted date + time
- [ ] "Effort:" with effort dots/indicator
- [ ] "Reward Points:" with points + dollar conversion
- [ ] Checklist status: "X/Y items completed" (if checklist exists)
- [ ] Photo proof thumbnail (if photo submitted), tappable → full-screen
- [ ] XP award info: "+X XP on approval"
- [ ] "Reject" button (Colors.error bg, white text)
- [ ] "Approve" button (Colors.success bg, white text)

**Approve Flow:**
- [ ] Tap Approve → "+XX XP" floating animation
- [ ] Popup closes
- [ ] Item removed from pending list
- [ ] Success toast: "Chore approved! +X XP awarded"

**Reject Flow:**
- [ ] Tap Reject → feedback input expands within popup
- [ ] Placeholder text for reason
- [ ] "Submit Rejection" button appears
- [ ] "Cancel" link to go back to two buttons
- [ ] On submit: popup closes, item removed, toast "Chore rejected"

### M9: Reward Approval UI

**List View:**
- [ ] Pending Rewards tab shows simplified rows
- [ ] Each row: emoji icon + reward name + redeemer + points + timestamp + chevron
- [ ] NO approve/deny buttons visible on list
- [ ] Tapping row opens detail popup

**Detail Popup:**
- [ ] Header: reward name + close X
- [ ] Large emoji icon (48px)
- [ ] "Redeemed by:" avatar + name
- [ ] "Cost:" points + dollar conversion (user-specific price)
- [ ] "Purchase Date:" formatted date + time
- [ ] "Scheduled For:" date + time (or "Immediate" if not scheduled)
- [ ] "Category:" reward category
- [ ] "Limit:" usage vs limit info (or "Unlimited")
- [ ] "Deny" button (Colors.error)
- [ ] "Approve" button (Colors.success)

**Deny Flow:**
- [ ] Tap Deny → reason input in popup
- [ ] "Submit Denial" button
- [ ] "Cancel" link
- [ ] On submit: popup closes, removed from list, toast "Reward denied. Points refunded."

**Approve Flow:**
- [ ] Tap Approve → popup closes, removed, toast "Reward approved!"

### M5: Leaderboard Period Filtering

**Period Chips:**
- [ ] Period filter row visible on leaderboard screen
- [ ] 5 options: Daily, Weekly, Monthly, Yearly, All Time
- [ ] Default: "All Time" selected
- [ ] Active chip: Colors.primary bg + Colors.white text
- [ ] Inactive chip: Colors.surfaceSecondary bg + Colors.textSecondary text
- [ ] Tapping a chip selects it (single-select)

**Filtering Effect:**
- [ ] "All Time" → shows full/original values
- [ ] "Daily" → shows reduced values (~5% of all-time for mock)
- [ ] "Weekly" → shows ~15% values
- [ ] "Monthly" → shows ~35% values
- [ ] Rankings re-sort when period changes
- [ ] Different period can change who's #1 (verify rankings actually change)
- [ ] Sort (XP/Level/Completions) + Period both apply simultaneously
- [ ] Level stays same regardless of period

### M6: Family Streak

**Today's Tasks Card:**
- [ ] Family streak counter visible in top-right of Today's Tasks card
- [ ] Format: 🔥 + number (e.g., "🔥 12")
- [ ] Color: Colors.secondary (gold)
- [ ] Font: bold
- [ ] Hidden when streak = 0

**Data:**
- [ ] FamilyStreak data exists in store/mock
- [ ] currentStreak: 12 in mock data
- [ ] longestStreak exists
- [ ] lastCompleteDate exists
- [ ] streakBrokenBy exists (null or string[])

**Yesterday's Recap — Streak Broken:**
- [ ] When streakBrokenBy has names: message appears at top of recap
- [ ] Format: "🔥❌ [Name(s)] broke the family streak"
- [ ] Multiple names: "Emma and Jack broke the family streak"
- [ ] Color: Colors.error for the broken streak text
- [ ] When streakBrokenBy is null: no broken streak message

**Edge Cases:**
- [ ] Mock with currentStreak = 0 → flame hidden on card (test by temporarily changing mock)
- [ ] Streak counter doesn't overlap with other card content

### Cross-Cutting

- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values
- [ ] SafeAreaView from 'react-native-safe-area-context' on new/touched screens
- [ ] StatusBar barStyle="dark-content" on new/touched screens
- [ ] CR1-CR4 spot check: emoji pickers, PIN system, parents on chores, per-user pricing, weekly calendar
- [ ] P1-P4 spot check: PointStepper, chore states, rewards search, wheel pickers, notification nav
- [ ] Approvals queue: both tabs (chores + rewards) use new list → popup pattern
- [ ] Works on both iOS and Android simulators
