# Sprint CR4: Rewards + Allowance + Weekly Calendar — Design Spec

**Date:** 2026-04-02
**Branch:** `feature/cr4-rewards-allowance-calendar`
**Base:** `develop`

---

## Overview

Four changes: per-user reward pricing (L2), allowance page restructure (L5), reward reset day selection (M2), and weekly calendar redesign.

---

## L2: Reward Per-User Pricing + Assignment

### Data Model Changes

**File:** `src/mocks/rewards.ts` (Reward type) + `src/types/index.ts` if Reward moves there

Remove `pointCost: number` from Reward interface. Add:

```typescript
assignedUsers: string[];                    // profile IDs, empty = everyone
userPricing: Record<string, number>;        // profileId → price, or '__all__' → price
```

Rules:
- `assignedUsers = []` + `userPricing = { '__all__': 150 }` → visible to all at 150 pts
- `assignedUsers = ['p-003', 'p-004']` + `userPricing = { 'p-003': 50, 'p-004': 30 }` → only those two see it, at different prices
- Helper: `getRewardPrice(reward, profileId): number` → returns `userPricing[profileId] ?? userPricing['__all__'] ?? 0`

### Reward Creation/Edit Screen Changes

**Files:** `app/(admin)/rewards/create.tsx`, `app/(admin)/rewards/edit/[id].tsx`

Add "All Users" toggle (default ON for new rewards):
- **ON:** Single PointStepper (existing behavior). Stores as `{ '__all__': value }`.
- **OFF:** Profile picker (checkboxes with Avatar + name) + per-user PointStepper for each selected user.
  - Layout per row: `[Avatar] [Name (flex:1)] [PointStepper]`
  - Each PointStepper: 0-500 range, dollar conversion, tap-to-type (existing component)
  - Default price for newly checked user: 0
  - Must select at least 1 user when OFF (validate on save)

Position: after the existing "Point Cost" section. Replace it — when "All Users" is ON, show single stepper; when OFF, show profile list with per-user steppers.

### Reward Shop Changes

**File:** `app/(app)/rewards/index.tsx`

Filter: `getSortedFilteredRewards` must exclude rewards where `assignedUsers.length > 0 && !assignedUsers.includes(activeProfileId)`.

**File:** `src/components/rewards/RewardCard.tsx`

Display user-specific price: `getRewardPrice(reward, activeProfile.id)`. Show as `"150 pts ($15.00)"`.

### Redemption Changes

**File:** `src/stores/rewardStore.ts`

- `canAfford`: use `getRewardPrice(reward, profileId)` instead of `reward.pointCost`
- `redeemReward`: deduct `getRewardPrice(reward, profileId)`
- `checkLimit`: no change (limits are per-user already)

**File:** `app/(app)/rewards/[id].tsx`

Display and calculate using `getRewardPrice(reward, activeProfile.id)`.

### Mock Data Updates

**File:** `src/mocks/rewards.ts`

| Reward | assignedUsers | userPricing |
|--------|--------------|-------------|
| Movie Night | `[]` | `{ '__all__': 100 }` |
| Extra Screen Time | `['p-003', 'p-004']` | `{ 'p-003': 50, 'p-004': 30 }` |
| Ice Cream Trip | `[]` | `{ '__all__': 200 }` |
| New Book | `[]` | `{ '__all__': 150 }` |
| Stay Up Late | `[]` | `{ '__all__': 75 }` |
| Skip One Chore | `[]` | `{ '__all__': 300 }` |

Remove `pointCost` from all.

---

## L5: Allowance Page Restructure

### a) Rename

**File:** `app/(admin)/index.tsx`

Change the admin card title from "Allowance" to "Points & Allowance".

### b) Badge Count

**File:** `app/(admin)/index.tsx`

Show pending payment count badge on the "Points & Allowance" card. Pattern: same as Approvals badge — `Colors.accent` circle with white number. Source: `useAllowanceStore(s => s.pendingPayments.length)`.

### c) New Landing Page

**File:** `app/(admin)/allowance/index.tsx` (replace current content)

Layout (single ScrollView):

