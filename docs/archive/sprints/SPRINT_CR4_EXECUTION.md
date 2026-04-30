# Sprint CR4: Rewards + Allowance Rework + Weekly Calendar — Execution Document

**Sprint:** CR4 (Change Requests, Sprint 4 of 5)
**Duration:** ~3-4 days
**Scope:** Reward per-user pricing + assignment, reward reset day selection, allowance page restructure ("Points & Allowance"), weekly calendar view redesign
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** Phase 1 (M1–M4) + Phase 2 (P1–P4) + Sprints CR1–CR3 complete

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors.

### Relevant Tokens for This Sprint

```
Per-user price row        → Colors.surface (#FFFFFF)
User avatar in price list → existing avatar component
Coin/points icon          → Colors.secondary (#ebad25)
Reset day selector active → Colors.primary (#2563EB) bg + Colors.white text
Reset day selector inact. → Colors.surfaceSecondary (#F1F5F9) bg + Colors.textSecondary text
Allowance badge count     → Colors.accent (#eb2563)
Transaction positive      → Colors.success (#22c55e)
Transaction negative      → Colors.error (#ef4444)
Week strip current day    → Colors.primary (#2563EB) circle
Week strip selected day   → Colors.primaryDark (#0e3b9c) or Colors.textPrimary circle
Week strip today          → Colors.success (#22c55e) or Colors.primary circle
Section header (Morning)  → Colors.textSecondary (#64748B)
Chore checkbox unchecked  → Colors.border (#E2E8F0)
```

---

## 2. Item Specifications

### L2: Reward Per-User Pricing + Assignment

**The biggest model change in this sprint.** Rewards can have different point costs per user, and not all rewards are visible to everyone.

#### Data Model Changes

**Reward type update** (`src/types/index.ts`):
```typescript
interface Reward {
  // ... existing fields
  // REMOVE: pointCost: number (single value)
  // ADD:
  assignedUsers: string[];  // profile IDs of users who can see/redeem this reward
  userPricing: Record<string, number>;  // { profileId: pointCost } per user
  // If assignedUsers is empty → visible to ALL users (backward compat)
}
```

**How it works:**
- When creating a reward, admin selects which users can see it
- For each assigned user, admin sets a point cost
- Different users can have different costs for the same reward
- Reward shop filters by active profile: only show rewards where `assignedUsers` includes the active profile (or `assignedUsers` is empty = everyone)
- Point display shows the active user's specific price

#### Reward Creation/Edit Screen Changes

**Current flow:** Set a single point cost with PointStepper.

**New flow:**

1. **"Assign Users" section** (replaces or comes before single point cost):
   - "Who can redeem this reward?" label
   - **"All Users" toggle** (default ON for new rewards)
   - When ON: all profiles can see/redeem, single point cost applies to everyone
   - When OFF: show profile picker (checkboxes with avatars + names)
   - Must select at least 1 user when toggle is OFF

2. **Per-user pricing** (shown when "All Users" is OFF):
   - List of selected users, each with their own PointStepper:
   ```
   Assigned Users & Pricing:
   ┌──────────────────────────────────────────┐
   │ 👤 Emma    [−] 150 pts ($15.00) [+]      │
   │ 👤 Jack    [−] 100 pts ($10.00) [+]      │
   │ 👤 Dad     [−] 200 pts ($20.00) [+]      │
   └──────────────────────────────────────────┘
   ```
   - Each user row: avatar + name + PointStepper (reuse existing component)
   - PointStepper per user: same 0-500 range, tap-to-type, dollar conversion
   - Adding a user to the assigned list → default price = last set price or 0

3. **Single price mode** (when "All Users" is ON):
   - Show ONE PointStepper (existing behavior)
   - This price applies to everyone
   - Store as: `assignedUsers: []` (empty = everyone), `userPricing: { '__all__': price }`

4. **Save logic:**
   - All Users ON: `assignedUsers = [], userPricing = { '__all__': price }`
   - All Users OFF: `assignedUsers = [selectedIds], userPricing = { id1: price1, id2: price2, ... }`

#### Reward Shop Display Changes

