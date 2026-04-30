# Sprint DI-3: Assign Tap Actions + Calendar Date Picker — Execution Document

**Sprint:** DI-3 (Design Iteration, Sprint 3)
**Duration:** ~1 day
**Scope:** Assign page tap circle actions, calendar date picker for select fields
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** All previous sprints complete (P1-P4, CR1-CR5, BF1, DI-1, DI-2, DI-QF)

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors.

### Relevant Tokens

```
ActionSheet overlay       → rgba(0,0,0,0.5)
ActionSheet card bg       → Colors.surface (#FFFFFF)
ActionSheet option text   → Colors.textPrimary (#0F172A)
ActionSheet cancel text   → Colors.error (#ef4444)
ActionSheet divider       → Colors.border (#E2E8F0)
Pending dot               → Colors.info (#3b82f6)
Complete dot              → Colors.success (#22c55e)
Incomplete dot            → Colors.border (#E2E8F0) or Colors.error
Calendar picker header    → Colors.primary (#2563EB)
Calendar selected day     → Colors.primary (#2563EB) bg + Colors.white text
Calendar today            → Colors.primaryDark or outlined
```

---

## 2. Item Specifications

### #7: Assign Page — Tap Circle Actions

**Bryson's ask:** "On the assign users page, tapping the circle on a day a chore is due should give the user options to view the chore instance, mark the chore as complete, or mark the chore as incomplete. There also should be a pending state for chores that are pending."

**File:** `DayDetailPanel.tsx` or wherever the assign/calendar day detail shows chore circles

**Current:** Tapping a chore on the day detail just navigates to the chore detail screen.

**New:** Tapping a chore circle opens an action sheet / popup with options based on the chore's current status.

#### Action Sheet Options by Status

**Incomplete chore:**
```
┌──────────────────────────────────┐
│ 🍽️ Clean Kitchen — Emma          │
│──────────────────────────────────│
│ 👁️ View Chore Details            │
│ ✅ Mark as Complete               │
│──────────────────────────────────│
│ Cancel                           │
└──────────────────────────────────┘
```

**Pending (awaiting approval) chore:**
```
┌──────────────────────────────────┐
│ 🍽️ Clean Kitchen — Emma          │
│──────────────────────────────────│
│ 👁️ View Chore Details            │
│ ↩️ Mark as Incomplete             │
│──────────────────────────────────│
│ Cancel                           │
└──────────────────────────────────┘
```

**Completed/Approved chore:**
```
┌──────────────────────────────────┐
│ 🍽️ Clean Kitchen — Emma          │
│──────────────────────────────────│
│ 👁️ View Chore Details            │
│ ↩️ Mark as Incomplete             │
│──────────────────────────────────│
│ Cancel                           │
└──────────────────────────────────┘
```

**Overdue chore (same as incomplete):**
```
│ 👁️ View Chore Details            │
│ ✅ Mark as Complete               │
```

#### Action Behaviors

- **View Chore Details** → navigate to chore detail screen (existing behavior)
- **Mark as Complete** → call `choreStore.completeChore()` with the instance ID, respect admin auto-approve logic (from BF1/CR3)
- **Mark as Incomplete** → reset chore status back to `incomplete` (new action needed in store if not exists). Removes approval, resets completion.
- **Cancel** → dismiss action sheet

#### Circle Status Indicators

The circles on the day detail should also visually indicate the chore's current status:

- **Incomplete / Overdue:** empty circle (Colors.border) or red dot (Colors.error)
- **Pending (awaiting approval):** blue filled dot (Colors.info)
- **Complete / Approved:** green filled dot (Colors.success)
- **Rejected:** yellow dot (Colors.warning)

#### Implementation

Use React Native's `ActionSheetIOS` on iOS or a custom modal/bottom sheet that works cross-platform. A simple Modal with a list of options is the safest cross-platform approach.

```typescript
// On circle/chore tap:
const showChoreActions = (instance: ChoreInstance) => {
  setSelectedInstance(instance);
  setActionSheetVisible(true);
};

// Modal content based on instance.status:
const getActions = (status: ChoreStatus) => {
  const actions = [
    { label: 'View Chore Details', icon: 'eye', onPress: () => navigateToDetail(instance.id) },
  ];

  if (status === 'incomplete' || status === 'overdue') {
    actions.push({ label: 'Mark as Complete', icon: 'checkmark-circle', onPress: () => completeChore(instance.id) });
  }

  if (status === 'awaiting_approval' || status === 'approved') {
    actions.push({ label: 'Mark as Incomplete', icon: 'arrow-undo', onPress: () => markIncomplete(instance.id) });
  }

  return actions;
};
```

#### Mark as Incomplete Action

If `markIncomplete` doesn't exist in choreStore, add it:
```typescript
markIncomplete(instanceId: string): void {
  // Find instance, set status back to 'incomplete'
  // Remove completion data (photo, timestamp)
  // Remove from approval queue if pending
}
```

#### Where This Applies

This should work on:
- Monthly calendar → DayDetailPanel (tapping a chore for a specific day)
- Weekly calendar → chore cards (already have tap → detail, add long-press or change tap to action sheet)