1. **Header:** "Points & Allowance" + back button
2. **Pending Payments section:**
   - Section header: "Pending Payments" + count badge
   - List of pending users: Avatar + name + amount + Pay button (Colors.success) + Decline button (Colors.error)
   - Empty: "No pending payments" text
3. **Payment Schedule section:**
   - Card showing last payment date + next payment date
   - Computed from config.period + config.lastPaymentDate
4. **Navigation Cards:**
   - "Adjust Points" card → `/(admin)/allowance/adjust`
   - "Allowance Settings" card → `/(admin)/allowance/settings`
5. **Payment History section:**
   - Section header: "Payment History"
   - Per-user rows: Avatar + name + "View History" with chevron-right
   - Tap → `/(admin)/allowance/history/[profileId]`

**File:** `app/(admin)/allowance/settings.tsx` (rename current `index.tsx` content)

Move the existing allowance config UI (period, day, auto-payout, per-user amounts) to a new `settings.tsx` file. Register in `app/(admin)/_layout.tsx`.

### d) Transaction History Screen

**New file:** `app/(admin)/allowance/history/[profileId].tsx`

Register route in `app/(admin)/_layout.tsx`.

Header: "[Name]'s Transaction History" with back button.

List of all point transactions for that profile, sorted newest first:

| Type | Description | Color |
|------|------------|-------|
| `allowance_paid` | "Weekly Allowance" +50 | Colors.success |
| `allowance_declined` | "Weekly Allowance — Declined" 0 | Colors.textTertiary |
| `reward_redeemed` | "Redeemed Movie Night" -150 | Colors.error |
| `reward_refunded` | "Reward Refund — Movie Night" +150 | Colors.success |
| `manual_adjustment` | "Manual Adjustment: [reason]" +/-N | Colors.success / Colors.error |
| `chore_reward` | "[Chore name] — completion reward" +N | Colors.success |

Each row: date (formatted), description, amount with sign and color.

### e) Mock Transaction Data

**File:** `src/mocks/allowance.ts` (add `mockTransactions`)

Transaction type:
```typescript
interface PointTransaction {
  id: string;
  profileId: string;
  type: 'allowance_paid' | 'allowance_declined' | 'reward_redeemed' | 'reward_refunded' | 'manual_adjustment' | 'chore_reward';
  description: string;
  amount: number;          // positive or negative
  createdAt: string;
}
```

5-8 transactions per child profile (p-003, p-004) covering all types.

Add `transactions: PointTransaction[]` to allowance store state with `getTransactionsForProfile(profileId)` selector.

---

## M2: Reward Reset Day Selection

### UI Changes

**Files:** `app/(admin)/rewards/create.tsx`, `app/(admin)/rewards/edit/[id].tsx`

Below the limit period selector, conditionally show:

- **Weekly period:** Day-of-week picker (Sun–Sat), single select, default Monday.
  - Active: Colors.primary bg + Colors.white text
  - Inactive: Colors.surfaceSecondary bg + Colors.textSecondary text
  - Help text: "All weekly rewards share this reset day"

- **Monthly period:** Day-of-month picker (1–28), single select, default 1.
  - Scrollable row or small grid
  - Same active/inactive styling
  - Help text: "All monthly rewards share this reset day"

- **Daily/Yearly/Unlimited:** No selector shown.

### Data Model

**File:** `src/mocks/rewards.ts` or household config

Store at household level (shared across all rewards):
```typescript
// In a new householdStore or extend existing config
weeklyResetDay: number;   // 0-6, default 1 (Monday)
monthlyResetDay: number;  // 1-28, default 1
```

Since we don't have a dedicated household settings store, add these to `rewardStore` as shared config:
```typescript
weeklyResetDay: number;
monthlyResetDay: number;
setWeeklyResetDay: (day: number) => void;
setMonthlyResetDay: (day: number) => void;
```

The `checkLimit` function in rewardStore already calculates period boundaries. Update it to use `weeklyResetDay` / `monthlyResetDay` instead of hardcoded Monday/1st.

---

## Weekly Calendar Redesign

### View Toggle Change

**File:** `app/(app)/calendar/index.tsx`

Change segmented control from `[Month] [Chart]` to `[Month] [Week] [Chart]`.

