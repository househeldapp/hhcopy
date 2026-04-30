# Sprint BF1: Bryson Feedback Round 2 — Execution Document

**Sprint:** BF1 (Bryson Feedback, single sprint)
**Duration:** ~2 days
**Scope:** 6 quick fixes + 4 medium changes from Bryson's second review
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** Phase 1 (M1–M4) + Phase 2 (P1–P4) + Change Requests (CR1–CR5) complete

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors.

### Relevant Tokens for This Sprint

```
Today circle (calendar)    → Colors.primary (#2563EB)
Selected day circle        → Colors.primaryDark (#0e3b9c) or different treatment
Today + selected overlap   → Colors.primary ring + Colors.primaryDark fill (or vice versa)
Applied assignee bg        → Colors.primary (#2563EB) with opacity or solid
Unapplied assignee bg      → Colors.surfaceSecondary (#F1F5F9) with dashed border
Removed assignee           → Colors.error (#ef4444) faded / strikethrough
Approvals long button      → Colors.primary (#2563EB) bg + Colors.white text
XP text in recap           → Colors.badgeEpic (#8b5cf6) or Colors.primary
Points text in recap       → Colors.secondary (#ebad25)
```

---

## 2. Item Specifications

### Q1: Chore Preset Default Icons

**File:** `src/mocks/choreTemplates.ts` (or wherever suggested chores live)

Every suggested chore template must have a default `icon` emoji. When a user selects a preset from "Suggested Chores" on the create screen, the icon should auto-populate.

**Verify/add these mappings:**

| Preset | Icon |
|--------|------|
| Brush Teeth | 🪥 |
| Wash Face | 🧴 |
| Shower | 🚿 |
| Do Makeup | 💄 |
| Brush Hair | 💇 |
| Do Homework | 📚 |
| Clean Kitchen | 🍽️ |
| Make Bed | 🛏️ |
| Take Out Trash | 🗑️ |
| Vacuum Living Room | 🧹 |
| Do Dishes | 🍽️ |
| Mop Floors | 🧹 |
| Feed Pet | 🐾 |
| Set Table | 🍽️ |
| Tidy Room | 🧹 |
| Water Plants | 🌱 |
| Fold Laundry | 👕 |

If any preset is missing an icon, add one. Every single preset should have a non-null icon.

**On create screen:** When selecting a suggested chore, the `icon` field should be set from the template. Verify the template selection handler copies the icon.

---

### Q2: Decouple Effort from Points

**Files:** Chore create screen (`create.tsx`), chore edit screen (`edit/[id].tsx`)

**Current behavior (suspected):** Selecting effort level (Easy/Medium/Hard) may auto-adjust the rewardPoints value.

**New behavior:** Effort and points are completely independent.
- Selecting Easy/Medium/Hard does NOT change the point stepper value
- Points default to 0 and only change when parent manually adjusts the stepper
- Effort is purely informational (affects XP calculations potentially, but not the point reward)

**Find and remove:** Any code in the effort selector's onChange that calls `setRewardPoints`, `setPoints`, or modifies the point value. Search for:
```
effort.*setReward
effort.*setPoint
difficulty.*setReward
difficulty.*setPoint
```

If no linking exists, this is already correct — just verify and report.

---

### Q3: Yesterday's Recap — XP + Points

**File:** Home dashboard (`app/(app)/index.tsx`), Yesterday's Recap section

**Current:** Recap shows completed chores with basic info.

**Change:** Each recap item should show BOTH XP earned and points earned:

Format options (pick whichever fits the existing layout):
- "Brush Teeth ✓ — +10 XP, 5 pts"
- Or subtitle line: "+10 XP · 5 pts"

**Rules:**
- If chore awards 0 points: just show XP → "+10 XP"
- If chore awards points: show both → "+10 XP, 5 pts"
- XP comes from effort-based calculation
- Points come from chore.rewardPoints

**Color coding (optional but nice):**
- XP in Colors.primary or Colors.badgeEpic (purple)
- Points in Colors.secondary (gold)

---

### Q4: Yesterday's Recap — Assignee Name

**File:** Same recap section

**Current:** "Brush Teeth — Completed" or similar

**Change:** Include the assigned user's name:
- "Brush Teeth - Bryson"
- Or: "Brush Teeth — Bryson ✓"

The name comes from the chore instance's `assignedTo` profile ID → look up profile name.

This is especially useful for admin profiles viewing the recap — they can see which child completed which chore.

---

### Q5: Monthly Calendar Day Indicators

