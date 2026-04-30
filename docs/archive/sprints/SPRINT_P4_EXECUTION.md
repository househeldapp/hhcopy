# Sprint P4: Calendar + Navigation + Notifications — Execution Document

**Sprint:** P4 (Phase 2, Sprint 4 of 4 — FINAL)
**Duration:** ~2-3 days
**Scope:** 5 items — simplify calendar to monthly + chart only, add calendar user filtering, replace date/time inputs with wheel pickers app-wide, profile page section linking, notification tap-to-navigate
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** Phase 1 (M1–M4) + Sprints P1 + P2 + P3 complete

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors, spacing, typography, or shadow definitions.

### Relevant Tokens for This Sprint

```
Calendar active day       → Colors.primary (#2563EB)
Calendar today highlight  → Colors.accent (#eb2563)
Filter chip active        → Colors.primary (#2563EB) bg + Colors.white text
Filter chip inactive      → Colors.surfaceSecondary (#F1F5F9) bg + Colors.textSecondary text
Wheel picker text         → Colors.textPrimary (#0F172A)
Link/tappable sections    → Colors.primary (#2563EB) for chevron/arrow indicators
Notification navigate     → Colors.primary (#2563EB) for tap highlight
```

---

## 2. Item Specifications

### L1: Simplify Calendar (Monthly + Chart Only)

**Files:** Calendar screen (`app/(app)/calendar/index.tsx`), calendar-related components

**Current state:** The calendar has a view toggle: Month | Week | Day | Chart. Bryson's feedback: "Other than the monthly schedule, it is impossible to read the names of each chore in the given view; making them useless."

**Change:** Remove Week and Day views entirely. Keep only **Monthly** and **Chart**.

**Steps:**

1. **Remove Week and Day from the view toggle:**
   - Find the view mode toggle (segmented control or tab bar)
   - Remove "Week" and "Day" options
   - Keep only "Month" and "Chart"
   - Update the toggle to be a simple two-option switch or keep the segmented control with 2 items

2. **Remove Week view component/code:**
   - Find the weekly calendar view component
   - Remove the component file or the rendering branch
   - Remove any week-specific logic (week calculation, week navigation, etc.)
   - Keep the import/file if other things depend on it, but remove the render path

3. **Remove Day view component/code:**
   - Same as above for the daily view
   - Remove component/render branch
   - Remove day-specific logic

4. **Monthly view improvements:**
   - The monthly view stays as-is, with one addition from M6 (user filtering)
   - Ensure month navigation (prev/next month arrows) still works
   - Ensure chore dots/indicators on calendar days still render