**RewardCard:**
- Show the ACTIVE profile's price (not a generic price)
- If `assignedUsers` is empty: show `userPricing['__all__']`
- If active profile is in `assignedUsers`: show `userPricing[activeProfile.id]`
- "Your price: 150 pts ($15.00)"

**Reward filtering:**
- Filter rewards: show only where `assignedUsers` is empty OR includes activeProfile.id
- Rewards not assigned to the active user are hidden

**Redemption:**
- Check balance against the user's specific price
- Deduct the user's specific price

#### Mock Data Updates

```typescript
// Update existing mock rewards:
{
  id: 'rw-001', name: 'Movie Night', icon: '🎬',
  assignedUsers: [], // everyone
  userPricing: { '__all__': 150 },
  // ... rest
},
{
  id: 'rw-002', name: 'Extra Screen Time', icon: '📱',
  assignedUsers: ['p-003', 'p-004'], // Emma + Jack only
  userPricing: { 'p-003': 50, 'p-004': 30 }, // Emma pays more, Jack pays less
  // ... rest
},
```

---

### M2: Reward Reset Day Selection

**Current state:** Reward limits reset on calendar boundaries (daily/weekly/monthly/yearly) but user can't choose WHICH day they reset on.

**Change:** Add a day picker under the frequency selector for choosing when limits reset.

**UI — below the limit period selector:**

When period is **Weekly:**
```
Reset Day:
[Sun] [Mon] [Tue] [Wed] [Thu] [Fri] [Sat]
ℹ️ All weekly rewards share this reset day
```
- Single select — pick which day of the week the limit resets
- Default: Monday
- Help text: "All rewards with weekly limits will reset on this day"

When period is **Monthly:**
```
Reset Day:
[1] [2] [3] ... [28]
ℹ️ All monthly rewards share this reset day
```
- Single select — pick which day of the month
- Default: 1st
- Help text: "All rewards with monthly limits will reset on this day"

When period is **Daily** or **Yearly** or **Unlimited:**
- No reset day selector needed (daily = every day, yearly = Jan 1, unlimited = never)

**Data model:**
```typescript
// Store at the household level (shared across all rewards with same frequency):
interface HouseholdRewardSettings {
  weeklyResetDay: number;  // 0=Sun, 1=Mon, ..., 6=Sat (default: 1)
  monthlyResetDay: number; // 1-28 (default: 1)
}
```

**Where to show this:**
- On the reward creation/edit screen, below the limit period picker
- Only visible when period is 'weekly' or 'monthly'
- The value is per-household (shared), so changing it on one reward changes it for all rewards with that frequency
- Show the help text making this clear

---

### L5: Allowance Page Restructure

**Current state:** "Allowance" link in admin settings → lands on allowance config (period, per-user amounts, auto-payout).

**New structure:**

1. **Rename:** "Allowance" → "Points & Allowance" in admin settings home
2. **Badge count:** Show pending payment count on the "Points & Allowance" card (same pattern as Approvals badge)
3. **New landing page = Distribution Management:**
   - "Points & Allowance" header
   - **Top section:** Pending Payments
     - List of users with pending allowance payments
     - Each: avatar + name + amount + "Pay" / "Decline" buttons
     - Empty state: "No pending payments"
   - **Middle section:** Payment Schedule Info
     - "Last payment: Tuesday, March 24" (from P3)
     - "Next payment: Tuesday, March 31" (from P3)
   - **Links section:**
     - "Adjust Points" → navigate to existing manual adjustment screen
     - "Allowance Settings" → navigate to config screen (period, amounts, auto-payout)
   - **Bottom section:** Payment History
     - "Payment History" header
     - Per-user expandable list or link to history screen
     - Each user: avatar + name + "View History →"
     - History screen shows ALL point transactions for that user:
       - Reward redemptions ("Redeemed Movie Night — -150 pts")
       - Allowance payments ("Weekly Allowance — +50 pts")
       - Allowance declined ("Weekly Allowance Declined")
       - Point adjustments ("Manual Adjustment: Good behavior — +20 pts")
     - Each transaction: date, description, amount (+/-), color-coded (green positive, red negative)

4. **Admin home badge:** "Points & Allowance" card shows pending payment count badge (Colors.accent, same as Approvals badge)

