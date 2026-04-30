# Sprint DI-QF: Quick Fixes + Bug Fixes — Execution Document

**Sprint:** DI-QF (Design Iteration Quick Fixes)
**Duration:** ~half day
**Scope:** 2 bugs, 5 quick fixes from Bryson's doc verification audit
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** All previous sprints complete (P1-P4, CR1-CR5, BF1, DI-1, DI-2)

---

## Items

### BUG-3: Recap Points Summary Uses Wrong Field

**File:** `app/(app)/index.tsx` (line ~87)

**Bug:** Yesterday's Recap summary stat "Points earned" uses `ci.xpAwarded` instead of `ci.rewardPoints`. Shows XP value where points should be.

**Fix:**
```typescript
// BEFORE: pointsEarned += ci.xpAwarded
// AFTER:  pointsEarned += ci.rewardPoints
```

**Also add:** A separate "Total XP earned" summary line in the recap stats alongside points earned. Bryson wants both visible:
- "XP Earned: +120 XP"
- "Points Earned: 45 pts"

---

### BUG-23: One-Time Chore Time Label

**File:** `app/(admin)/chores/create.tsx` (line ~627)

**Bug:** One-time chore time field label says "Time" but should say "Complete By Time" for consistency with recurring chores.

**Fix:** Change the DateWheelPicker label:
```typescript
// BEFORE: label="Time"
// AFTER:  label="Complete By Time"
```

---

### BUG-OT: One-Time Chore Rotation Mode

**File:** `app/(admin)/chores/create.tsx` (line ~735)

**Bug:** One-time chores can select "Rotate" assignment mode. Should be "Same Schedule" only since one-time chores don't repeat.

**Fix:** When schedule type is `one_time`:
- Hide the rotation/assignment mode selector entirely, OR
- Force it to "Same Schedule" and disable the selector
- Ensure the saved value is always 'same_schedule' for one-time chores

---

### FIX-5A: Child Cannot Open Another Child's Chore

**File:** `app/(app)/index.tsx` (line ~263-268), home chore card tap handler

**Current:** Any profile can tap any chore card on home and open the detail screen.

**Fix:** Add a navigation guard:
```typescript
// On chore card tap:
if (activeProfile.role !== 'admin' && instance.assignedTo !== activeProfile.id) {
  // Child tapping another child's chore → do nothing (return)
  return;
}
// Otherwise → navigate to chore detail
```

**Rules:**
- Parent/admin → can tap ANY chore → opens detail (existing behavior)
- Child tapping THEIR OWN chore → opens detail (existing behavior)
- Child tapping ANOTHER CHILD's chore → nothing happens (no navigation, no toast)

Apply to both home dashboard chore cards AND weekly calendar chore cards.

---

### FIX-5B: Parent XP When Completing Child's Chore

**File:** `choreStore.ts` (line ~104-107)

**Current:** When admin completes a child's chore, only the child gets XP. Parent doesn't get the +5 reviewer XP.

**Fix:** In completeChore, when admin completes for another user (adminCompletingForOther):
```typescript
// Award XP + points to the CHILD (assignee) — already done
// ADD: Award +5 XP to the PARENT (admin who completed it)
if (isAdmin && instance.assignedTo !== activeProfile.id) {
  updateXp(activeProfile.id, 5); // reviewer bonus to parent
}
```

This is the same +5 XP reviewer bonus from CR3 (approve/reject) — just also apply it when parent directly completes a child's chore.

---

### FIX-12: Monthly Multi-Select

**Files:** `RecurrenceConfig.tsx`, `types/index.ts`, `create.tsx`, `edit/[id].tsx`

**Current:** Monthly uses `monthlyDay: number` (single day, single-select grid).

**Change:** Monthly should allow selecting MULTIPLE days of the month.

**Data model:**
```typescript
// BEFORE: monthlyDay?: number
// AFTER:  monthlyDays?: number[]
```

**UI:** The 1-28 grid becomes multi-select:
- Tapping a day toggles it on/off
- Multiple days can be active simultaneously
- Active: Colors.primary bg + Colors.white text (same styling)
- Must select at least 1 day

