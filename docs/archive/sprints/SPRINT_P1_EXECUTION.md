# Sprint P1: Quick Wins + Home Dashboard Polish — Execution Document

**Sprint:** P1 (Phase 2, Sprint 1 of 4)
**Duration:** ~2 days
**Scope:** 15 items — 9 small config/text changes + 6 medium home dashboard and notification improvements
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** Phase 1 complete (M1–M4, all patches applied, TypeScript 0 errors)

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors, spacing, typography, or shadow definitions. Reference `src/constants/colors.ts`, `typography.ts`, `spacing.ts`, `borderRadius.ts`, `shadows.ts`.

### Relevant Color Mappings for This Sprint

```
Approvals pending badge   → Colors.accent (#eb2563)
Settings gear badge       → Colors.accent (#eb2563)
Due soon indicator        → Colors.warning (#f59e0b)
Overdue indicator         → Colors.error (#ef4444)
Streak flame              → Colors.secondary (#ebad25)
Activity: chore approved  → Colors.success (#22c55e)
Activity: badge earned    → Colors.secondary (#ebad25)
Activity: chore rejected  → Colors.error (#ef4444)
Activity: reward redeemed → Colors.primary (#2563EB)
Activity: level up        → Colors.badgeEpic (#8b5cf6)
```

---

## 2. Item Specifications

### S1: Chore Points Default to 0
**Files:** Chore creation form (likely `app/(admin)/chores/create.tsx`)
**Change:** The `rewardPoints` field default value changes from whatever it currently is to `0`. The user must explicitly set a point value if they want one.
- Find the initial state / default value for `rewardPoints` in the chore creation form
- Change default to `0`
- Also check the edit chore form — when creating a NEW chore, points should start at 0
- The +/- stepper and dollar conversion should still work, just starts at 0

---

### S2: Chore Chart "Group By User" Label
**Files:** Chore Chart screen (`app/(app)/calendar/chart.tsx` or similar)
**Change:** Replace any instance of "Group By Child" or "By Child" text with "Group By User" or "By User". This applies to:
- Toggle labels
- Section headers
- Any related text in the chart view

---

### S3: Chore Chart Back Navigation
**Files:** Chore Chart screen header / navigation
**Change:** When pressing the back button from the Chore Chart screen, navigate to the chores page (`app/(app)/chores/index.tsx`), NOT the home page.
- If using `router.back()`, this may already work correctly depending on navigation stack
- If the chart is accessed from the calendar toggle (Month | Week | Day | Chart), back should go to the calendar/chores area, not home
- Test: navigate Home → Chores → Calendar → Chart → Back → should land on Calendar or Chores, NOT Home

---

### S4: Remove Calendar Group By Controls
**Files:** Calendar screen (`app/(app)/calendar/index.tsx`)
**Change:** The calendar screen shows "Group By Child" and "Group By Chore" controls for admin profiles that currently do nothing. Remove these non-functional controls entirely.
- Delete the group by toggle/buttons from the calendar view
- This will be replaced by user filtering in Sprint P4
- Keep the Month | Week | Day | Chart view toggle (week/day removal happens in P4)

---

### S5: Camera Only for Photo Proof
**Files:** Chore completion flow — wherever `expo-image-picker` is called for photo proof
**Change:** Remove the gallery/media library option. Only allow taking a new photo with the camera.
- Change `launchImageLibraryAsync` calls to `launchCameraAsync` (or remove the option to choose library)
- If there's a UI that shows "Camera" and "Gallery" options, remove the "Gallery" button
- This does NOT affect avatar/profile image picker — that can still use gallery
- Only affects chore completion photo proof

---

### S6: Collapse Notification By Type Groups by Default
**Files:** Notification center (`app/(app)/notifications.tsx`)
**Change:** When viewing notifications "By Type", all category groups (Chore Updates, Reward Updates, Badges & Levels, Allowance, Custom Alerts) should start **collapsed** by default.
- Find the initial state for `collapsedGroups` or equivalent
- Set all groups to collapsed initially
- User can still tap to expand any group
- "By Time" view is unaffected (remains expanded)

---

### S7: Streak Tracker — Flame + Number
**Files:** ChoreCard component, streak display components, profile stats
**Change:** Replace "X days" streak text with 🔥 + number format.
- Current: "7 days" or "7 day streak"
- New: "🔥 7" (flame emoji followed by the number, no "days" text)
- Apply everywhere streak is displayed:
  - ChoreCard streak indicator
  - Profile stats streak display
  - Any other streak-related UI