5. **Settings gear badge update:** Include pending allowance payments in the total badge count on the home settings gear (this may already be done from P1's M11)

#### Transaction History Data

```typescript
interface PointTransaction {
  id: string;
  profileId: string;
  type: 'allowance_paid' | 'allowance_declined' | 'reward_redeemed' | 'reward_refunded' | 'manual_adjustment' | 'chore_reward';
  description: string;
  amount: number; // positive = earned/received, negative = spent/deducted
  date: string;
}
```

**Mock transaction data per user:**
```typescript
// Emma's transaction history:
[
  { type: 'allowance_paid', description: 'Weekly Allowance', amount: 50, date: '2026-03-24' },
  { type: 'reward_redeemed', description: 'Extra Screen Time', amount: -50, date: '2026-03-23' },
  { type: 'chore_reward', description: 'Clean Kitchen — completion reward', amount: 30, date: '2026-03-22' },
  { type: 'manual_adjustment', description: 'Good behavior bonus', amount: 20, date: '2026-03-20' },
  { type: 'allowance_declined', description: 'Weekly Allowance — Declined', amount: 0, date: '2026-03-17' },
]
```

---

### NEW: Weekly Calendar View Redesign

**Context:** In P4, we removed the Week and Day views, keeping only Month and Chart. Bryson has changed his mind — he wants the weekly view back, but redesigned to match the Raccoon app style.

**Change the calendar toggle back to 3 options:** Month | Week | Chart

**Weekly View UI (based on Raccoon screenshot):**

```
┌──────────────────────────────────────────────┐
│         Mar - Apr 2026                       │
│                                              │
│  ←  Sun  Mon  Tue  Wed  Thu  Fri  Sat  →    │
│      29  (30)  31  [1]   2    3    4         │
│                                              │
│  🌅 MORNING  2                               │
│  ┌──────────────────────────────────────┐    │
│  │ 🦷 Brush Teeth          🪙 5    ○   │    │
│  │    Morning · Bryson                  │    │
│  ├──────────────────────────────────────┤    │
│  │ 🛏️ Make Bed             🪙 10   ○   │    │
│  │    Morning · Bryson                  │    │
│  └──────────────────────────────────────┘    │
│                                              │
│  🌙 EVENING  1                               │
│  ┌──────────────────────────────────────┐    │
│  │ 🎒 Pack School Bag      🪙 10   ○   │    │
│  │    Evening · Bryson                  │    │
│  └──────────────────────────────────────┘    │
└──────────────────────────────────────────────┘
```

**Components:**

1. **Week strip:**
   - Horizontal row showing 7 days (Sun–Sat)
   - Day name abbreviated above, date number below
   - Left arrow (←) to go to previous week
   - Right arrow (→) to go to next week
   - **Today:** highlighted circle (Colors.primary or Colors.success)
   - **Selected day:** different highlight (Colors.primaryDark or filled circle)
   - Tapping a day selects it and updates the chore list below
   - Month label above: "Mar - Apr 2026" (shows range if week spans two months)

2. **Chore list below week strip:**
   - Grouped by time of day:
     - **Morning** (🌅 emoji + "MORNING" + count) — chores due before noon
     - **Afternoon** (☀️ emoji + "AFTERNOON" + count) — chores due noon to 5pm
     - **Evening** (🌙 emoji + "EVENING" + count) — chores due after 5pm
     - **Anytime** (⏰ emoji + "ANYTIME" + count) — chores with no specific time or default time
   - Only show groups that have chores (hide empty groups)
   - Group header: emoji + label (bold, uppercase) + count badge

3. **Chore card in weekly view:**
   - Left: emoji icon (from chore.icon, or default)
   - Center: chore name (bold) + subtitle line (category/room + "·" + assignee name)
   - Right: points with coin icon (🪙 or Colors.secondary coin) + completion checkbox circle
   - Checkbox circle:
     - Unchecked: empty circle (Colors.border)
     - Checked/completed: filled green circle with checkmark (Colors.success)
     - Awaiting approval: filled blue circle (Colors.info)
   - Tapping the card → navigate to chore detail
   - Tapping the checkbox → quick-complete (same as marking complete from detail, but inline)

4. **User filter chips** (from P4 M6) should apply to the weekly view too:
   - Same filter bar appears above the week strip
   - Filtering by user shows only their chores for the selected day

5. **Floating action button (+):** Bottom-right, for quick chore creation (admin only). Optional — include if it fits naturally.

**Time-of-day grouping logic:**
```typescript
function getTimeGroup(dueTime: string): 'morning' | 'afternoon' | 'evening' | 'anytime' {
  if (!dueTime || dueTime === '23:59') return 'anytime';
  const hour = parseInt(dueTime.split(':')[0]);
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}
```

**What's different from the old weekly view we removed:**
- Old: full calendar grid that was unreadable
- New: simple date strip + scrollable chore list grouped by time of day
- Much more like a daily agenda view with week navigation
- Focus is on the chore list, not the calendar grid

---

## 3. Claude Code Prompt

```
Change Requests, Sprint CR4: Rewards + Allowance + Weekly Calendar

Context: HouseHeld family chore app. Phase 1 + Phase 2 + CR1-CR3 complete.
ALL MOCK DATA. Use ONLY existing design tokens from src/constants/ — no new
hex values. SafeAreaView from 'react-native-safe-area-context'. StatusBar
barStyle="dark-content" on all light screens.

Apply these 4 changes:

--- LARGE ITEMS ---

L2. Reward per-user pricing + assignment.

Data model:
- Remove single pointCost from Reward type
- Add: assignedUsers: string[] (profile IDs who can see/redeem)
- Add: userPricing: Record<string, number> (profileId → price)
- Empty assignedUsers = visible to everyone
- When everyone: userPricing = { '__all__': price }
- When specific users: userPricing = { 'p-003': 50, 'p-004': 30 }

Reward creation/edit screen:
- "All Users" toggle (default ON for new rewards)
- ON: single PointStepper (existing behavior), stores as __all__
- OFF: profile picker (checkboxes with avatar + name) + per-user
  PointStepper for each selected user
  Layout: [avatar + name]  [PointStepper with tap-to-type]
  Each row uses the existing PointStepper component (0-500, dollar conversion)
- Must select at least 1 user when OFF
- Default price for newly added user: 0

Reward shop:
- Filter: only show rewards where assignedUsers is empty OR includes
  activeProfile.id
- RewardCard: show active profile's price from userPricing[activeProfile.id]
  or userPricing['__all__']
- Display: "150 pts ($15.00)" using the user's specific price

Redemption:
- Check balance against user's specific price
- Deduct user's specific price

Mock data: update existing rewards:
- Movie Night: assignedUsers=[], userPricing={'__all__': 150}
- Extra Screen Time: assignedUsers=['p-003','p-004'],
  userPricing={'p-003': 50, 'p-004': 30}
- Other rewards: assignedUsers=[], userPricing={'__all__': existingPrice}

L5. Allowance page restructure.

a) Rename "Allowance" to "Points & Allowance" in admin settings home card.

b) Badge count: show pending payment count on the "Points & Allowance"
   card, same pattern as Approvals badge (Colors.accent circle + white number).

c) New landing page (replace current allowance index):
   - "Points & Allowance" header
   - TOP: Pending Payments section
     - List of users with pending allowance
     - Each: avatar + name + amount + Pay/Decline buttons
     - Empty: "No pending payments"
   - MIDDLE: Payment Schedule
     - Last payment date + Next payment date (from P3, keep existing)
   - LINKS: Two navigation cards
     - "Adjust Points" → existing manual adjustment screen
     - "Allowance Settings" → existing config screen (period, amounts, toggle)
   - BOTTOM: Payment History
     - "Payment History" header
     - Per-user rows: avatar + name + "View History →"
     - Tap → transaction history screen for that user

d) Transaction history screen (new):
   Route: app/(admin)/allowance/history/[profileId].tsx
   - "[Name]'s Transaction History" header
   - List of ALL point transactions:
     - allowance_paid: "Weekly Allowance" +50 (green)
     - allowance_declined: "Weekly Allowance — Declined" 0 (grey)
     - reward_redeemed: "Redeemed Movie Night" -150 (red)
     - reward_refunded: "Reward Refund — Movie Night" +150 (green)
     - manual_adjustment: "Manual Adjustment: Good behavior" +20 (green)
     - chore_reward: "Clean Kitchen — completion reward" +30 (green)
   - Each row: date, description, amount (color: green positive, red negative)
   - Sorted newest first

e) Mock transaction data: create 5-8 transactions per child profile
   covering all types.

--- MEDIUM ITEM ---

M2. Reward reset day selection.

Below the limit period selector on reward creation/edit:

Weekly period → show day-of-week picker:
  [Sun] [Mon] [Tue] [Wed] [Thu] [Fri] [Sat]
  Single select, default: Monday
  Help text: "All weekly rewards share this reset day"
  Active: Colors.primary bg + Colors.white text
  Inactive: Colors.surfaceSecondary bg + Colors.textSecondary text

Monthly period → show day-of-month picker:
  Grid or scrollable row of [1] through [28]
  Single select, default: 1
  Help text: "All monthly rewards share this reset day"

Daily/Yearly/Unlimited → no reset day selector shown.

Data: store at household level (shared across all rewards):
  weeklyResetDay: number (0-6, default 1=Monday)
  monthlyResetDay: number (1-28, default 1)

The value is SHARED — changing it on one reward changes it for all
rewards with that frequency. The help text must make this clear.

--- NEW ITEM ---

WEEKLY CALENDAR REDESIGN — Add the weekly view back to the calendar.

Calendar toggle: change from [Month] [Chart] back to [Month] [Week] [Chart]

Weekly view UI (Raccoon app style):

a) Week strip:
   - Horizontal row: Sun Mon Tue Wed Thu Fri Sat
   - Day name abbreviated on top, date number below
   - Left arrow (←) prev week, right arrow (→) next week
   - Today: highlighted circle (Colors.primary)
   - Selected day: different colored circle (Colors.primaryDark or filled)
   - Tap day → select it, update chore list below
   - Month label above strip: "Mar - Apr 2026" (spans two months if needed)

b) Chore list below strip (for selected day):
   - Grouped by time of day:
     - 🌅 MORNING (before noon) + count
     - ☀️ AFTERNOON (noon-5pm) + count
     - 🌙 EVENING (after 5pm) + count
     - ⏰ ANYTIME (no specific time / default 23:59) + count
   - Only show groups with chores (hide empty)
   - Group header: emoji + label (bold, uppercase, Colors.textSecondary) +
     count in grey badge

c) Chore card in weekly view:
   - Left: emoji icon (chore.icon) or default icon
   - Center: chore name (bold) + subtitle (room/category · assignee name)
   - Right: coin icon + points number + completion checkbox circle
   - Checkbox: empty circle (Colors.border), completed green (Colors.success),
     pending blue (Colors.info)
   - Tap card → chore detail
   - Tap checkbox → quick-complete inline

d) User filter chips (from P4) apply to weekly view too.

e) Time-of-day grouping logic:
   - No dueTime or dueTime === '23:59' → anytime
   - Hour < 12 → morning
   - Hour < 17 → afternoon
   - Hour >= 17 → evening

Day view stays REMOVED. Only Month, Week, Chart.

--- VERIFICATION ---

After all changes:
- TypeScript: 0 errors
- No new hardcoded hex colors
- Reward creation: "All Users" toggle, per-user pricing when OFF
- Reward shop: filtered by active profile, shows user-specific price
- Reset day selector: visible for weekly/monthly periods
- Allowance renamed to "Points & Allowance" with badge count
- New landing page: pending payments + links + history
- Transaction history: all transaction types, color-coded
- Calendar: 3 views (Month, Week, Chart)
- Weekly view: date strip + time-grouped chore list
- All CR1-CR3 + P1-P4 changes still work
```

---

## 4. Sprint CR4 Completion Checklist

### L2: Reward Per-User Pricing

**Data Model:**
- [ ] Reward type has `assignedUsers: string[]`
- [ ] Reward type has `userPricing: Record<string, number>`
- [ ] Single `pointCost` field removed or deprecated
- [ ] Mock rewards updated with new structure

**Creation/Edit — All Users Mode:**
- [ ] "All Users" toggle exists, default ON for new rewards
- [ ] When ON: single PointStepper visible (existing behavior)
- [ ] Saves as: assignedUsers=[], userPricing={'__all__': price}

**Creation/Edit — Per-User Mode:**
- [ ] Toggle OFF → profile picker appears (checkboxes)
- [ ] Selected users each get their own PointStepper
- [ ] PointStepper: 0-500 range, tap-to-type, dollar conversion (reuses existing component)
- [ ] Must select at least 1 user
- [ ] Default price for newly added user: 0
- [ ] Saves as: assignedUsers=[ids], userPricing={id: price, ...}

**Reward Shop:**
- [ ] Rewards filtered by active profile (only assigned rewards shown)
- [ ] Unassigned reward (assignedUsers=[]) visible to everyone
- [ ] RewardCard shows active profile's specific price
- [ ] Price display: "X pts ($Y.YY)" using user's price

**Redemption:**
- [ ] Balance check uses user's specific price
- [ ] Deduction uses user's specific price

### M2: Reset Day Selection

- [ ] Weekly period: day-of-week picker visible (Sun–Sat)
- [ ] Weekly default: Monday selected
- [ ] Monthly period: day-of-month picker visible (1–28)
- [ ] Monthly default: 1 selected
- [ ] Daily/Yearly/Unlimited: no reset day picker
- [ ] Active chip: Colors.primary bg + Colors.white text
- [ ] Help text visible: "All [weekly/monthly] rewards share this reset day"
- [ ] Value stored at household level (shared)
- [ ] Same UI on both create and edit screens

### L5: Allowance Restructure

**Naming + Badge:**
- [ ] Admin home card says "Points & Allowance" (not "Allowance")
- [ ] Badge count on card showing pending payments (Colors.accent)
- [ ] Badge hidden when 0

**Landing Page:**
- [ ] "Points & Allowance" header
- [ ] Pending Payments section at top with pay/decline per user
- [ ] Empty state when no pending payments
- [ ] Payment Schedule (last/next dates from P3)
- [ ] "Adjust Points" link → navigates to manual adjustment
- [ ] "Allowance Settings" link → navigates to config screen
- [ ] Payment History section with per-user links

**Transaction History:**
- [ ] New screen exists for per-user transaction history
- [ ] Shows allowance paid transactions (green, positive)
- [ ] Shows allowance declined (grey/neutral)
- [ ] Shows reward redemptions (red, negative)
- [ ] Shows manual adjustments (green/red based on +/-)
- [ ] Shows chore reward earnings (green, positive)
- [ ] Each row: date + description + amount
- [ ] Sorted newest first
- [ ] Mock data: 5-8 transactions per child profile

### Weekly Calendar Redesign

**Toggle:**
- [ ] Calendar toggle has 3 options: Month | Week | Chart
- [ ] Weekly view is accessible and renders

**Week Strip:**
- [ ] Horizontal row: Sun through Sat with date numbers
- [ ] Left/right arrows for week navigation
- [ ] Today: highlighted circle (Colors.primary or success)
- [ ] Selected day: distinct highlight (different from today)
- [ ] Tapping a day selects it and updates chore list
- [ ] Month label spans correctly (e.g., "Mar - Apr 2026")

**Time-Grouped Chore List:**
- [ ] Chores grouped: Morning (🌅), Afternoon (☀️), Evening (🌙), Anytime (⏰)
- [ ] Empty groups hidden
- [ ] Group header: emoji + label (bold uppercase) + count badge
- [ ] Correct grouping logic (before noon, noon-5pm, after 5pm, no time)

**Chore Cards:**
- [ ] Left: emoji icon from chore.icon
- [ ] Center: name (bold) + subtitle (room · assignee)
- [ ] Right: coin icon + points + checkbox circle
- [ ] Checkbox states: empty (border), complete (green), pending (blue)
- [ ] Tap card → chore detail
- [ ] Tap checkbox → quick-complete

**Filter:**
- [ ] User filter chips apply to weekly view
- [ ] Filtering by user shows only their chores

### Cross-Cutting

- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values
- [ ] SafeAreaView from 'react-native-safe-area-context' on new/touched screens
- [ ] StatusBar barStyle="dark-content" on new/touched screens
- [ ] CR1-CR3 spot check: emoji pickers, PIN system, parents on chores, monthly scheduling
- [ ] P1-P4 spot check: PointStepper, chore states, rewards search, notifications
- [ ] Works on both iOS and Android simulators