5. **Chart view:**
   - Chart (Gantt/forecast) stays as-is
   - Chart still admin-only (from P1's S4 work)
   - Back navigation from Chart goes to calendar (from P1's S3)

6. **Default view:** Monthly is the default when opening the calendar

7. **Navigation cleanup:**
   - If any deep links or navigation references point to week/day views, update them to default to monthly
   - The Home Dashboard calendar shortcut should navigate to the monthly view

---

### M6: Calendar User Filtering

**Files:** Calendar screen (`app/(app)/calendar/index.tsx`), monthly calendar component

**Context:** P1 already removed the non-functional "Group By" controls (S4). Bryson wants user-based filtering instead: "I would also like to be able to filter the monthly chore list by user so that people can select 1 or more users to see chores for."

**Change:** Add a user filter above the monthly calendar view.

**UI:**

**Filter bar (horizontal scroll of profile chips):**
- Position: below the Month/Chart toggle, above the calendar grid
- Horizontal scrollable row of profile avatar chips
- Each chip: small circular avatar (24-28px) + first name
- **"All" chip** at the start (default selected)
- Tapping a chip selects/deselects it (multi-select)
- Active chip: `Colors.primary` background, `Colors.white` text, avatar with primary border
- Inactive chip: `Colors.surfaceSecondary` background, `Colors.textSecondary` text
- "All" selected = show all users' chores (default)
- Specific users selected = only show chores assigned to those users

**Filter logic:**
```typescript
// If "All" is selected or no specific users selected → show all chores
// If specific users selected → filter chores where assignedTo is in selectedUserIds
const filteredChores = selectedUserIds.length === 0 || allSelected
  ? allChores
  : allChores.filter(c => selectedUserIds.includes(c.assignedTo));
```

**Behavior:**
- Selecting "All" deselects all individual users
- Selecting any individual user deselects "All"
- Selecting all individual users = same as "All" (auto-switch to "All")
- Filter applies to:
  - Monthly calendar day indicators (dots/badges)
  - The day detail view (if tapping a day shows a chore list)
  - Chart view (if applicable — filter the Gantt by selected users)
- Profile data comes from `profileStore.profiles`

**Layout:**
```
[Month]  [Chart]

[All] [👤 Mom] [👤 Dad] [👤 Emma] [👤 Jack]

┌──────────────────────────────┐
│         March 2026           │
│  Mo Tu We Th Fr Sa Su        │
│  ...                         │
└──────────────────────────────┘
```

---

### L3: Date/Time Wheel Pickers

**Files:** Every screen that has date or time input fields across the app

**Current state:** Some date/time inputs use text entry (type in the date). Bryson wants wheel pickers instead.

**Change:** Replace ALL date and time text inputs with native wheel/spinner pickers using `@react-native-community/datetimepicker` (already likely installed as a dependency of Expo).

**Implementation:**

The component to use: `DateTimePicker` from `@react-native-community/datetimepicker`
- For dates: `mode="date"`, `display="spinner"` (wheel UI)
- For times: `mode="time"`, `display="spinner"` (wheel UI)

**Platform handling:**
- **iOS:** `display="spinner"` renders inline wheel picker. Can be shown inline or in a modal.
- **Android:** `display="spinner"` shows a dialog with spinning wheels. Opens on button press.

**Recommended pattern:**

Create a reusable component or use a consistent pattern:

```typescript
// src/components/ui/DateWheelPicker.tsx
// Props: value (Date), onChange, mode ('date' | 'time'), label (string)
//
// iOS: renders inline spinner below a label
// Android: shows a button with current value → opens spinner dialog on press
```

**Where to find and replace date/time inputs:**

1. **Chore creation** — `complete_by_time` field (time picker)
2. **Chore edit** — `complete_by_time` field (time picker)
3. **Reward creation** — scheduling date/time (if applicable)
4. **Reward redemption** — scheduling date + time pickers
5. **Allowance configuration** — distribution day/date settings
6. **Profile creation** — Date of Birth picker
7. **Profile edit** — Date of Birth picker
8. **Any other screen** with date or time text inputs

**For each location:**
- Find the current text input or date entry
- Replace with DateTimePicker using `display="spinner"`
- The display button/field should show the currently selected value in a readable format:
  - Dates: "March 25, 2026" or "Mar 25, 2026"
  - Times: "3:30 PM" or "15:30"
- Tapping the display → shows the wheel picker (inline on iOS, dialog on Android)

**Important:** Do NOT use `display="default"` (which gives the calendar popup on iOS). Use `display="spinner"` specifically — Bryson asked for wheel entry.

**DOB picker note:** The DOB field may already use a date picker. If it does, ensure it's using `display="spinner"`. If it uses a text input, replace it.

---

### M9: Profile Page Section Linking

**Files:** Profile tab (`app/(app)/profile/index.tsx`)

**Context:** Bryson wants: "Tapping the 'Completed Chores' section should navigate to leaderboards with chores completed for all time. Tapping 'Current Streaks' should navigate to streak tracking. Tapping 'Badges Earned' should navigate to badge collection. Tapping 'Points Earned' should navigate to rewards shop."

**Change:** Make the stats sections on the Profile page tappable, with each navigating to the relevant screen.

**Section → Destination mapping:**

| Section | Navigates To | Route |
|---|---|---|
| Completed Chores | Leaderboard (chores completed, all time) | `app/(app)/profile/leaderboard.tsx` |
| Current Streaks | Streak tracking display | `app/(app)/profile/streaks.tsx` or equivalent |
| Badges Earned | Badge collection | `app/(app)/profile/badges.tsx` |
| Points Earned | Reward shop | `app/(app)/rewards/index.tsx` |

**UI changes:**
- Each stats section/card that currently shows a number becomes tappable
- Wrap in `Pressable` or `TouchableOpacity`
- Add a chevron icon (→) on the right side of each section to indicate it's tappable
- Chevron color: `Colors.textTertiary` (subtle, not distracting)
- On press: navigate to the corresponding screen
- Optional: subtle press feedback (opacity change or background highlight)

**Example layout:**
```
┌──────────────────────────────────────┐
│ 🏆 Completed Chores           45  → │  ← tappable, goes to Leaderboard
├──────────────────────────────────────┤
│ 🔥 Current Streaks             3  → │  ← tappable, goes to Streak tracking
├──────────────────────────────────────┤
│ 🛡️ Badges Earned               8  → │  ← tappable, goes to Badge collection
├──────────────────────────────────────┤
│ 💰 Points Earned             450  → │  ← tappable, goes to Reward shop
└──────────────────────────────────────┘
```

**Leaderboard navigation note:** When navigating from "Completed Chores", ideally the leaderboard should open with the "Completions" sort active (not XP or Level). If the leaderboard supports route params for initial sort, pass `sort=completions`. If not, just navigate to the leaderboard — the user can switch sort themselves.

---

### M10: Notification Tap → Navigate to Source

**Files:** Notification center (`app/(app)/notifications.tsx`), notification item component

**Context:** M4 partially built this — tapping a notification marks it as read. Bryson wants tapping to also navigate to the relevant screen.

**Change:** Each notification type maps to a destination route. Tapping a notification marks it as read AND navigates to the source.

**Notification type → destination mapping:**

| Notification Type | Destination | Route / Action |
|---|---|---|
| `chore_approved` | Chore detail | `/(app)/chores/[id]` using `data.choreInstanceId` |
| `chore_rejected` | Chore detail | `/(app)/chores/[id]` using `data.choreInstanceId` |
| `chore_assigned` | Chore detail | `/(app)/chores/[id]` using `data.choreInstanceId` |
| `chore_pending` | Approvals queue | `/(admin)/approvals` |
| `badge_earned` | Badge collection | `/(app)/profile/badges` |
| `level_up` | Profile stats | `/(app)/profile` |
| `reward_approved` | Redemption history | `/(app)/rewards/history` or rewards tab |
| `reward_denied` | Redemption history | `/(app)/rewards/history` or rewards tab |
| `reward_pending` | Approvals queue | `/(admin)/approvals` |
| `allowance_paid` | Allowance view | `/(admin)/allowance` or profile (for children) |
| `allowance_adjusted` | Allowance view | `/(admin)/allowance` |
| `daily_overview` | Home dashboard | `/(app)/` |
| `custom_alert` | No destination — just mark as read | Stay on notifications |
| `chore_requested` | Chore detail | `/(app)/chores/[id]` using `data.choreInstanceId` |

**Implementation:**

1. **Create a navigation helper:**
```typescript
// In notificationStore or a utility function
function getNotificationRoute(notification: Notification): string | null {
  switch (notification.type) {
    case 'chore_approved':
    case 'chore_rejected':
    case 'chore_assigned':
    case 'chore_requested':
      return notification.data?.choreInstanceId
        ? `/(app)/chores/${notification.data.choreInstanceId}`
        : null;
    case 'chore_pending':
    case 'reward_pending':
      return '/(admin)/approvals';
    case 'badge_earned':
      return '/(app)/profile/badges';
    case 'level_up':
      return '/(app)/profile';
    case 'reward_approved':
    case 'reward_denied':
      return '/(app)/rewards';
    case 'allowance_paid':
    case 'allowance_adjusted':
      return '/(admin)/allowance';
    case 'daily_overview':
      return '/(app)/';
    case 'custom_alert':
    default:
      return null; // No navigation, just mark as read
  }
}
```

2. **Update notification item tap handler:**
   - Current: `onPress → markAsRead(notification.id)`
   - New: `onPress → markAsRead(notification.id) + navigate to route (if route exists)`
   - If route is null (e.g., custom_alert), just mark as read and stay

3. **Admin-gated routes:**
   - If the notification navigates to an admin route (`/(admin)/...`) and the active profile is NOT admin, either:
     - Show a toast "Switch to a parent profile to view this"
     - Or just mark as read without navigating
   - This prevents children from being routed to admin screens

4. **Fallback:** If the specific chore/reward ID doesn't exist in mock data (edge case), navigate to the parent screen (chores list, rewards list) instead of crashing.

---

## 3. Claude Code Prompt

```
Phase 2, Sprint P4: Calendar + Navigation + Notifications (FINAL)

Context: HouseHeld family chore app. Phase 1 (M1-M4) + Sprints P1-P3 complete.
ALL MOCK DATA. Use ONLY existing design tokens from src/constants/ — no new
hex values. SafeAreaView from 'react-native-safe-area-context'. StatusBar
barStyle="dark-content" on all light screens.

Apply these 5 changes:

--- LARGE ITEMS ---

L1. Simplify calendar — Remove Week and Day views entirely. Keep only
    "Month" and "Chart" in the view toggle.

    - Remove Week and Day toggle options from the segmented control
    - Remove or disable the weekly calendar component/render path
    - Remove or disable the daily calendar component/render path
    - Keep Monthly as default view
    - Keep Chart as admin-only view (existing behavior)
    - Month view: keep all existing functionality (navigation, chore
      indicators, day tap)
    - Clean up any navigation references to week/day views
    - Home calendar shortcut → defaults to monthly view

L3. Date/time wheel pickers — Replace ALL date and time text inputs
    app-wide with native wheel/spinner pickers.

    Use DateTimePicker from @react-native-community/datetimepicker
    (or expo equivalent). MUST use display="spinner" (wheel UI),
    NOT display="default" (calendar popup).

    Create a reusable wrapper if helpful:
    src/components/ui/DateWheelPicker.tsx
    Props: value (Date), onChange, mode ('date'|'time'), label

    Platform handling:
    - iOS: inline spinner below label
    - Android: button showing current value → spinner dialog on press

    Display format:
    - Dates: "March 25, 2026" format
    - Times: "3:30 PM" format

    Find and replace ALL date/time text inputs:
    - Chore creation: complete_by_time (time picker)
    - Chore edit: complete_by_time (time picker)
    - Reward creation: scheduling date/time (if exists)
    - Reward redemption: scheduling date + time
    - Allowance config: distribution day settings
    - Profile creation: DOB picker
    - Profile edit: DOB picker
    - Any other date/time input in the app

    Search for: TextInput with date/time, any manual date entry,
    DateTimePicker with display="default", and replace all with
    display="spinner".

--- MEDIUM ITEMS ---

M6. Calendar user filtering — Add a profile filter bar to the calendar:

    Position: below Month/Chart toggle, above calendar grid
    UI: horizontal scrollable row of profile avatar chips
    - "All" chip at start (default selected)
    - Each profile: small avatar (24-28px) + first name
    - Active chip: Colors.primary bg + Colors.white text
    - Inactive chip: Colors.surfaceSecondary bg + Colors.textSecondary text
    - Multi-select: tap to toggle individual users
    - Selecting "All" deselects individuals, selecting individual
      deselects "All"

    Filter logic:
    - "All" or none selected → show all chores
    - Specific users → filter chores where assignedTo in selectedIds
    - Apply to: monthly day indicators + day detail list + chart view

    Profile data from profileStore.profiles.

M9. Profile section linking — Make stats sections on Profile tab tappable:

    - "Completed Chores" → navigate to Leaderboard (/(app)/profile/leaderboard)
    - "Current Streaks" → navigate to Streak tracking (/(app)/profile/streaks or similar)
    - "Badges Earned" → navigate to Badge collection (/(app)/profile/badges)
    - "Points Earned" → navigate to Reward shop (/(app)/rewards)

    Each section: wrap in Pressable, add chevron (→) icon on right
    in Colors.textTertiary. Subtle press feedback (opacity).

    If Leaderboard supports initial sort param, navigate with
    sort=completions for "Completed Chores" link.

M10. Notification tap → navigate to source — Tapping a notification
     should mark as read AND navigate to the related screen:

     Type → Destination mapping:
     - chore_approved/rejected/assigned/requested → chore detail using
       data.choreInstanceId (fallback: chores list)
     - chore_pending / reward_pending → /(admin)/approvals
     - badge_earned → /(app)/profile/badges
     - level_up → /(app)/profile
     - reward_approved/denied → /(app)/rewards
     - allowance_paid/adjusted → /(admin)/allowance
     - daily_overview → /(app)/ (home)
     - custom_alert → no navigation, just mark as read

     Create a getNotificationRoute(notification) helper function.

     Admin-gated routes: if destination is /(admin)/... and active
     profile is NOT admin, show toast "Switch to a parent profile
     to view this" and don't navigate.

     Fallback: if specific ID doesn't exist, navigate to parent
     screen (chores list, rewards list) instead of crashing.

--- VERIFICATION ---

After all changes:
- TypeScript: 0 errors
- No new hardcoded hex colors
- Calendar: only Month and Chart views (no Week, no Day)
- Calendar: user filter chips work, filter applies to calendar content
- All date/time inputs use wheel/spinner pickers (display="spinner")
- Profile sections: tap → navigates to correct screen
- Notifications: tap → marks read + navigates to source
- All P1-P3 changes still work
```

---

## 4. Sprint P4 Completion Checklist

### L1: Simplified Calendar

**View toggle:**
- [ ] Calendar view toggle has ONLY two options: "Month" and "Chart"
- [ ] No "Week" option exists in the toggle
- [ ] No "Day" option exists in the toggle
- [ ] Default view when opening calendar is Monthly

**Week/Day removal:**
- [ ] Weekly calendar component does NOT render (removed or disabled)
- [ ] Daily calendar component does NOT render (removed or disabled)
- [ ] No navigation path leads to a week or day view
- [ ] Search for "week" / "day" in calendar view mode code — no active render paths

**Monthly view:**
- [ ] Monthly calendar renders correctly
- [ ] Month navigation (prev/next) works
- [ ] Chore indicators on calendar days still display
- [ ] Tapping a day shows chores for that day (if that feature exists)

**Chart view:**
- [ ] Chart view still accessible via toggle
- [ ] Chart is admin-only (not visible for child profiles)
- [ ] Back from Chart goes to calendar (not home)

**Navigation:**
- [ ] Home dashboard calendar shortcut → opens monthly view
- [ ] No deep links or references to week/day views remain active

### M6: Calendar User Filtering

**UI:**
- [ ] Profile filter bar visible below Month/Chart toggle
- [ ] "All" chip present at the start of the row
- [ ] Each household profile has a chip (avatar + first name)
- [ ] Chips are horizontally scrollable
- [ ] Active chip: Colors.primary background + Colors.white text
- [ ] Inactive chip: Colors.surfaceSecondary background + Colors.textSecondary text

**Selection behavior:**
- [ ] "All" is selected by default
- [ ] Tapping an individual profile selects it and deselects "All"
- [ ] Tapping "All" deselects all individual selections
- [ ] Multiple individual profiles can be selected simultaneously
- [ ] Selecting all individuals auto-switches to "All" (or equivalent)

**Filtering:**
- [ ] With "All" selected: all chores shown on calendar
- [ ] With specific user(s) selected: only their chores shown
- [ ] Filter applies to monthly calendar day indicators
- [ ] Filter applies to day detail chore list (if applicable)
- [ ] Filter applies to Chart view (if applicable)

### L3: Date/Time Wheel Pickers

**Component:**
- [ ] DateTimePicker uses `display="spinner"` (NOT "default" or "calendar")
- [ ] Reusable wrapper component exists (or consistent pattern used)
- [ ] iOS: inline spinner renders correctly
- [ ] Android: button → spinner dialog on press

**Screens updated:**
- [ ] Chore creation: complete_by_time is a time wheel picker
- [ ] Chore edit: complete_by_time is a time wheel picker
- [ ] Profile creation: DOB is a date wheel picker
- [ ] Profile edit: DOB is a date wheel picker
- [ ] Reward redemption: scheduling date is a wheel picker (if date input exists)
- [ ] Reward redemption: scheduling time is a wheel picker (if time input exists)
- [ ] Allowance config: any date/day inputs use wheel pickers
- [ ] Any other date/time input → verified as wheel picker

**No text inputs for dates/times:**
- [ ] Search for TextInput with date/time placeholder text — should be ZERO active instances for date/time entry
- [ ] No manual keyboard date entry anywhere in the app

**Display format:**
- [ ] Date displays: readable format ("March 25, 2026" or similar)
- [ ] Time displays: readable format ("3:30 PM" or similar)

### M9: Profile Section Linking

**Tappable sections:**
- [ ] "Completed Chores" section is wrapped in Pressable/TouchableOpacity
- [ ] Tapping "Completed Chores" → navigates to Leaderboard
- [ ] "Current Streaks" section is tappable
- [ ] Tapping "Current Streaks" → navigates to Streak tracking
- [ ] "Badges Earned" section is tappable
- [ ] Tapping "Badges Earned" → navigates to Badge collection
- [ ] "Points Earned" section is tappable
- [ ] Tapping "Points Earned" → navigates to Reward shop

**UI indicators:**
- [ ] Each tappable section has a chevron (→) icon on the right
- [ ] Chevron color: Colors.textTertiary or similar subtle color
- [ ] Press feedback: opacity change or background highlight on tap

### M10: Notification Tap → Navigate

**Navigation helper:**
- [ ] getNotificationRoute() function exists (or equivalent routing logic)
- [ ] Function handles all notification types listed in spec

**Type → destination verification:**
- [ ] chore_approved → chore detail (or chores list fallback)
- [ ] chore_rejected → chore detail (or chores list fallback)
- [ ] chore_assigned → chore detail (or chores list fallback)
- [ ] chore_requested → chore detail (or chores list fallback)
- [ ] chore_pending → approvals queue
- [ ] badge_earned → badge collection
- [ ] level_up → profile stats
- [ ] reward_approved → rewards tab
- [ ] reward_denied → rewards tab
- [ ] reward_pending → approvals queue
- [ ] allowance_paid → allowance view
- [ ] daily_overview → home dashboard
- [ ] custom_alert → no navigation (just mark as read, stay on notifications)

**Mark as read:**
- [ ] Tapping any notification still marks it as read (blue dot removed)
- [ ] Navigation happens AFTER marking as read

**Admin gating:**
- [ ] If notification destination is admin route AND active profile is child → toast shown, no navigation
- [ ] Admin profiles can navigate to admin routes from notifications

**Fallback:**
- [ ] If specific chore/reward ID not found → navigates to parent list screen (not crash)

### Cross-Cutting

- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values — all colors use Colors.xxx
- [ ] SafeAreaView from 'react-native-safe-area-context' on any new/touched screens
- [ ] StatusBar barStyle="dark-content" on any new/touched screens
- [ ] P1 changes still work (spot check: flame streak, approvals badge, switch user, camera only)
- [ ] P2 changes still work (spot check: chore states, checklist reorder, custom room)
- [ ] P3 changes still work (spot check: tap-to-type points, search bar, payment dates)
- [ ] M1-M4 core flows still work (login, chore CRUD, rewards, notifications, subscription)
- [ ] Works on both iOS and Android simulators