**Preview text:**
- Single day: "15th of every month"
- Multiple days: "1st and 15th of every month" (joined with "and")
- Many days: "1st, 8th, 15th, and 22nd of every month" (comma-separated with "and" before last)

**Create screen:** Change `monthlyDay` state from `number` to `number[]`, default `[1]`
**Edit screen:** Pre-populate from `chore.monthlyDays` array
**Mock data:** Update any chore using `monthlyDay` to `monthlyDays: [value]`

---

### FIX-15: Remove Point Values from Chore Cards

**File:** `ChoreCard.tsx` (line ~126-128) — the chore list card component

**Current:** Chore cards show the reward points value.

**Change:** Remove the point value display from chore cards. Bryson says "there should no longer be a direct point value associated with each one."

**Specifically:** Remove or hide the points badge/text on chore cards in:
- Home dashboard chore cards
- My Chores list cards
- Any other chore card rendering

Points are still visible on the chore DETAIL screen and during creation/editing — just not on the card in lists.

---

### FIX-16: Chart Names Sticky on Scroll

**File:** `ChoreChart.tsx`

**Current:** Names use flex: 1 (expanded) but are NOT sticky on horizontal scroll. This was done in CR3 but may have regressed when DI-2 changed the chart layout.

**Fix:** Re-implement sticky chore names:
- The chore name column should be pinned/fixed on the left
- When scrolling horizontally through dates, names stay visible
- Implementation: separate the name column from the scrollable date columns
  - Left: fixed View with chore names (not inside horizontal ScrollView)
  - Right: horizontal ScrollView with date columns
  - Both scroll vertically together

This is the same pattern from CR3 (separate pinned View) — verify it still works after DI-2 changes. If broken, restore the two-column layout.

---

## Claude Code Prompt

```
Sprint DI-QF: Quick Fixes + Bug Fixes

Context: HouseHeld family chore app. All sprints complete through DI-2.
ALL MOCK DATA. Use ONLY existing design tokens. SafeAreaView from
'react-native-safe-area-context'. StatusBar barStyle="dark-content".

Apply these 8 fixes:

BUG-3. Recap points wrong field:
In (app)/index.tsx ~line 87: change pointsEarned calculation from
ci.xpAwarded to ci.rewardPoints. Also add a separate "Total XP Earned"
summary line in the recap stats section so both XP and points are
displayed as separate totals.

BUG-23. Time label:
In chores/create.tsx ~line 627: change one-time chore DateWheelPicker
label from "Time" to "Complete By Time".

BUG-OT. One-time rotation mode:
In chores/create.tsx ~line 735: when schedule type is 'one_time',
hide or disable the rotation/assignment mode selector. Force value
to 'same_schedule'. One-time chores should NOT allow "Rotate" mode.

FIX-5A. Child can't open another child's chore:
In (app)/index.tsx chore card tap handler (~line 263): add guard —
if activeProfile.role !== 'admin' AND instance.assignedTo !==
activeProfile.id → return (do nothing, no navigation).
Parent/admin → can tap any chore.
Child → can only tap their own chores.
Apply same guard on weekly calendar chore card tap (CalendarWeekView).

FIX-5B. Parent +5 XP when completing child's chore:
In choreStore.ts completeChore: when admin completes for another
user (isAdmin && assignedTo !== activeProfile.id), add +5 XP to
the admin (reviewer bonus). Child assignee still gets their XP +
points. Same pattern as approve/reject +5 XP.

FIX-12. Monthly multi-select:
- Change type: monthlyDay?: number → monthlyDays?: number[]
- RecurrenceConfig: monthly grid becomes multi-select (toggle on/off)
- Multiple days active simultaneously, min 1 required
- Create screen: state from number to number[], default [1]
- Edit screen: pre-populate from chore.monthlyDays array
- Preview: single → "15th of every month", multiple → "1st and 15th
  of every month", many → "1st, 8th, 15th, and 22nd of every month"
- Update mock data: monthlyDay → monthlyDays: [value]

FIX-15. Remove points from chore cards:
In ChoreCard.tsx ~line 126-128: remove/hide the reward points display
from chore cards. Points should NOT show on cards in lists (home,
My Chores, etc.). Points still visible on chore detail screen and
create/edit screens.

FIX-16. Chart names sticky:
In ChoreChart.tsx: chore names must be pinned/fixed on horizontal
scroll. If the sticky behavior from CR3 regressed, restore the
two-column layout:
- Left: fixed View with chore names + effort dots (NOT inside
  horizontal ScrollView)
- Right: horizontal ScrollView with date columns
- Both scroll vertically together
Names should stay visible when scrolling through dates.

--- VERIFICATION ---

After all changes:
- TypeScript: 0 errors
- Recap: pointsEarned uses rewardPoints (not xpAwarded) + separate XP total
- One-time time label: "Complete By Time"
- One-time: rotation mode hidden/disabled, forced to same_schedule
- Child tapping another child's chore on home: nothing happens
- Child tapping own chore: opens detail (unchanged)
- Parent tapping any chore: opens detail (unchanged)
- Parent completing child's chore: +5 XP to parent
- Monthly: multi-select grid, multiple days active
- Monthly preview: "1st and 15th of every month" format
- Chore cards: no point values visible
- Chart: names sticky on horizontal scroll
- All DI-2 + DI-1 + prior changes still work
```

