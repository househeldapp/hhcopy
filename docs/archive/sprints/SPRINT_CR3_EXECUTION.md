# Sprint CR3: Chore System + Parents on Chores — Execution Document

**Sprint:** CR3 (Change Requests, Sprint 3 of 5)
**Duration:** ~3-4 days
**Scope:** Parents as chore participants with auto-approval and XP earning, monthly scheduling fix (ordinal + day-of-week), chore assignee drag-to-reorder, chore chart readability improvements
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** Phase 1 (M1–M4) + Phase 2 (P1–P4) + Sprints CR1 + CR2 complete

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors.

### Relevant Tokens

```
Ordinal/day chip active   → Colors.primary (#2563EB) bg + Colors.white text
Ordinal/day chip inactive → Colors.surfaceSecondary (#F1F5F9) bg + Colors.textSecondary text
Rotation reset warning    → Colors.warning (#f59e0b)
Auto-approved badge       → Colors.success (#22c55e)
Chart chore name text     → Colors.textPrimary (#0F172A)
Chart effort dots         → Colors.textTertiary (#94A3B8)
Reorder arrows            → Colors.textTertiary (#94A3B8)
```

---

## 2. Item Specifications

### L3: Parents Assigned to Chores + Leveling Up

#### 2.1 Assignee Selector Includes Parents

- Currently filters to `role === 'member'` only
- Change to include ALL profiles (admin + member)
- Applies to: chore creation assignment, chore edit assignment, reassignment

#### 2.2 Parent Auto-Approval

In choreStore `completeChore`:
```typescript
const isAdmin = activeProfile.role === 'admin';
if (isAdmin) {
  instance.status = 'approved'; // skip awaiting_approval
  awardXP(instance);            // immediate
  // Do NOT create approval notification
} else if (requiresApproval) {
  instance.status = 'awaiting_approval';
} else {
  instance.status = 'approved';
  awardXP(instance);
}
```

#### 2.3 Parents Earn XP

- Completing chores: same effort-based formula as children
- Approving chores: +5 XP to the approving admin
- Rejecting chores: +2 XP to the rejecting admin
- No role filter on XP award logic

#### 2.4 Leaderboard Includes Parents

- Remove any role filter excluding admin profiles
- Parents ranked alongside children

#### 2.5 Mock Data Updates

- Add 2-3 chore instances assigned to Mom/Dad
- Mom: ~200 XP, Level 2. Dad: ~100 XP, Level 1
- At least 1 parent chore in 'approved' status (auto-approved)

---

### M1: Monthly Scheduling Fix

Replace day-of-month grid (1-28 checkboxes) with ordinal + day-of-week:

**UI:**
```
Week of month:  [1st] [2nd] [3rd] [4th]     ← single select
Day of week:    [Mon] [Tue] [Wed] [Thu] [Fri] [Sat] [Sun]  ← single select
Preview: "First Monday of every month"
```

**Data:** `monthly_rules: { ordinal: number (1-4), day_of_week: number (0-6) }`
Replace `recurrence_days: number[]` for monthly chores.

Remove MonthlyDayPicker component. Update mock monthly chores. Update calendar forecasting.

Weekly and bi-weekly: leave as-is.

---

### M4: Chore Assignee Drag-to-Reorder

Up/down arrow buttons (same pattern as checklist reordering from P2):

```
[1] 👤 Emma    [↑] [↓] [✕]
[2] 👤 Jack    [↑] [↓] [✕]
[3] 👤 Mom     [↑] [↓] [✕]
```

Edit screen only: reorder triggers alert "Reordering assignees will reset the rotation order. Are you sure?" Cancel/Continue.

---

### M7: Chore Chart Readability

1. Chore names fill horizontal space
2. Names sticky (pinned left when scrolling dates)
3. Effort dots far-right of name column
4. Tap chore name → navigate to chore detail

---

## 3. Claude Code Prompt