**Recommendation:** Keep weekly calendar tap → detail (quick navigation). Add the action sheet only to the monthly DayDetailPanel circles where the "assign users" context makes sense. Bryson specifically said "assign users page" which is the calendar day view.

---

### #22: Calendar Date Picker for Select Fields

**Bryson's ask:** "Some places where you select a date should use a calendar selection UI instead of a wheel picker. Specifically: Reward Scheduling Page, One Time Chore Creation, Chore Request UI (when added), and anywhere else where it makes sense to see the day of week."

**Current:** All date inputs use `DateWheelPicker` (display="spinner").

**Change:** For certain date fields, use a calendar-style picker so users can see the day of the week.

#### Which Fields Change to Calendar

1. **One-time chore creation — due date** (`create.tsx`, the date field for one-time chores)
2. **One-time chore edit — due date** (`edit/[id].tsx`)
3. **Reward scheduling — scheduled date** (`rewards/[id].tsx` or redemption screen)

#### Which Fields KEEP Wheel Picker

- **Birthday** on profile creation → wheel picker (long date range, no need to see day of week)
- **Complete By Time** (time fields) → wheel picker (time, not date)
- **Any time-only input** → wheel picker

#### Calendar Picker Component

Create a reusable `CalendarDatePicker` component (or use the existing `DateTimePicker` with `display="default"` or `display="inline"` which shows a calendar on iOS).

**Option A (simplest):** Use `@react-native-community/datetimepicker` with `display="default"` on iOS (shows calendar) or `display="calendar"` on Android.

**Option B (custom):** Build a simple calendar month grid component:
```
┌──────────────────────────────────┐
│  ←    April 2026    →           │
│──────────────────────────────────│
│  Sun Mon Tue Wed Thu Fri Sat    │
│                  1   2   3   4  │
│   5   6   7   8   9  10  11    │
│  12  13  14  15  16  17  18    │
│  19  20  21  22  23  24  25    │
│  26  27  28  29  30            │
└──────────────────────────────────┘
```
- Tap a day to select it
- Left/right arrows to navigate months
- Today highlighted (Colors.primary outline)
- Selected day: Colors.primary filled circle
- Shows day of week headers (the whole point)

**Go with Option A first** — use the native DateTimePicker with `display="default"` which gives a calendar on iOS and Android. If the native calendar isn't good enough, fall back to Option B.

**Actually, better approach:** Create a `CalendarDatePicker` wrapper that:
- On iOS: uses `display="inline"` (shows a full inline calendar)
- On Android: uses `display="default"` (shows the native calendar dialog)
- Same props as DateWheelPicker (value, onChange, label, minimumDate, maximumDate)

#### Integration

**One-time chore creation (`create.tsx`):**
```typescript
// BEFORE: <DateWheelPicker label="Due Date" mode="date" ... />
// AFTER:  <CalendarDatePicker label="Due Date" ... />
```

**One-time chore edit (`edit/[id].tsx`):**
Same swap — DateWheelPicker → CalendarDatePicker for the due date field.

**Reward scheduling (redemption screen):**
```typescript
// BEFORE: <DateWheelPicker label="Schedule For" mode="date" ... />
// AFTER:  <CalendarDatePicker label="Schedule For" ... />
```

**Keep the TIME picker as wheel** — only the DATE part changes to calendar. If a field has both date and time, use CalendarDatePicker for date + DateWheelPicker for time.

---

## 3. Claude Code Prompt