---

## Completion Checklist

### BUG-3: Recap Points
- [ ] pointsEarned calculated from rewardPoints (not xpAwarded)
- [ ] Separate "Total XP Earned" summary line visible in recap stats
- [ ] Both XP and Points totals shown
- [ ] Individual chore rows still show both XP + points (unchanged)

### BUG-23: Time Label
- [ ] One-time chore DateWheelPicker label says "Complete By Time"
- [ ] Recurring chore label still says "Complete By Time" (unchanged)

### BUG-OT: Rotation Mode
- [ ] One-time chore: rotation/assignment mode selector hidden or disabled
- [ ] One-time chore: saved value is always 'same_schedule'
- [ ] Recurring chore: rotation mode selector still works (unchanged)

### FIX-5A: Child Nav Guard
- [ ] Child profile on home: tap own chore → opens detail
- [ ] Child profile on home: tap another child's chore → nothing happens
- [ ] Admin profile on home: tap any chore → opens detail
- [ ] Same behavior on weekly calendar chore cards

### FIX-5B: Parent XP
- [ ] Admin completes child's chore → child gets XP + points
- [ ] Admin completes child's chore → admin gets +5 XP (reviewer bonus)
- [ ] Admin completes own chore → no +5 bonus (only self-completion XP)
- [ ] Child completes own chore → existing behavior unchanged

### FIX-12: Monthly Multi-Select
- [ ] Chore type: monthlyDays is number[] (not singular monthlyDay)
- [ ] Monthly grid: tapping toggles days on/off (multi-select)
- [ ] Multiple days can be active simultaneously
- [ ] Min 1 day required (can't deselect all)
- [ ] Preview single: "15th of every month"
- [ ] Preview multiple: "1st and 15th of every month"
- [ ] Preview many: comma-separated with "and" before last
- [ ] Edit screen pre-populates from monthlyDays array
- [ ] Mock data updated: monthlyDays as array

### FIX-15: Points Removed from Cards
- [ ] Home chore cards: no point value visible
- [ ] My Chores list cards: no point value visible
- [ ] Chore detail screen: points still visible (unchanged)
- [ ] Create/edit screens: PointStepper still visible (unchanged)

### FIX-16: Chart Sticky Names
- [ ] Chore names pinned on left during horizontal scroll
- [ ] Scrolling dates doesn't move the name column
- [ ] Effort dots still visible alongside names
- [ ] Tap name → navigate to detail still works
- [ ] Vertical scroll works for both columns together

### Cross-Cutting
- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values
- [ ] DI-2 + DI-1 + BF1 + CR1-CR5 + P1-P4 changes intact