**File:** CalendarMonth component (or CalendarDay)

**Issue:** The monthly calendar grid may not distinctly indicate both today AND the selected day.

**Requirements:**
- **Today:** has a visible indicator (e.g., colored circle behind the date number, Colors.primary)
- **Selected day:** has a DIFFERENT indicator (e.g., darker fill, Colors.primaryDark, or outlined ring)
- **When today IS the selected day:** show BOTH indicators combined (e.g., primary background with a ring, or a dot below)
- **Days with chores:** may have a small dot indicator (existing behavior — keep it)

**Check the CalendarMonth/CalendarDay component:**
- Is there an `isToday` prop/check? Does it apply a distinct style?
- Is there an `isSelected` prop/check? Does it apply a different style?
- Are both visually distinguishable when both are true?

If they're using the same style for today and selected, differentiate them.

---

### Q6: Remove Bi-Weekly Week Selector

**Files:** `RecurrenceConfig.tsx`, `SchedulePreview.tsx`, `types/index.ts`, mock data

**Changes:**
1. Remove the Week 1 / Week 2 buttons from bi-weekly UI in RecurrenceConfig
2. Remove `biWeeklyWeek` field from the Chore type (or make it unused)
3. Remove `biWeeklyWeek` from create/edit screen state
4. Update SchedulePreview: bi-weekly preview should just say "Every other [Day]" (no "(Week 1)" suffix)
5. Update any mock chore data that references biWeeklyWeek
6. Bi-weekly now = select day(s) of week + repeats every 2 weeks. That's it.

---

### M1: Parents Mark Children's Chores Complete

**Files:** `choreStore.ts`, chore detail screen (`app/(app)/chores/[id].tsx`), home chore cards

**New rule:** A parent/admin profile can mark ANY family member's chore as complete.