```
Change Requests, Sprint CR3: Chore System + Parents on Chores

Context: HouseHeld family chore app. Phase 1 + Phase 2 + CR1 + CR2 complete.
ALL MOCK DATA. Use ONLY existing design tokens from src/constants/ — no new
hex values. SafeAreaView from 'react-native-safe-area-context'. StatusBar
barStyle="dark-content" on all light screens.

Apply these 4 changes:

--- LARGE ITEM ---

L3. Parents assigned to chores + leveling up.

a) Assignee selector includes ALL profiles (admin + member):
   - Find every place that filters assignees to role === 'member'
     and change to include ALL profiles
   - Chore creation, chore edit, reassignment — all must show parents

b) Parent-completed chores auto-approved:
   - In choreStore completeChore: if active profile role === 'admin'
     → set status directly to 'approved' (skip awaiting_approval)
   - Award XP immediately on auto-approval
   - Do NOT create approval notification for parent self-completions

c) Parents earn XP from completing chores:
   - Same effort-based XP formula as children
   - XP goes to parent's profile, updates their level
   - No role filter on XP award logic

d) Parents earn XP from approving/rejecting:
   - approveChore action: award 5 XP to the approving admin profile
   - rejectChore action: award 2 XP to the rejecting admin profile
   - Create XP notification for the admin: "+5 XP for reviewing chores"

e) Leaderboard includes parents:
   - Remove any role filter that excludes admin profiles from leaderboard
   - Parents ranked alongside children by XP/level/completions

f) Mock data updates:
   - Add 2-3 chore instances assigned to parent profiles (Mom, Dad)
   - Give Mom some XP (e.g., 200 XP, Level 2) and Dad some XP
     (e.g., 100 XP, Level 1) in mock profile data
   - Add a mock chore assigned to Mom in 'approved' status
     (auto-approved)

--- MEDIUM ITEMS ---

M1. Monthly scheduling fix — Replace day-of-month grid (1-28 checkboxes)
    with ordinal + day-of-week selector:

    New UI:
    - "Week of month:" — segmented/chip group: 1st, 2nd, 3rd, 4th
      (single select)
    - "Day of week:" — chip group: Mon-Sun (single select)
    - Preview text: "First Monday of every month" (auto-generated)

    Active chip: Colors.primary bg + Colors.white text
    Inactive chip: Colors.surfaceSecondary bg + Colors.textSecondary text

    Data model: monthly chores store { ordinal: number (1-4),
    day_of_week: number (0-6, Mon=0) } instead of recurrence_days array.

    Remove the MonthlyDayPicker / day-of-month grid component.
    Update any mock monthly chores to use the new format.
    Update calendar forecasting to calculate from ordinal + day_of_week.

    Weekly and bi-weekly: leave as-is unless currently broken.

M4. Chore assignee drag-to-reorder — Use UP/DOWN arrow buttons (same
    pattern as checklist reordering from P2, NOT a drag library):

    Each assignee row: [#] [avatar+name] [↑] [↓] [✕]
    - ↑ swaps with item above, ↓ swaps with item below
    - First item: no ↑. Last item: no ↓.
    - ✕ removes assignee
    - Numbers auto-update after reorder

    On EDIT screen only (not create): if user reorders assignees for
    a chore with active instances → show alert: "Reordering assignees
    will reset the rotation order. Are you sure?" with Cancel/Continue.

    On create screen: no warning needed.

M7. Chore Chart readability —
    a) Chore names fill the horizontal space in their row. Remove/minimize
       elements competing for space.
    b) Chore names sticky (pinned left column when scrolling dates
       horizontally). Verify this works.
    c) Move effort dots to far-right of the name column, not next to
       the name text.
    d) Make chore names tappable → navigate to chore detail screen
       (/(app)/chores/[choreId] or equivalent). Use router.push.

--- VERIFICATION ---

After all changes:
- TypeScript: 0 errors
- No new hardcoded hex colors
- Assignee selector shows ALL profiles (parents + children)
- Parent completes chore → auto-approved (no awaiting_approval)
- Parent approves child chore → parent gets +5 XP
- Leaderboard shows parents alongside children
- Monthly scheduling: ordinal + day-of-week (no 1-28 grid)
- Assignee reorder: up/down buttons work
- Edit chore reorder: rotation reset warning shows
- Chart: names fill space, sticky, effort far-right, tappable
- All CR1 + CR2 + P1-P4 changes still work
```

---

## 4. Sprint CR3 Completion Checklist

### L3: Parents on Chores

**Assignee Selector:**
- [ ] Chore creation: shows ALL profiles (Mom, Dad, Emma, Jack)
- [ ] Chore edit: shows ALL profiles
- [ ] No `role === 'member'` filter on assignee selection

**Auto-Approval:**
- [ ] Parent completes chore → 'approved' directly (not 'awaiting_approval')
- [ ] XP awarded immediately on parent auto-approval
- [ ] No approval notification for parent self-completion
- [ ] Child with points > 0 → still 'awaiting_approval' (unchanged)

**Parent XP:**
- [ ] Parent completes chore → earns effort-based XP
- [ ] Admin approves chore → admin earns +5 XP
- [ ] Admin rejects chore → admin earns +2 XP

**Leaderboard:**
- [ ] Shows ALL profiles (parents + children)
- [ ] Sort options work with parents included

**Mock Data:**
- [ ] Chore instances assigned to parents
- [ ] Mom: XP > 0, Level > 1
- [ ] Dad: XP > 0

### M1: Monthly Scheduling
- [ ] No day-of-month grid — GONE
- [ ] Ordinal: 1st/2nd/3rd/4th (single select)
- [ ] Day-of-week: Mon-Sun (single select)
- [ ] Preview text generates correctly
- [ ] Data stores ordinal + day_of_week
- [ ] Weekly/bi-weekly still work

### M4: Assignee Reorder
- [ ] ↑↓✕ buttons on each assignee row
- [ ] Swap works, numbers update
- [ ] Edit screen: rotation reset warning on reorder
- [ ] Create screen: no warning

### M7: Chore Chart
- [ ] Names fill horizontal space
- [ ] Names sticky when scrolling
- [ ] Effort dots far-right
- [ ] Names tappable → chore detail

### Cross-Cutting
- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values
- [ ] CR1: emoji icons, 4 tabs, tab bar hiding
- [ ] CR2: PIN login, master override, lock icons
- [ ] P1-P4: PointStepper, chore states, wheel pickers
- [ ] Works on iOS and Android simulators