- Month + Week: visible to all users
- Chart: admin-only (existing behavior)
- Update `calendarStore.viewMode` type to `'month' | 'week'`
- Week view renders inline (not a separate route like Chart)

### Weekly View Component

**New file:** `src/components/calendar/CalendarWeekView.tsx`

Replaces the unused CalendarWeek.tsx with a new design.

#### a) Week Strip

- Month label: "Mar - Apr 2026" (spans months if needed)
- Nav: left arrow (prev week) + right arrow (next week)
- 7 day columns: abbreviated day name on top, date number below
- Today: Colors.primary circle behind date number
- Selected day: Colors.primaryDark filled circle
- Tap day → select it, update chore list

#### b) Chore List (below strip, for selected day)

Grouped by time of day:

| Group | Emoji | Condition |
|-------|-------|-----------|
| MORNING | sun emoji | dueTime hour < 12 |
| AFTERNOON | sun emoji | dueTime hour >= 12 and < 17 |
| EVENING | moon emoji | dueTime hour >= 17 |
| ANYTIME | clock emoji | no dueTime or dueTime === '23:59' |

- Only show groups with chores (hide empty)
- Group header: emoji + label (bold, uppercase, Colors.textSecondary) + count in grey pill

#### c) Chore Card

Layout: `[Icon] [Name + subtitle] [Points + checkbox]`

- Left: chore.icon emoji or Ionicons "checkbox-outline" fallback
- Center: chore name (bold) + "Room · Assignee name" subtitle
- Right: coin icon + points + completion circle
- Circle states: empty (Colors.border), completed (Colors.success checkmark), pending (Colors.info hourglass)
- Tap card → navigate to `/(app)/chores/${choreInstance.id}`
- Tap checkbox → quick-complete (call `completeChore`)

#### d) Profile Filter

User filter chips from P4 apply to weekly view. Already in the calendar index — just pass `selectedProfileIds` to the weekly component.

#### e) Time Grouping Logic

```typescript
function getTimeGroup(dueTime: string | undefined): 'morning' | 'afternoon' | 'evening' | 'anytime' {
  if (!dueTime || dueTime === '23:59') return 'anytime';
  const hour = parseInt(dueTime.split(':')[0], 10);
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}
```

### Store Changes

**File:** `src/stores/calendarStore.ts`

- Update `viewMode` type: `'month' | 'week'`
- Add `selectedWeekStart: string` (yyyy-MM-dd, start of current week)
- Add `navigateWeek(delta: number)` (already exists, verify it works)

---

## Files Changed Summary

### New Files
- `app/(admin)/allowance/settings.tsx` (moved from index.tsx)
- `app/(admin)/allowance/history/[profileId].tsx`
- `src/components/calendar/CalendarWeekView.tsx`

### Modified Files
- `src/mocks/rewards.ts` — Reward type + mock data (remove pointCost, add assignedUsers/userPricing)
- `src/stores/rewardStore.ts` — getRewardPrice helper, filter by assignedUsers, reset day config
- `app/(admin)/rewards/create.tsx` — All Users toggle, per-user pricing, reset day picker
- `app/(admin)/rewards/edit/[id].tsx` — Same as create
- `src/components/rewards/RewardCard.tsx` — Use getRewardPrice
- `app/(app)/rewards/index.tsx` — Filter by assignedUsers
- `app/(app)/rewards/[id].tsx` — Use getRewardPrice for display/redemption
- `app/(admin)/index.tsx` — Rename card, add badge
- `app/(admin)/allowance/index.tsx` — New landing page layout
- `src/mocks/allowance.ts` — Transaction mock data + type
- `src/stores/allowanceStore.ts` — Add transactions state + selector
- `app/(app)/calendar/index.tsx` — 3-tab toggle, render CalendarWeekView
- `src/stores/calendarStore.ts` — viewMode type update
- `app/(admin)/_layout.tsx` — Register new routes

---

## Constraints

- All mock data, no backend
- Only existing design tokens from `src/constants/`
- No new hex values
- SafeAreaView from `react-native-safe-area-context`
- StatusBar barStyle="dark-content" on all new screens
- Existing PointStepper component for all point inputs