```
Sprint DI-3: Assign Tap Actions + Calendar Date Picker

Context: HouseHeld family chore app. All sprints complete through DI-QF.
ALL MOCK DATA. Use ONLY existing design tokens from src/constants/ —
no new hex values. SafeAreaView from 'react-native-safe-area-context'.
StatusBar barStyle="dark-content".

Apply these 2 changes:

--- #7: ASSIGN PAGE TAP CIRCLE ACTIONS ---

On the monthly calendar DayDetailPanel (where chores for a specific
day are listed), tapping a chore should open an action sheet / popup
with options based on the chore's current status:

INCOMPLETE / OVERDUE chore:
- "View Chore Details" → navigate to chore detail
- "Mark as Complete" → call completeChore with instance ID
  (respect admin auto-approve logic from CR3/BF1)

PENDING (awaiting approval) chore:
- "View Chore Details" → navigate to detail
- "Mark as Incomplete" → reset status back to incomplete

COMPLETED / APPROVED chore:
- "View Chore Details" → navigate to detail
- "Mark as Incomplete" → reset status back to incomplete

REJECTED chore:
- "View Chore Details" → navigate to detail
- "Mark as Complete" → same as incomplete flow (redo)

All action sheets include "Cancel" to dismiss.

Circle status indicators on the day detail:
- Incomplete: empty circle (Colors.border)
- Overdue: red dot (Colors.error)
- Pending: blue dot (Colors.info)
- Complete/Approved: green dot (Colors.success)
- Rejected: yellow dot (Colors.warning)

Implementation: Use a Modal with options list (cross-platform).
Do NOT use ActionSheetIOS (iOS-only).

Add markIncomplete action to choreStore if it doesn't exist:
- Sets instance status back to 'incomplete'
- Removes completion data
- Removes from approval queue if pending

Apply to monthly calendar DayDetailPanel. Keep weekly calendar
tap → detail as-is (action sheet would be overkill for weekly).

--- #22: CALENDAR DATE PICKER ---

Create a CalendarDatePicker component that shows a calendar-style
date input (so users can see day of week) instead of wheel picker.

Component: src/components/ui/CalendarDatePicker.tsx
Props: same as DateWheelPicker (value, onChange, label, minimumDate,
maximumDate, optional style)

Implementation: Use @react-native-community/datetimepicker with:
- iOS: display="inline" (shows full calendar inline)
- Android: display="default" (native calendar dialog)
- Wrapped in same container style as DateWheelPicker for consistency

Swap DateWheelPicker → CalendarDatePicker on these DATE fields:
1. One-time chore creation: due date (create.tsx)
2. One-time chore edit: due date (edit/[id].tsx)
3. Reward scheduling: scheduled date (rewards/[id].tsx or
   redemption screen)

KEEP DateWheelPicker (wheel/spinner) for:
- All TIME fields (Complete By Time, etc.)
- Birthday on profile creation
- Any time-only inputs

If a field has both date + time: CalendarDatePicker for the date,
DateWheelPicker for the time.

--- VERIFICATION ---

After all changes:
- TypeScript: 0 errors
- No new hardcoded hex colors
- DayDetailPanel: tap chore → action sheet with status-appropriate options
- Action sheet: View Details navigates, Mark Complete works, Mark Incomplete works
- Circle indicators: colored by status (empty/red/blue/green/yellow)
- CalendarDatePicker component exists
- One-time chore due date: shows calendar picker (not wheel)
- Reward scheduling date: shows calendar picker (not wheel)
- Time fields: still use wheel picker (unchanged)
- Birthday: still uses wheel picker (unchanged)
- All DI-QF + DI-2 + DI-1 + prior changes still work
```

---

## 4. Sprint DI-3 Completion Checklist

### #7: Assign Tap Circle Actions

**Action Sheet:**
- [ ] Tapping chore on DayDetailPanel opens a modal/action sheet
- [ ] Modal shows chore name + emoji at top
- [ ] Incomplete chore: "View Chore Details" + "Mark as Complete" options
- [ ] Overdue chore: "View Chore Details" + "Mark as Complete" options
- [ ] Pending chore: "View Chore Details" + "Mark as Incomplete" options
- [ ] Completed chore: "View Chore Details" + "Mark as Incomplete" options
- [ ] Rejected chore: "View Chore Details" + "Mark as Complete" (redo)
- [ ] "Cancel" dismisses the action sheet
- [ ] Cross-platform (Modal, not ActionSheetIOS)

**Action Behaviors:**
- [ ] "View Chore Details" → navigates to chore detail screen
- [ ] "Mark as Complete" → calls completeChore, updates status
- [ ] "Mark as Complete" by admin → auto-approve logic applies
- [ ] "Mark as Incomplete" → resets status to incomplete
- [ ] "Mark as Incomplete" → removes from approval queue if pending
- [ ] markIncomplete action exists in choreStore (or equivalent)

**Circle Indicators:**
- [ ] Incomplete: empty circle or neutral color (Colors.border)
- [ ] Overdue: red indicator (Colors.error)
- [ ] Pending: blue indicator (Colors.info)
- [ ] Complete/Approved: green indicator (Colors.success)
- [ ] Rejected: yellow indicator (Colors.warning)

**Scope:**
- [ ] Monthly DayDetailPanel: action sheet works
- [ ] Weekly calendar: keeps existing tap → detail (no action sheet)

### #22: Calendar Date Picker

**Component:**
- [ ] CalendarDatePicker.tsx exists in src/components/ui/
- [ ] Accepts props: value, onChange, label, minimumDate, maximumDate
- [ ] iOS: shows inline calendar (display="inline")
- [ ] Android: shows calendar dialog (display="default")
- [ ] Styled consistently with DateWheelPicker wrapper

**Swapped Fields:**
- [ ] One-time chore creation due date: uses CalendarDatePicker (not wheel)
- [ ] One-time chore edit due date: uses CalendarDatePicker
- [ ] Reward scheduling date: uses CalendarDatePicker

**Kept as Wheel:**
- [ ] Complete By Time (all time fields): still DateWheelPicker
- [ ] Birthday on profile creation: still DateWheelPicker
- [ ] Any time-only inputs: still DateWheelPicker

**Date + Time Split:**
- [ ] If field has date AND time: calendar for date, wheel for time

### Cross-Cutting
- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values
- [ ] SafeAreaView + StatusBar on touched screens
- [ ] DI-QF + DI-2 + DI-1 + BF1 + CR1-CR5 + P1-P4 all intact
- [ ] Core flow: monthly calendar → tap chore → action sheet → mark complete → status updates