- When streak is 0, keep it hidden (existing behavior)

---

### S8: Parent Yesterday's Recap
**Files:** Home Dashboard (`app/(app)/index.tsx`)
**Change:** The Yesterday's Recap collapsible section currently only shows for child profiles. Make it show for admin (parent) profiles too.
- Find the conditional that hides Yesterday's Recap for admins
- Remove or adjust the condition so all profiles see it
- Content is the same format: yesterday's completed/missed chores summary

---

### S9: Chore Request Cards — Remove Point Value
**Files:** Chore request card component (wherever request-only/on-request chores are displayed as cards)
**Change:** Remove the direct point value display from request chore cards.
- Find the point/cost display on request chore cards
- Remove it from the card UI
- Keep all other card content (chore name, assignee, status, etc.)

---

### M3: Approvals Badge on Home Page
**Files:** Home Dashboard (`app/(app)/index.tsx`), possibly the header or quick actions area
**Change:** Add a visible indicator on the home page showing there are pending approvals. Two placements:

**Settings gear badge:**
- The settings gear icon in the quick actions area should show a red badge count (accent color circle with white number) when there are pending approvals
- Read pending count from `approvalStore.getPendingCount()`
- Badge hidden when count is 0

**Dedicated approvals shortcut (optional but recommended):**
- Add an "Approvals" quick action button alongside the settings gear
- Shield/checkmark icon with the pending count badge
- Tapping navigates directly to the approvals queue (`app/(admin)/approvals/index.tsx`)
- Only visible for admin profiles
- Skips the PIN gate since approvals are time-sensitive (or prompts PIN then navigates directly to approvals, not admin home)

---

### M4: Pending Approval Notifications
**Files:** `src/stores/notificationStore.ts`, chore completion flow
**Change:** When a chore's status transitions to `awaiting_approval`, automatically create a notification for admin profiles.

- In the chore completion flow (wherever status changes to `awaiting_approval`), call `notificationStore.addNotification()` for each admin profile:
  ```
  type: 'chore_pending'
  title: 'Approval Needed'
  body: '[Name] completed [Chore Name] — approve or reject?'
  data: { choreInstanceId: '...' }
  ```
- The `chore_pending` notification type already exists in mock data (n-009), so the notification center already knows how to display it
- This is mock-only — just adds to the in-memory store, no push notifications

---

### M8: Colorize Recent Activity
**Files:** Home Dashboard recent activity section, `ActivityItem.tsx` or equivalent component
**Change:** Replace grayscale activity icons/indicators with color-coded ones based on activity type.