**Flow:**
1. Parent logged in → home shows all family chores (including children's)
2. Parent taps a child's incomplete chore → chore detail opens
3. "Mark Complete" button is ACTIVE (not greyed, even though it's not their chore)
4. Parent taps "Mark Complete"
5. Chore goes directly to `approved` (auto-approve since parent did it)
6. XP + points awarded to the CHILD (the assignee — the person the chore belongs to)
7. +5 XP awarded to the PARENT (reviewer bonus, same as existing CR3 logic)
8. Notification: "[Parent] completed [Chore] for [Child]"

**Restrictions:**
- **Children CANNOT mark each other's chores complete** — only their own
- **Parents can mark their own AND any child's chore complete**
- Check: `activeProfile.role === 'admin'` OR `activeProfile.id === instance.assignedTo`

**Implementation in chore detail screen:**
```typescript
// Current: "Mark Complete" only active if instance.assignedTo === activeProfile.id
// New: also active if activeProfile.role === 'admin'
const canComplete = (
  activeProfile.id === instance.assignedTo ||
  activeProfile.role === 'admin'
) && /* other requirements (checklist, etc.) */;
```

**Implementation in choreStore.completeChore:**
```typescript
// If admin completing someone else's chore:
//   - Status = 'approved' (auto-approve)
//   - Award XP + points to the ASSIGNEE (not the admin)
//   - Award +5 XP to the admin (reviewer bonus)
//   - Create notification for both
```

**On weekly calendar too:** The checkbox quick-complete should follow the same rules — parent can tap checkbox on a child's chore.

---

### M2: Assign Chores — Applied vs Unapplied

**File:** Chore assign screen (`app/(admin)/chores/assign.tsx` or equivalent)

**Issue:** When assigning users to a chore, there's no visual distinction between users who are already assigned (saved) vs newly selected (unsaved changes).

**Visual treatment:**

```
Already Assigned (saved):
┌──────────────────────────────┐
│ ✅ 👤 Emma        [Assigned] │  ← solid fill, checkmark, "Assigned" badge
└──────────────────────────────┘

Newly Selected (unsaved):
┌ - - - - - - - - - - - - - - ┐
│ ☑️ 👤 Jack        [New]      │  ← dashed border, "New" badge in Colors.primary
└ - - - - - - - - - - - - - - ┘

Unselected:
┌──────────────────────────────┐
│ ☐ 👤 Dad                    │  ← normal, unchecked
└──────────────────────────────┘

Removed (was assigned, now unchecked):
┌──────────────────────────────┐
│ ☐ 👤 Mom     [Will Remove]  │  ← faded/strikethrough, warning badge
└──────────────────────────────┘
```

**States:**
- `assigned` (in original assignments, still checked): solid bg, "Assigned" label
- `new` (not in original, newly checked): dashed border or highlight, "New" label
- `removed` (was in original, now unchecked): faded, "Will Remove" or strikethrough
- `unselected` (not in original, not checked): normal empty state

**Implementation:**
- Track `originalAssignees` (loaded from chore data on screen mount)
- Compare current selections against original to determine state per user
- Style each user row based on their state

---

### M3: Skip PIN for Admin Accounts

**Files:** `app/(admin)/_layout.tsx`, `app/(auth)/create-profile.tsx`, profile store

**Three changes:**

#### A) Skip PIN when logged in as admin

In `app/(admin)/_layout.tsx` (the admin PIN gate):

```typescript
// BEFORE: always show PIN modal
// AFTER: check active profile
const activeProfile = profileStore.getActiveProfile();
if (activeProfile?.role === 'admin') {
  // Skip PIN — navigate directly to admin screens
} else {
  // Show PIN modal (child trying to access admin)
}
```

This means:
- Parent taps Settings gear → goes straight to admin home (no PIN)
- Parent taps Approvals shortcut → goes straight to approvals (no PIN)
- Child taps Settings gear → PIN modal appears (existing behavior)

#### B) Parent accounts MUST have PIN

In profile creation (`create-profile.tsx`):
- If role is selected as "Parent" / admin → force PIN setup
- PIN toggle is ON and cannot be turned OFF
- Or: hide the toggle entirely and always show PIN input for parents
- Show message: "Parent accounts require a PIN for profile security"

In profile edit:
- Admin profiles cannot remove their PIN
- "Remove PIN" option hidden or disabled for admin profiles

#### C) Mock data update

Ensure all mock admin profiles have PINs:
- Mom: already has PIN '5678' ✓
- Dad: currently has pin=null → CHANGE to pin='2345', hasPinSet=true

---

### M4: Home Quick Links Redesign

**File:** Home dashboard (`app/(app)/index.tsx`), quick actions section

**Current layout:** Row of buttons (Settings, Calendar, Request — or similar arrangement)

**New layout:**

```
┌──────────┐ ┌──────────┐ ┌──────────┐
│ ⚙️       │ │ 📅       │ │ 📋       │
│ Settings │ │ Calendar │ │ Request  │
└──────────┘ └──────────┘ └──────────┘

┌────────────────────────────────────────┐
│ 🛡️   Approvals   (3)                  │  ← admin only
└────────────────────────────────────────┘
```

**Top row:** 3 equal-width buttons in a row (existing pattern, keep current styling)
- Settings (gear icon)
- Calendar (calendar icon)
- Request Chores (list/clipboard icon)

**Below row:** Full-width Approvals button
- Icon: shield-checkmark or similar
- Text: "Approvals"
- Badge: pending count (number in accent circle)
- Background: Colors.primary or outlined with primary border
- Admin only — hidden for child profiles
- Tap → navigate to approvals queue

**Spacing:** small gap between the row and the long button (8-12px)

---

## 3. Claude Code Prompt

```
Bryson Feedback Sprint BF1: 10 items (6 quick fixes + 4 medium)

Context: HouseHeld family chore app. Phase 1 + Phase 2 + CR1-CR5 complete.
ALL MOCK DATA. Use ONLY existing design tokens from src/constants/ — no new
hex values. SafeAreaView from 'react-native-safe-area-context'. StatusBar
barStyle="dark-content" on all light screens.

Apply these 10 changes:

--- QUICK FIXES ---

Q1. Chore preset default icons — Every suggested chore template in
    choreTemplates.ts must have a default icon emoji. When user selects
    a preset on create screen, the icon auto-populates.
    Mappings: Brush Teeth→🪥, Wash Face→🧴, Shower→🚿, Do Makeup→💄,
    Brush Hair→💇, Do Homework→📚, Clean Kitchen→🍽️, Make Bed→🛏️,
    Take Out Trash→🗑️, Vacuum→🧹, Do Dishes→🍽️, Mop→🧹, Feed Pet→🐾,
    Set Table→🍽️, Tidy Room→🧹, Water Plants→🌱, Fold Laundry→👕
    Add icon to any preset that doesn't have one. Verify the template
    selection handler on create screen copies the icon field.

Q2. Decouple effort from points — Selecting effort level (Easy/Medium/Hard)
    must NOT auto-change rewardPoints. Points stay at 0 (default) and only
    change when parent manually adjusts. Find and remove any code in the
    effort selector onChange that modifies point values. If no linking exists,
    verify and confirm.

Q3. Yesterday's Recap: XP + points — Each recap item should show BOTH
    XP gained AND points earned:
    - "Brush Teeth ✓ — +10 XP, 5 pts" (or similar format)
    - If 0 points: just "+10 XP"
    - XP from effort calculation, points from chore.rewardPoints
    Color: XP in Colors.primary, points in Colors.secondary (optional)

Q4. Yesterday's Recap: assignee name — Add the assignee's name to each
    recap item: "Brush Teeth - Bryson" format. Name from the chore
    instance's assignedTo profile ID → look up name.

Q5. Monthly calendar day indicators — On CalendarMonth:
    - Today: distinct indicator (Colors.primary circle or bg)
    - Selected day: DIFFERENT indicator (Colors.primaryDark or ring)
    - Both at once: combined treatment when today === selected
    - Must be visually distinguishable
    Check CalendarMonth/CalendarDay for isToday and isSelected props.

Q6. Remove bi-weekly week selector — In RecurrenceConfig.tsx:
    - Remove Week 1/Week 2 buttons from bi-weekly UI
    - Remove biWeeklyWeek from Chore type and create/edit state
    - Update SchedulePreview: "Every other [Day]" (no Week number)
    - Update mock data referencing biWeeklyWeek
    Bi-weekly = select day + repeats every 2 weeks. That's it.

--- MEDIUM CHANGES ---

M1. Parents mark children's chores complete.
    Rule: admin profile can mark ANY family member's chore complete.

    Chore detail screen: "Mark Complete" active if:
      activeProfile.id === instance.assignedTo (own chore) OR
      activeProfile.role === 'admin' (parent can complete any)
    AND other requirements met (checklist, etc.)

    In choreStore.completeChore — if admin completing for another user:
    - Status = 'approved' (auto-approve)
    - XP + points awarded to the ASSIGNEE (the child, not the admin)
    - +5 XP to the admin (reviewer bonus)
    - Notification: "[Parent] completed [Chore] for [Child]"

    Children CANNOT mark each other's chores. Only their own.

    Weekly calendar checkbox: same rules apply — parent can tap
    checkbox on a child's chore for quick-complete.

M2. Assign chores: applied vs unapplied distinction.
    On the assign screen, track originalAssignees (loaded from chore).
    Visual states per user:
    - Assigned (in original, still checked): solid bg, "Assigned" label
    - New (not in original, newly checked): dashed border, "New" label
    - Removed (in original, now unchecked): faded, "Will Remove" label
    - Unselected (not in original, not checked): normal empty

    Compare current selections against originalAssignees for state.

M3. Skip PIN for admin accounts.
    a) Admin PIN gate (app/(admin)/_layout.tsx): if active profile role
       is 'admin' → skip PIN modal, navigate directly. Only show PIN
       modal when active profile is NOT admin (child accessing admin).

    b) Parent accounts MUST have PIN: on profile creation, if role is
       admin → force PIN setup (toggle locked ON, or always show PIN
       input). Show "Parent accounts require a PIN" message.
       On profile edit: admin profiles cannot remove their PIN
       ("Remove PIN" hidden/disabled for admins).

    c) Update mock Dad profile: pin = '2345', hasPinSet = true
       (was null before — all admins must have PINs now).

M4. Home quick links redesign.
    Current: row of quick action buttons.
    New: keep 3 buttons in top row (Settings, Calendar, Request),
    add full-width Approvals button BELOW the row.

    Approvals button:
    - Full width, Colors.primary bg + Colors.white text
    - Icon: shield-checkmark (or existing approvals icon)
    - Text: "Approvals"
    - Badge: pending count (accent circle, white number)
    - Admin only — hidden for child profiles
    - Tap → navigate to approvals queue
    - Gap between row and button: 8-12px

--- VERIFICATION ---

After all changes:
- TypeScript: 0 errors
- No new hardcoded hex colors
- All presets have icons, icon auto-populates on select
- Effort change does NOT change points
- Recap: shows XP + points + assignee name
- Monthly calendar: today and selected day visually distinct
- No bi-weekly week selector
- Parent can mark child's chore complete → auto-approve, XP to both
- Assign screen: applied/new/removed visual states
- Admin logged in → no PIN for settings/approvals
- Parent profiles must have PIN (Dad now has PIN)
- Home: 3 buttons + full-width Approvals below
- All CR1-CR5 + P1-P4 changes still work
```

---

## 4. Sprint BF1 Completion Checklist

### Q1: Preset Icons
- [ ] Every chore template in choreTemplates.ts has an icon field (non-null)
- [ ] Brush Teeth → 🪥, Wash Face → 🧴, Shower → 🚿, Do Homework → 📚
- [ ] Selecting a preset on create screen auto-populates the icon field
- [ ] Icon displays on the creation screen after preset selection

### Q2: Effort ≠ Points
- [ ] Change effort to Easy → points stay at current value
- [ ] Change effort to Hard → points stay at current value
- [ ] No setRewardPoints / setPoints call inside effort onChange
- [ ] Points default to 0, independent of effort

### Q3: Recap XP + Points
- [ ] Yesterday's Recap items show XP value ("+X XP")
- [ ] Items with points also show points value ("+X pts" or "X pts")
- [ ] Items with 0 points: only XP shown
- [ ] Both values visible per chore item

### Q4: Recap Assignee Name
- [ ] Each recap item includes assignee name
- [ ] Format: "[Chore] - [Name]" or "[Chore] — [Name] ✓"
- [ ] Name pulled from profile based on assignedTo ID

### Q5: Monthly Calendar Indicators
- [ ] Today has a distinct visual indicator on the month grid
- [ ] Selected day has a DIFFERENT indicator from today
- [ ] Both indicators visible when today === selected day
- [ ] Tapping a different day: selected moves, today stays
- [ ] Style uses Colors.primary and/or Colors.primaryDark (not same for both)

### Q6: Remove Bi-Weekly Week Selector
- [ ] No Week 1/Week 2 buttons in bi-weekly recurrence UI
- [ ] biWeeklyWeek removed from Chore type (or unused)
- [ ] SchedulePreview for bi-weekly: no "(Week 1)" text
- [ ] Preview shows: "Every other [Day]"
- [ ] No biWeeklyWeek references in create/edit state

### M1: Parents Complete Children's Chores
- [ ] Parent profile: chore detail shows "Mark Complete" for a child's chore
- [ ] "Mark Complete" active when requirements met (checklist, photo if needed)
- [ ] Parent completes child's chore → status 'approved' (auto)
- [ ] XP + points awarded to the CHILD (assignee)
- [ ] +5 XP awarded to the PARENT (admin reviewer bonus)
- [ ] Notification includes parent name + child name
- [ ] Child profile: CANNOT see "Mark Complete" on another child's chore
- [ ] Child can only complete their own chores
- [ ] Weekly calendar: parent can tap checkbox on child's chore

### M2: Assign Applied vs Unapplied
- [ ] Assign screen tracks original assignments on load
- [ ] Already assigned + still checked: solid fill / "Assigned" label
- [ ] Newly checked (not in original): different style / "New" label
- [ ] Unchecked (was in original): faded / "Will Remove" indicator
- [ ] Unselected (never assigned, not checked): normal empty state
- [ ] Visual distinction is clear between all 4 states

### M3: Skip PIN for Admin
- [ ] Admin profile → tap Settings → goes to admin home (NO PIN modal)
- [ ] Admin profile → tap Approvals → goes to approvals (NO PIN)
- [ ] Child profile → tap Settings → PIN modal appears (existing behavior)
- [ ] Profile creation: admin role → PIN toggle forced ON (cannot turn off)
- [ ] Message shown: "Parent accounts require a PIN" or similar
- [ ] Profile edit: admin profile → "Remove PIN" hidden or disabled
- [ ] Mock Dad: pin = '2345', hasPinSet = true (not null anymore)
- [ ] All admin profiles in mock data have PINs set

### M4: Home Quick Links
- [ ] Top row: 3 buttons (Settings, Calendar, Request) in equal-width row
- [ ] Below row: full-width Approvals button
- [ ] Approvals button: primary color, icon + "Approvals" text + badge
- [ ] Badge shows pending count (hidden when 0)
- [ ] Admin only — hidden for child profiles
- [ ] Tap → navigates to approvals queue
- [ ] Gap between row and button (~8-12px)

### Cross-Cutting
- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values
- [ ] SafeAreaView + StatusBar on new/touched screens
- [ ] CR1-CR5 spot check: emoji pickers, PIN login, parents on chores, per-user pricing, weekly calendar, approval popups, leaderboard filter, family streak
- [ ] P1-P4 spot check: PointStepper, chore states, rewards search, wheel pickers
- [ ] Core flow: register → profile select → home → create chore → complete → approve