**Color mapping:**
| Activity Type | Icon Color | Example |
|---|---|---|
| Chore completed | Colors.success (#22c55e) | "Emma completed Clean Kitchen" |
| Chore approved | Colors.success (#22c55e) | "Dad approved Make Bed" |
| Chore rejected | Colors.error (#ef4444) | "Dishes was rejected" |
| Badge earned | Colors.secondary (#ebad25) | "Jack earned Uncommon badge" |
| Reward redeemed | Colors.primary (#2563EB) | "Emma redeemed Movie Night" |
| Level up | Colors.badgeEpic (#8b5cf6) | "Jack leveled up to Level 2!" |
| Allowance paid | Colors.success (#22c55e) | "Allowance received" |
| Custom alert | Colors.info (#3b82f6) | "Family Game Night!" |

- Apply the color to the activity icon (left side of each row)
- Optionally add a subtle colored left border or background tint to each activity row
- Keep the text itself in textPrimary/textSecondary — don't colorize the text

---

### M11: Settings Gear Badge Count
**Files:** Home Dashboard quick actions area, wherever the settings gear icon is rendered
**Change:** Show a badge count on the settings gear icon representing total pending items across the app.

- Count = pending approvals (from `approvalStore.getPendingCount()`) + pending allowance payments (if tracked in `allowanceStore`)
- Display as a small red circle (Colors.accent) with white number, positioned top-right of the gear icon
- Same badge style as the notification bell badge
- Hidden when count is 0
- Only visible for admin profiles (children don't need to see admin pending counts)

---

### M12: Switch User via Profile Header Tap
**Files:** App tab layout header (`app/(app)/_layout.tsx`), Home Dashboard header
**Change:** Tapping the profile avatar and name in the header should navigate to the profile selection screen.

- The header currently shows: avatar + "Hi, [Name]!" on the left
- Make the avatar + name tappable (wrap in `TouchableOpacity` or `Pressable`)
- On tap → navigate to profile selection screen (`app/profile-select.tsx` or equivalent)
- Add a small "switch" icon indicator (e.g., a swap/arrows icon) next to the name or overlaid on the avatar to signal it's tappable
- This should work from any tab (Home, Chores, Rewards, Profile)

---

### M14: Chore Request Cards — Due Indicators
**Files:** Chore request card component, ChoreCard component where request/one-time chores are displayed
**Change:** Add visual indicators for chores that are due soon or overdue.

**Due soon (within 2 days):**
- Badge/tag: "Due in X days" or "Due tomorrow" or "Due today"
- Color: Colors.warning (#f59e0b) background with white text
- Show on the card alongside other metadata

**Overdue:**
- Badge/tag: "X days overdue" or "Overdue"
- Color: Colors.error (#ef4444) background with white text

**Logic:**
- Compare `dueDate` to current date
- If due date is today: "Due today" (warning)
- If due date is tomorrow: "Due tomorrow" (warning)
- If due date is within 2 days: "Due in X days" (warning)
- If due date has passed and chore is not completed: "X days overdue" (error)
- If due date is further out or chore is completed: no indicator

---

## 3. Claude Code Prompt

```
Phase 2, Sprint P1: Quick Wins + Home Dashboard Polish

Context: HouseHeld family chore app. Phase 1 (M1-M4) is complete. ALL MOCK DATA.
This sprint applies Bryson's feedback from the prototype review.
StatusBar barStyle="dark-content" on all light screens.
SafeAreaView from 'react-native-safe-area-context' with edges on all screens.
Use ONLY existing design tokens from src/constants/ — no new hex values.

Apply these 15 changes:

--- SMALL ITEMS (config/text changes) ---

S1. Chore points default to 0 — In chore creation form, change the
    default rewardPoints value to 0. Parent must explicitly set points.

S2. Chore Chart label — Replace "Group By Child" / "By Child" with
    "Group By User" / "By User" everywhere in the chart view.

S3. Chore Chart back navigation — Back button from Chore Chart should
    navigate to chores/calendar page, NOT home. Test: Home → Chores →
    Calendar → Chart → Back should NOT land on Home.

S4. Remove calendar group by controls — Delete the non-functional
    "Group By Child" / "Group By Chore" toggle from the calendar screen
    (admin view). These controls do nothing currently.

S5. Camera only for photo proof — In chore completion photo flow, remove
    gallery/media library option. Only allow taking NEW photos via camera.
    This does NOT affect avatar/profile image picker (gallery still allowed
    there).

S6. Collapse notification By Type groups — When viewing notifications
    "By Type", all category groups should start COLLAPSED by default.
    User can tap to expand. "By Time" view stays expanded.

S7. Streak tracker format — Replace "X days" streak text with "🔥 X"
    (flame emoji + number, no "days" word). Apply to ChoreCard streak
    indicator, profile stats, and anywhere else streak is shown.
    Keep hidden when streak is 0.

S8. Parent Yesterday's Recap — The Yesterday's Recap section on Home
    Dashboard currently only shows for child profiles. Make it show for
    ALL profiles including admins/parents.

S9. Chore request cards remove point value — Remove the direct point
    value display from request/on-request chore cards. Keep all other
    card content.

--- MEDIUM ITEMS (home dashboard + notifications) ---

M3. Approvals badge on home page — Add a red badge count (Colors.accent)
    on the settings gear icon showing pending approval count from
    approvalStore.getPendingCount(). Badge hidden when 0. Admin profiles
    only. Also add a dedicated "Approvals" shortcut button in the quick
    actions area (admin only) with shield/checkmark icon + badge count
    that navigates directly to app/(admin)/approvals/index.tsx.

M4. Pending approval notifications — When a chore status transitions to
    awaiting_approval (in the completion flow), auto-create a notification
    for each admin profile via notificationStore.addNotification():
    type: 'chore_pending', title: 'Approval Needed',
    body: '[Name] completed [Chore Name] — approve or reject?'
    The chore_pending type already exists in mock notification data.

M8. Colorize recent activity — Replace grayscale activity icons with
    color-coded ones based on type:
    - Chore completed/approved: Colors.success
    - Chore rejected: Colors.error
    - Badge earned: Colors.secondary
    - Reward redeemed: Colors.primary
    - Level up: Colors.badgeEpic
    - Allowance paid: Colors.success
    - Custom alert: Colors.info
    Apply color to the icon only, keep text in textPrimary/textSecondary.

M11. Settings gear badge count — Show total pending count on the settings
     gear icon (approvals + allowance pending). Small red circle
     (Colors.accent) with white number, top-right of gear icon. Same
     style as notification bell badge. Hidden when 0. Admin profiles only.

M12. Switch user via profile header tap — Make the avatar + "Hi, [Name]!"
     in the header tappable. On tap → navigate to profile selection screen.
     Add a small swap/arrows icon next to the name to signal it's
     interactive. Should work from any tab.

M14. Chore request cards due indicators — Add badges to chore cards:
     - "Due today" / "Due tomorrow" / "Due in X days" (Colors.warning bg,
       white text) when due within 2 days
     - "X days overdue" (Colors.error bg, white text) when past due and
       not completed
     No indicator for future dates beyond 2 days or completed chores.

--- VERIFICATION ---

After all changes, confirm:
- TypeScript: 0 errors
- No new hardcoded hex colors (all use Colors.xxx tokens)
- SafeAreaView from correct package on any touched screens
- All existing functionality still works (no regressions)
```

---

## 4. Sprint P1 Completion Checklist

### Small Items

- [ ] **S1** Chore creation form: rewardPoints defaults to 0, not auto-assigned
- [ ] **S1** Creating a new chore without touching points → points stay at 0
- [ ] **S2** Chore Chart: all "Child" references replaced with "User" in group-by labels
- [ ] **S3** Chore Chart → press back → lands on chores/calendar page, NOT home
- [ ] **S4** Calendar screen (admin view): group by toggle controls removed entirely
- [ ] **S5** Chore completion: photo option is camera ONLY, no gallery/media library
- [ ] **S5** Avatar/profile image picker still allows gallery (unchanged)
- [ ] **S6** Notification center "By Type" view: all groups start collapsed
- [ ] **S6** Tapping a group header expands it
- [ ] **S6** "By Time" view remains expanded (unchanged)
- [ ] **S7** ChoreCard streak shows "🔥 7" format, not "7 days"
- [ ] **S7** Profile stats streak shows flame + number format
- [ ] **S7** Streak hidden when 0 (unchanged behavior)
- [ ] **S8** Admin/parent profile: Yesterday's Recap visible on Home Dashboard
- [ ] **S8** Child profile: Yesterday's Recap still visible (unchanged)
- [ ] **S9** Request chore cards: no point value displayed on card

### Medium Items

- [ ] **M3** Settings gear icon: red badge count visible when pending approvals > 0
- [ ] **M3** Badge count matches approvalStore.getPendingCount()
- [ ] **M3** Badge hidden when pending count is 0
- [ ] **M3** Approvals shortcut button visible for admin profiles on home page
- [ ] **M3** Approvals shortcut navigates to approvals queue
- [ ] **M3** Approvals shortcut not visible for child profiles
- [ ] **M4** Complete a chore (status → awaiting_approval) → notification auto-created
- [ ] **M4** Notification appears in notification center: "Approval Needed" with chore name
- [ ] **M4** Notification created for admin profiles only
- [ ] **M8** Recent activity: chore completed/approved items use green icon (Colors.success)
- [ ] **M8** Recent activity: badge earned uses gold icon (Colors.secondary)
- [ ] **M8** Recent activity: reward redeemed uses blue icon (Colors.primary)
- [ ] **M8** Recent activity: level up uses purple icon (Colors.badgeEpic)
- [ ] **M8** Activity text remains textPrimary/textSecondary (not colorized)
- [ ] **M11** Settings gear: badge count = total pending (approvals + allowance)
- [ ] **M11** Badge uses Colors.accent with white number
- [ ] **M11** Badge hidden when total pending is 0
- [ ] **M11** Badge only visible for admin profiles
- [ ] **M12** Tapping header avatar + name → navigates to profile selection
- [ ] **M12** Swap/switch icon indicator visible next to name
- [ ] **M12** Works from all tabs (Home, Chores, Rewards, Profile)
- [ ] **M14** Chore due today → shows "Due today" badge (warning color)
- [ ] **M14** Chore due tomorrow → shows "Due tomorrow" badge (warning color)
- [ ] **M14** Chore overdue → shows "X days overdue" badge (error color)
- [ ] **M14** Completed chore → no due indicator
- [ ] **M14** Chore due in 3+ days → no indicator

### Cross-Cutting

- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values — all colors reference Colors.xxx
- [ ] SafeAreaView from 'react-native-safe-area-context' on any touched screens
- [ ] StatusBar barStyle="dark-content" on any touched screens
- [ ] All existing M1-M4 functionality still works (no regressions)
- [ ] Works on both iOS and Android simulators
