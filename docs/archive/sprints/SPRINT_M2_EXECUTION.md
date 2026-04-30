# Sprint M2: Chores + Calendar — Execution Document

**Sprint:** M2 (Phase 1, Sprint 2 of 4)
**Duration:** ~1.5 weeks
**Scope:** My Chores tab (today/upcoming/completed), chore detail + completion screen, admin chore creation flow, admin chore assignment flow, calendar views (month/week/day), daily overview screen
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** M1 complete (design tokens, component library, navigation structure, Zustand stores, mock profiles)

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors, spacing, typography, or shadow definitions. Every screen in M2 must use the existing design system:

- **Colors:** `Colors.primary` (#2563EB), `Colors.secondary` (#ebad25), `Colors.accent` (#eb2563), `Colors.success` (#22c55e), `Colors.warning` (#f59e0b), `Colors.error` (#ef4444)
- **Typography:** Inter font family (regular/medium/semiBold/bold), sizes from `Typography` constants
- **Spacing:** xs(8), sm(12), md(20), lg(32), xl(48)
- **Border Radius:** sm(6), md(12), lg(16), full(24), circle(999)
- **Shadows:** sm, md, lg from `Shadows` constants
- **Minimum touch target:** 44px
- **Safe area insets:** handled on all screens

### M2-Specific Color Usage
```typescript
// Chore status colors (use existing semantic colors):
// pending → Colors.textTertiary (#94A3B8) — grey
// in_progress → Colors.primary (#2563EB) — blue
// awaiting_approval → Colors.warning (#f59e0b) — yellow/gold
// approved → Colors.success (#22c55e) — green
// rejected → Colors.error (#ef4444) — red
// overdue → Colors.accent (#eb2563) — red/pink

// Effort level dots:
// Level 1 (Easy): Colors.success (#22c55e)
// Level 2 (Medium): Colors.warning (#f59e0b)
// Level 3 (Hard): Colors.error (#ef4444)

// Calendar color coding per profile (use for dots/bars):
// Use each profile's avatar color or assign from a palette:
const calendarProfileColors = {
  'p-001': '#ec4899', // Mom — pink
  'p-002': '#2563EB', // Dad — blue
  'p-003': '#f59e0b', // Emma — gold
  'p-004': '#22c55e', // Jack — green
};

// Schedule type badge colors:
// recurring → Colors.primary
// one_time → Colors.info (#3b82f6)
// on_request → Colors.secondary (#ebad25)
```

---

## 2. Screenshot Reference & Design Decisions

### Competitor Patterns Adopted for HouseHeld:

**From Sweepy (chore creation):**
- ✅ Suggestion-driven chore creation (presets dropdown that auto-fills fields)
- ✅ Effort level selector (3-level: Easy/Medium/Hard)
- ✅ Frequency selector ("Every X [days/weeks/months]")
- ✅ "Add custom task" prompt after preset selection
- ❌ NOT adopting: Room-based architecture (HouseHeld is family-oriented, not room-oriented)
- ❌ NOT adopting: Current state slider (Dirty↔Clean) — not relevant for family chore tracking
- ❌ NOT adopting: Seasonal task toggle — not in MVP scope

**From Chores & Allowance Bot (assignment + scheduling):**
- ✅ Assignment grid (chores as rows, users as columns, checkmarks) — core admin UI
- ✅ Expandable chore detail within grid (tap to see description, payment, schedule)
- ✅ Schedule forecast strip (dates across top, user rows with dots showing assignments)
- ✅ Rotation between assignees with preview
- ✅ Same schedule / Rotate toggle
- ✅ Schedule types: Once, Daily (with interval), Weekly (day checkboxes), Monthly (date grid)
- ✅ Select Assignees modal (avatar + checkbox list)
- ✅ Collapsible accordion sections (Name & Description, Assignees, Options, Schedule)
- ❌ NOT adopting: "Allow extra days" — Bryson flagged as uncertain, deferred from MVP
- ❌ NOT adopting: Dollar payment per chore — HouseHeld uses points, not cash

**From Chores & Allowance Bot (chore chart):**
- ✅ Gantt-style timeline (dates across top, chore/user rows, checkboxes at intersections)
- ✅ Options toggle: "Group by chore" / "Group by child"
- ✅ Expandable chore header showing description, points, schedule summary
- ✅ Zoom in/out (+/- buttons)
- ✅ Horizontally scrollable timeline
- ❌ NOT adopting: Mark as completed from chart view (too complex for Phase 1 mock)

**From Vibe-Coded Mockups (existing HouseHeld screens):**
- ✅ Calendar month view layout (existing, needs enhancement with chore dots + color coding)
- ✅ Request Chores screen layout (Available Chores list + Custom Request section)
- ✅ Three-section child dashboard (Morning Routine / Assigned Chores / Bedtime Routine) — but for M2 we replace the placeholder "Assigned Chores" section with a full My Chores tab

---

## 3. Screen Inventory (Build Order)

### CHILD/MEMBER SCREENS (Tab 2: My Chores)
1. **My Chores Tab** — Today/Upcoming/Completed sub-tabs with chore cards
2. **Chore Detail Screen** — Full chore info + completion flow
3. **Chore Completion Popup** — Checklist + photo capture modal
4. **Request Chores Screen** — Available on-demand chores + custom request
5. **Daily Overview Screen** — Today's schedule + yesterday's recap

### ADMIN SCREENS (Household Settings)
6. **Admin: Manage Chores** — List all chores with quick actions
7. **Admin: Create/Edit Chore** — Multi-step form with all fields
8. **Admin: Assign Chores** — Grid view with Scheduled/Request-Only tabs
9. **Admin: Chore Detail Edit** — Accordion form (Name, Assignees, Options, Schedule)

### CALENDAR SCREENS (Accessible from tab bar or quick actions)
10. **Calendar: Month View** — Month grid with chore dots + day detail panel
11. **Calendar: Week View** — 7-day horizontal layout with chore bars
12. **Calendar: Day View** — Single day timeline with all assigned chores
13. **Calendar: Chore Chart** — Gantt-style forecasting (Group by child / Group by chore)

---

## 4. Screen Specifications

### Screen 1: My Chores Tab
**Route:** `app/(app)/chores/index.tsx` (replaces M1 placeholder)
**Purpose:** Central chore hub for the active profile — see today's chores, upcoming, and completed history
**UI:**

- **Header:** "My Chores" title (h2). If active profile is admin, show a small gear icon linking to admin chore management.
- **Sub-tab bar** (use M1's `TabBar.tsx` component):
  - **Today** (default) — chores due today
  - **Upcoming** — chores scheduled for future dates (next 7 days)
  - **Completed** — recently completed chores (last 7 days)
- **Sort controls** (below sub-tabs):
  - Pill-style toggle: "All" | "By Room" | "By Category"
  - When "By Room" selected: chores grouped under room headers (Kitchen, Bedroom, etc.)
  - When "By Category" selected: chores grouped under category headers (Cleaning, Outdoor, etc.)
  - Default sort within groups: alphabetical

- **Today tab content:**
  - Progress summary at top: "3 of 5 complete" with ProgressBar
  - List of ChoreCard components for today's chore instances
  - Each card shows: chore name, effort dots (●●○), room tag, due time, reward points badge, status indicator, assigned avatar (if admin viewing family chores)
  - Status visual states:
    - Pending: grey left border
    - In Progress: blue left border + "In Progress" badge
    - Awaiting Approval: yellow left border + "Pending Approval" badge
    - Approved: green left border + checkmark + strikethrough name
    - Rejected: red left border + "Redo" badge + rejection feedback snippet
    - Overdue: red/pink pulsing left border + "Overdue" badge
  - Tap any card → navigate to Chore Detail Screen

- **Upcoming tab content:**
  - Grouped by date: "Tomorrow", "Wednesday Feb 28", etc.
  - Same ChoreCard style but without status (all pending/future)
  - Show schedule type indicator (daily icon, weekly icon, etc.)

- **Completed tab content:**
  - List of completed chore instances from last 7 days
  - Each shows: name, completion timestamp, points earned, approval status
  - Green checkmark for approved, yellow clock for awaiting approval

- **Empty states:**
  - Today: "🎉 All done for today!" or "No chores scheduled today"
  - Upcoming: "Nothing scheduled this week"
  - Completed: "Complete some chores to see your history here"

- **FAB (Floating Action Button):** Only visible if admin profile — "+" button → navigate to Request Chores screen

---

### Screen 2: Chore Detail Screen
**Route:** `app/(app)/chores/[id].tsx`
**Purpose:** Full information about a specific chore instance + completion actions
**UI:**

- **Header:** Back arrow + chore name as title + "..." overflow menu (admin: edit/reassign)
- **Status banner** at top (full-width colored bar):
  - Pending: grey bar "Ready to start"
  - In Progress: blue bar "In progress"
  - Awaiting Approval: yellow bar "Waiting for approval"
  - Approved: green bar "Completed! +[X] pts"
  - Rejected: red bar "Needs redo" + rejection feedback text
  - Overdue: red pulsing bar "Overdue — due by [time]"

- **Detail card:**
  - Chore name (h3)
  - Description text (if any)
  - Info rows:
    - 🏠 Room: [room tag]
    - 📁 Category: [category tag]
    - ⚡ Effort: [1-3 dot indicator with color]
    - ⭐ Points: [reward_points] pts
    - 🕐 Due by: [complete_by_time]
    - 📅 Schedule: [schedule description, e.g., "Every Monday & Thursday"]
    - 👤 Assigned to: [profile avatar + name]

- **Checklist section** (if chore has checklist items):
  - "Steps to complete" heading
  - List of checklist items with checkboxes
  - Progress: "2 of 4 steps done"
  - Each item: checkbox + description text
  - Tapping checkbox toggles completion (stored in Zustand)

- **Photo section** (if chore requires photo):
  - "Photo required" label with camera icon
  - If no photo yet: dashed outline box with camera icon + "Take Photo" / "Choose from Gallery"
  - If photo added: thumbnail preview + "Retake" option
  - Multiple photos supported: "Add another photo" button (up to 3)

- **Action buttons** (bottom, fixed):
  - **Pending state:** "Start Chore" primary button
  - **In Progress state:** "Mark Complete" primary button (disabled if checklist incomplete or required photo missing)
  - **Awaiting Approval state:** "Unmark as Incomplete" outline button
  - **Approved state:** no action buttons (show completion summary)
  - **Rejected state:** "Redo Chore" primary button (resets to in_progress)

- **Scope note:** The Approvals queue (where admins review pending items, view photos, approve/reject with feedback) is M4. In M2, admin profiles can mock-approve/reject from the Chore Detail screen overflow menu for demo purposes only. The full approval page with entry points (push notification, in-app popup, notification center, manual) comes in M4.

- **Completion flow** (when "Mark Complete" tapped):
  - If chore has checklist AND/OR requires photo → show Chore Completion Popup (Screen 3)
  - If simple chore (no checklist, no photo) → direct complete
  - If chore requires approval → status changes to `awaiting_approval`
  - If chore does NOT require approval → status changes to `approved`, show celebration animation (confetti or checkmark burst)

---

### Screen 3: Chore Completion Popup
**Route:** Modal overlay on Chore Detail Screen
**Purpose:** Enforce checklist completion and photo submission before marking complete
**UI:**

- Bottom sheet modal (70% screen height)
- **Header:** "Complete: [Chore Name]"
- **Checklist section** (if applicable):
  - All checklist items with checkboxes
  - Must all be checked to proceed
  - Unchecked items highlighted with warning color
- **Photo section** (if requires_photo):
  - Camera capture button (opens expo-image-picker camera)
  - Gallery select button (opens expo-image-picker gallery)
  - Thumbnail previews of added photos
  - "Add another" button (max 3 photos)
  - Minimum 1 photo required to proceed
- **Submit button:** "Submit for Approval" or "Mark Complete" (depending on requires_approval)
  - Disabled until all requirements met
  - Shows which requirements are still missing: "⬜ Complete all steps" / "📷 Add at least one photo"
- **Cancel button:** "Cancel" text link

---

### Screen 4: Request Chores Screen
**Route:** `app/(app)/chores/request.tsx`
**Purpose:** Browse and request on-demand chores for extra points
**Reference:** Vibe-coded mockup (Request Chores screen with Available Chores + Custom Request)
**UI:**

- **Header:** "Request Chores" + subtitle "Earn extra points by doing bonus tasks!"
- **Available Chores section:**
  - "Available Chores" heading
  - List of on-request chores available to the active profile
  - Each item: chore name, description snippet, point value badge ("+35 pts"), "Request" button (teal/primary)
  - Tapping "Request" → confirmation dialog → mock success toast "Request sent to parents!"
- **Custom Request section:**
  - "Custom Request" heading
  - Subtitle: "Want to do something not on the list? Request it here!"
  - Dashed outline button: "+ Make Custom Request"
  - Tap → simple form modal: chore name input + optional description + "Submit Request" button
- **Empty state:** "No bonus chores available right now. Check back later!"

---

### Screen 5: Daily Overview Screen
**Route:** `app/(app)/chores/daily-overview.tsx` (accessible from Home quick actions or calendar day tap)
**Purpose:** Morning briefing — today's schedule + yesterday's recap
**UI:**

- **Header:** "Daily Overview" + formatted date "Wednesday, Feb 26"
- **Today's Schedule card:**
  - "Today's Tasks" heading
  - Summary: "3 Chores today"
  - List of today's chores in time order:
    - Each: time, chore name, effort indicator, assigned to [avatar]
    - Status indicator (pending/complete)
  - Progress ring showing completion fraction

- **Yesterday's Recap card:**
  - "Yesterday's Recap" heading
  - Stats row: "Completed: 4/5" | "Points Earned: 65" | "Streak: 🔥 3 days"
  - List of yesterday's chores with completion status (green check or red X)
  - Any missed chores highlighted

- **Streak & Motivation section:**
  - Current active chore streaks: "Make Bed: 🔥7 days" etc.
  - Motivational message: "Great job! You're on a roll!" or "Let's get back on track today!"

---

### Screen 6: Admin — Manage Chores
**Route:** `app/(admin)/chores/index.tsx` (replaces M1 "Sprint M2" placeholder)
**Purpose:** Admin view of all household chores with CRUD actions
**UI:**

- **Header:** "Manage Chores" + "+" button (top right) → navigate to Create Chore
- **Filter tabs:** "All" | "Active" | "Paused"
- **Search bar:** filter chores by name
- **Chore list:**
  - Each item: chore name, schedule type badge (Recurring/One-Time/On-Request), effort dots, room tag, assignee count, active/paused status
  - Swipe left to reveal: Edit, Pause/Resume, Delete
  - Tap → navigate to Admin Chore Detail Edit (Screen 9)
- **Preset Suggestions section** (at bottom or via FAB menu):
  - "Quick Add from Suggestions" expandable section
  - Category groups: "Kitchen", "Bathroom", "Bedroom", "Living Room", "Outdoor", "General"
  - Tapping a preset → pre-fills the Create Chore form with name, suggested effort, suggested points

---

### Screen 7: Admin — Create/Edit Chore
**Route:** `app/(admin)/chores/create.tsx` and `app/(admin)/chores/edit/[id].tsx`
**Purpose:** Multi-step chore creation form with all fields
**Reference:** Sweepy creation flow (suggestion-driven) + Chores & Allowance Bot (accordion sections)
**UI:**

- **Header:** "Create Chore" or "Edit Chore" + Cancel/Save buttons

- **Suggestion Box** (top of form, Create mode only):
  - Dropdown selector with label "Start from suggestion"
  - Options: "Blank Template" (default), then grouped by category:
    - Kitchen: "Wash Dishes", "Clean Counters", "Sweep Kitchen Floor", "Take Out Trash", "Load Dishwasher", "Unload Dishwasher", "Wipe Table"
    - Bathroom: "Clean Toilet", "Wipe Counters", "Sweep Floor", "Clean Mirror", "Organize Toiletries"
    - Bedroom: "Make Bed", "Tidy Up Toys", "Organize Desk", "Put Away Clothes", "Vacuum Floor", "Change Sheets"
    - Living Room: "Vacuum Floor", "Dust Surfaces", "Tidy Couch Cushions", "Organize Bookshelf", "Clean Windows"
    - Outdoor: "Water Plants", "Rake Leaves", "Take Out Recycling", "Sweep Porch", "Wash Car"
    - General: "Fold Laundry", "Sort Mail", "Feed Pet", "Walk Dog", "Set Table", "Clear Table"
  - Selecting a preset auto-fills: name, suggested effort level, suggested reward points, room tag, category tag
  - All fields remain editable after auto-fill

- **Form sections** (scrollable, NOT accordion — flat form for simplicity):

  **Section 1: Basic Info**
  - Name (required): TextInput, pre-filled if from suggestion
  - Description (optional): Multi-line TextInput, placeholder "Add steps or details..."
  - Room (optional): Dropdown picker — Kitchen, Bathroom, Bedroom, Living Room, Outdoor, Garage, General, Custom
  - Category (optional): Dropdown picker — Cleaning, Organization, Outdoor, Pet Care, Laundry, Kitchen, General, Custom

  **Section 2: Effort & Points**
  - Effort Level: 3-option selector (Easy ●, Medium ●●, Hard ●●●) with color coding (green/yellow/red)
    - Tap to select, active option is filled with color + label
  - Reward Points: Numeric input with +/- stepper buttons
    - Suggested defaults based on effort: Easy=5, Medium=15, Hard=30
    - When points > 0, show info text: "ℹ️ Chores with points auto-require approval"

  **Section 3: Requirements**
  - Require Photo: Toggle switch + "Require photo proof for completion" label
  - Checklist:
    - "Add checklist items" expandable section
    - Each item: drag handle + text input + delete button
    - "+ Add Step" button at bottom
    - Reorderable (long press to drag)

  **Section 4: Schedule**
  - Schedule Type: Segmented control — "Recurring" | "One-Time" | "On-Request"

  - **If Recurring:**
    - Recurrence Pattern: Dropdown — "Daily" | "Weekly" | "Bi-Weekly" | "Monthly"
    - **Daily:** "Every [X] days" — number input (default 1). If X=1, "Every day". If X=2, "Every other day". Etc.
    - **Weekly:** "Every [X] weeks on:" — number input (default 1) + 7 day-of-week toggle buttons (Mon-Sun). At least 1 day required.
    - **Bi-Weekly:** Same as Weekly but interval locked to 2. Day-of-week toggles.
    - **Monthly (Day-of-Month Grid):**
      - Grid of days 1-28 (checkboxes/toggles)
      - Tap to select multiple days (e.g., 1st and 15th of every month)
      - Selected days highlighted with primary color
      - At least 1 day required
      - Note: Days 29-31 excluded to avoid month-length edge cases
    - **Start Date:** Date picker (defaults to today)
    - **Complete By Time:** Time picker (defaults to 11:59 PM)

  - **If One-Time:**
    - Date picker for the one-time date
    - Time picker for complete-by time

  - **If On-Request:**
    - "Ideal interval" helper text: "How often should this be done?"
    - Interval input: "Every [X] [days/weeks/months]" — used for parent notification reminders
    - No assignment section shown (assigned at request time)
    - Note text: "This chore will appear in the Request Chores list. Parents will be notified when it's due."

  **Schedule Preview** (shown when recurring or one-time, after assignees are set):
  - Horizontal scrollable timeline strip (inspired by Chores & Allowance Bot forecast)
  - Shows next 14 days with dots per assigned user
  - Updates live as schedule settings change

- **Save button:** Full-width primary button at bottom — "Create Chore" / "Save Changes"
- **Validation:**
  - Name is required
  - If recurring, at least one recurrence config must be set
  - If weekly/bi-weekly, at least one day must be selected
  - If monthly, at least one day (1-28) must be selected

---

### Screen 8: Admin — Assign Chores
**Route:** `app/(admin)/chores/assign.tsx` (replaces M1 "Sprint M2" placeholder)
**Purpose:** Grid view showing all chores × all users with assignment checkmarks
**Reference:** Chores & Allowance Bot "Assign" screen — the core pattern Bryson wants
**UI:**

- **Header:** "Assign Chores" + "New Chore" button (top right)
- **Tab toggle at top:** "Scheduled" | "Request Only"
  - Scheduled tab: shows recurring + one-time chores
  - Request Only tab: shows on-request chores + one-time chores

- **Sort control:** Below tabs
  - Scheduled default: Alphabetical
  - Request Only default: Recently Used
  - Both allow: Alphabetical, Recently Used, By Room, By Category

- **Assignment Grid (Scheduled tab):**
  - **Left column:** Chore names (scrollable vertically)
  - **Top row:** User avatars/names (scrollable horizontally)
  - **Grid cells:** Tappable checkmark boxes
    - ✅ Checked = user is assigned to this chore
    - ☐ Unchecked = user is NOT assigned
    - Tapping toggles assignment on/off
  - **Expandable chore detail:** Tap the "..." icon on any chore row to expand:
    - Description, reward points, schedule summary, assignment type
    - For multi-assignee: show rotation order (1, 2, 3...) — drag to reorder
    - Edit pencil icon → navigate to Edit Chore screen
  - **Assignment type indicator** per chore (small icon):
    - Single user: 👤 icon
    - Multiple users (same schedule): 👥 icon
    - Rotating: 🔄 icon
  - When a chore has 2+ assignees, show sub-option: "Same schedule for all" or "Rotate between assignees"
    - If Rotate: show "Rotate each: [dropdown]" — options mirror the chore's schedule
    - Forecast preview strip updates to show rotation pattern

- **Assignment Grid (Request Only tab):**
  - Same grid layout but:
    - No checkmarks (not pre-assigned)
    - Shows "times assigned" count per user per chore (for fairness tracking)
    - Sort default: recently used
    - One-time chores appear here too

- **"Apply" button** (bottom, fixed): saves all assignment changes

---

### Screen 9: Admin — Chore Detail Edit (Accordion)
**Route:** `app/(admin)/chores/detail/[id].tsx`
**Purpose:** Edit an existing chore using collapsible accordion sections
**Reference:** Chores & Allowance Bot "Edit" screen with collapsible Name & Description / Assignees / Options / Schedule sections
**UI:**

- **Header:** "Edit" + chore name + "Delete" button (danger red, top right)
- **Accordion sections** (each is a collapsible card):

  **▸ Name & Description** (collapsed by default, expandable)
  - Chore name input
  - Description textarea
  - Room dropdown
  - Category dropdown

  **▸ Assignees** (collapsed, shows summary: "Assigned to 3 users")
  - Assignee list with avatar, name, and for rotating chores: rotation order + "times assigned" count
  - "Select Assignees" button → opens user picker modal (checkbox list with avatars)
  - Assignment type: Same schedule / Rotate toggle
  - For rotating: drag handles to reorder rotation

  **▸ Options**
  - Effort level selector (Easy/Medium/Hard)
  - Reward points stepper
  - Require photo toggle
  - Require approval toggle (auto-on when points > 0, with info text)
  - Pause this chore toggle

  **▸ Schedule**
  - Full schedule config (same as Create Chore Screen 7, Section 4)
  - Schedule preview strip

- **Save button:** "Save Changes" full-width primary
- **Delete confirmation:** Modal — "Delete [chore name]? This cannot be undone." + Cancel/Delete buttons

---

### Screen 10: Calendar — Month View
**Route:** `app/(app)/calendar/index.tsx`
**Purpose:** Month-at-a-glance calendar with chore indicators
**Reference:** Vibe-coded calendar mockup + Chores & Allowance Bot chart
**UI:**

- **Header:** "Chore Calendar" + subtitle "View your upcoming chores"
- **View toggle:** "Month" (active) | "Week" | "Day" — segmented control
- **Filter:** "Group by Child" / "Group by Chore" / "All" toggle (for admin profiles)
- **Month navigation:** < [Month Year] > arrows
- **Calendar grid:**
  - 7 columns (Sun-Sat), standard month layout
  - Today highlighted with primary color outline
  - Days with chores show colored dots below the date number:
    - If "All" filter: one dot per chore instance, color = profile color (from calendarProfileColors)
    - If "Group by Child": dots colored per child
    - If "Group by Chore": dots colored per chore category
  - Max 3 dots per day, then "+2 more" indicator
  - Tapping a day → expands Day Detail panel below the calendar

- **Day Detail Panel** (below calendar, slides up on day tap):
  - Date heading: "Wednesday, February 26, 2026"
  - List of chore instances for that day:
    - Each: time, chore name, assigned avatar, status badge, effort dots, points
    - Tap → navigate to Chore Detail Screen
  - Empty state: "No chores scheduled for this day" with calendar icon

---

### Screen 11: Calendar — Week View
**Route:** `app/(app)/calendar/index.tsx` (same route, different view mode)
**Purpose:** 7-day detailed schedule view
**UI:**

- Same header/filters as Month View
- **Week navigation:** < [date range] > arrows
- **7-column layout:** Each column = one day
  - Column header: day abbreviation + date number, today highlighted
  - Below header: stacked chore cards (compact version)
  - Each card: colored left border (profile color), chore name truncated, time
  - Tap card → Chore Detail Screen
  - Scrollable vertically within each column if many chores
- **Horizontal scroll** if needed for wider view

---

### Screen 12: Calendar — Day View
**Route:** `app/(app)/calendar/index.tsx` (same route, day mode)
**Purpose:** Full detail for a single day — timeline style
**UI:**

- Same header/filters
- **Day navigation:** < [Full date] > arrows
- **Timeline layout:**
  - Hour markers on left (6 AM through 11 PM)
  - Chore blocks positioned at their complete_by_time
  - Chores without specific times grouped at top in "Anytime" section
  - Each block: colored by profile, shows chore name, effort dots, status, assigned avatar
  - Tap → Chore Detail Screen
- **Summary stats at top:** "5 chores | 2 complete | 85 pts available today"

---

### Screen 13: Calendar — Chore Chart (Gantt/Forecast)
**Route:** `app/(app)/calendar/chart.tsx`
**Purpose:** Admin forecasting view — see who's doing what across time
**Reference:** Chores & Allowance Bot "Chore Chart" screens (the Gantt-style timeline)
**UI:**

- **Header:** "Chore Chart" + "New Chore" button
- **Options dropdown:** "Group by chore" / "Group by child" radio buttons
- **Zoom controls:** [-] [+] buttons to adjust timeline density
- **Timeline header:** Scrollable date strip with date numbers + day-of-week abbreviations

- **Group by Child mode:**
  - User header row (avatar + name) for each family member
  - Under each user: rows for each of their assigned chores
  - Each chore row shows checkboxes at dates where the chore is due
  - Checkbox states: ☐ pending, ✅ completed, colored bar = assignment span
  - Tap user header → collapse/expand their chore rows

- **Group by Chore mode:**
  - Chore header row (name + icon) — expandable to show description, points, schedule
  - Under each chore: rows for each assigned user
  - Same checkbox/bar pattern
  - Rotation chores show staggered assignment bars per user (User 1 gets Mon, User 2 gets Wed, etc.)

- **Scroll behavior:**
  - Vertical: scroll through users/chores
  - Horizontal: scroll through dates (shows ~14 days, scrolls to ~30 days future)
  - Left column (names) stays pinned while dates scroll horizontally

---

## 5. Updated Navigation Structure

```
app/
├── _layout.tsx
├── index.tsx
│
├── (auth)/ ... [unchanged from M1]
│
├── (app)/
│   ├── _layout.tsx           # Bottom tabs (update Tab 2 from placeholder)
│   ├── index.tsx             # Home dashboard [M1, updated: chore cards now navigate to detail]
│   │
│   ├── chores/
│   │   ├── index.tsx         # ★ My Chores Tab (Today/Upcoming/Completed)
│   │   ├── [id].tsx          # ★ Chore Detail Screen
│   │   ├── request.tsx       # ★ Request Chores Screen
│   │   └── daily-overview.tsx # ★ Daily Overview Screen
│   │
│   ├── calendar/
│   │   ├── index.tsx         # ★ Calendar Views (month/week/day, shared route with view toggle)
│   │   └── chart.tsx         # ★ Chore Chart (Gantt forecast view)
│   │
│   ├── rewards/
│   │   └── index.tsx         # Placeholder for M3
│   ├── profile/
│   │   └── index.tsx         # Placeholder for M3
│   └── notifications.tsx     # [M1, unchanged]
│
└── (admin)/
    ├── _layout.tsx           # [M1, unchanged]
    ├── index.tsx             # Admin home [M1, update: Manage Chores + Assign Chores now navigate to real screens]
    ├── profiles/ ...         # [M1, unchanged]
    │
    └── chores/
        ├── index.tsx         # ★ Manage Chores (list all)
        ├── create.tsx        # ★ Create Chore (form)
        ├── assign.tsx        # ★ Assign Chores (grid)
        ├── edit/
        │   └── [id].tsx      # ★ Edit Chore (form, same as create with pre-fill)
        └── detail/
            └── [id].tsx      # ★ Chore Detail Edit (accordion view)
```

### Bottom Tab Updates:
- Tab 2 "My Chores" now navigates to `chores/index.tsx` (real screen, not placeholder)
- Home dashboard chore cards now navigate to `chores/[id]` instead of showing toast
- Home quick action "Calendar" now navigates to `calendar/index.tsx`
- Home quick action "Request" now navigates to `chores/request.tsx`
- Admin home "Manage Chores" card now navigates to `admin/chores/index.tsx`
- Admin home "Assign Chores" card now navigates to `admin/chores/assign.tsx`

---

## 6. Mock Data

### Chore Templates (Pre-made suggestions)
```typescript
// src/mocks/choreTemplates.ts
export type ChoreTemplate = {
  name: string;
  suggestedEffort: 1 | 2 | 3;
  suggestedPoints: number;
  room: string;
  category: string;
};

export const choreTemplates: Record<string, ChoreTemplate[]> = {
  Kitchen: [
    { name: 'Wash Dishes', suggestedEffort: 2, suggestedPoints: 15, room: 'Kitchen', category: 'Cleaning' },
    { name: 'Clean Counters', suggestedEffort: 1, suggestedPoints: 5, room: 'Kitchen', category: 'Cleaning' },
    { name: 'Sweep Kitchen Floor', suggestedEffort: 2, suggestedPoints: 10, room: 'Kitchen', category: 'Cleaning' },
    { name: 'Take Out Trash', suggestedEffort: 1, suggestedPoints: 5, room: 'Kitchen', category: 'General' },
    { name: 'Load Dishwasher', suggestedEffort: 1, suggestedPoints: 5, room: 'Kitchen', category: 'Cleaning' },
    { name: 'Unload Dishwasher', suggestedEffort: 1, suggestedPoints: 5, room: 'Kitchen', category: 'Cleaning' },
    { name: 'Wipe Table', suggestedEffort: 1, suggestedPoints: 5, room: 'Kitchen', category: 'Cleaning' },
    { name: 'Set Table', suggestedEffort: 1, suggestedPoints: 5, room: 'Kitchen', category: 'General' },
    { name: 'Clear Table', suggestedEffort: 1, suggestedPoints: 5, room: 'Kitchen', category: 'General' },
  ],
  Bathroom: [
    { name: 'Clean Toilet', suggestedEffort: 2, suggestedPoints: 15, room: 'Bathroom', category: 'Cleaning' },
    { name: 'Wipe Counters', suggestedEffort: 1, suggestedPoints: 5, room: 'Bathroom', category: 'Cleaning' },
    { name: 'Sweep Bathroom Floor', suggestedEffort: 1, suggestedPoints: 5, room: 'Bathroom', category: 'Cleaning' },
    { name: 'Clean Mirror', suggestedEffort: 1, suggestedPoints: 5, room: 'Bathroom', category: 'Cleaning' },
    { name: 'Organize Toiletries', suggestedEffort: 1, suggestedPoints: 5, room: 'Bathroom', category: 'Organization' },
    { name: 'Clean Bathtub', suggestedEffort: 3, suggestedPoints: 25, room: 'Bathroom', category: 'Cleaning' },
  ],
  Bedroom: [
    { name: 'Make Bed', suggestedEffort: 1, suggestedPoints: 5, room: 'Bedroom', category: 'General' },
    { name: 'Tidy Up Toys', suggestedEffort: 1, suggestedPoints: 5, room: 'Bedroom', category: 'Organization' },
    { name: 'Organize Desk', suggestedEffort: 2, suggestedPoints: 10, room: 'Bedroom', category: 'Organization' },
    { name: 'Put Away Clothes', suggestedEffort: 1, suggestedPoints: 5, room: 'Bedroom', category: 'Laundry' },
    { name: 'Vacuum Floor', suggestedEffort: 2, suggestedPoints: 15, room: 'Bedroom', category: 'Cleaning' },
    { name: 'Change Sheets', suggestedEffort: 2, suggestedPoints: 15, room: 'Bedroom', category: 'Laundry' },
    { name: 'Dust Surfaces', suggestedEffort: 1, suggestedPoints: 5, room: 'Bedroom', category: 'Cleaning' },
    { name: 'Organize Bookshelf', suggestedEffort: 2, suggestedPoints: 10, room: 'Bedroom', category: 'Organization' },
  ],
  'Living Room': [
    { name: 'Vacuum Living Room', suggestedEffort: 3, suggestedPoints: 30, room: 'Living Room', category: 'Cleaning' },
    { name: 'Dust Surfaces', suggestedEffort: 2, suggestedPoints: 10, room: 'Living Room', category: 'Cleaning' },
    { name: 'Tidy Couch Cushions', suggestedEffort: 1, suggestedPoints: 5, room: 'Living Room', category: 'Organization' },
    { name: 'Clean Windows', suggestedEffort: 3, suggestedPoints: 25, room: 'Living Room', category: 'Cleaning' },
    { name: 'Organize Bookshelf', suggestedEffort: 2, suggestedPoints: 10, room: 'Living Room', category: 'Organization' },
  ],
  Outdoor: [
    { name: 'Water Plants', suggestedEffort: 1, suggestedPoints: 5, room: 'Outdoor', category: 'Outdoor' },
    { name: 'Rake Leaves', suggestedEffort: 3, suggestedPoints: 25, room: 'Outdoor', category: 'Outdoor' },
    { name: 'Take Out Recycling', suggestedEffort: 1, suggestedPoints: 5, room: 'Outdoor', category: 'General' },
    { name: 'Sweep Porch', suggestedEffort: 2, suggestedPoints: 10, room: 'Outdoor', category: 'Outdoor' },
    { name: 'Wash Car', suggestedEffort: 3, suggestedPoints: 30, room: 'Outdoor', category: 'Outdoor' },
  ],
  General: [
    { name: 'Fold Laundry', suggestedEffort: 2, suggestedPoints: 15, room: 'General', category: 'Laundry' },
    { name: 'Sort Mail', suggestedEffort: 1, suggestedPoints: 5, room: 'General', category: 'General' },
    { name: 'Feed Pet', suggestedEffort: 1, suggestedPoints: 5, room: 'General', category: 'Pet Care' },
    { name: 'Walk Dog', suggestedEffort: 2, suggestedPoints: 15, room: 'General', category: 'Pet Care' },
  ],
};
```

### Full Chore Definitions (replacing M1's choresPreview.ts)
```typescript
// src/mocks/chores.ts
import { addDays, subDays, format } from 'date-fns'; // install date-fns

export type ScheduleType = 'recurring' | 'one_time' | 'on_request';
export type RecurrencePattern = 'daily' | 'weekly' | 'bi_weekly' | 'monthly';
export type ChoreStatus = 'pending' | 'in_progress' | 'awaiting_approval' | 'approved' | 'rejected';

export interface ChecklistItem {
  id: string;
  description: string;
  order: number;
}

export interface MonthlyRule {
  days_of_month: number[]; // [1, 15] = 1st and 15th of every month (1-28)
}

export interface ChoreAssignment {
  profileId: string;
  rotationOrder: number;
  timesAssigned: number;
  lastAssigned: string | null;
}

export interface Chore {
  id: string;
  name: string;
  description: string;
  effortLevel: 1 | 2 | 3;
  rewardPoints: number;
  requiresPhoto: boolean;
  requiresApproval: boolean;
  scheduleType: ScheduleType;
  recurrencePattern: RecurrencePattern | null;
  recurrenceDays: number[]; // 0=Mon..6=Sun
  monthlyRules: MonthlyRule[];
  recurrenceInterval: number;
  completeByTime: string; // "HH:mm"
  room: string;
  category: string;
  isActive: boolean;
  checklist: ChecklistItem[];
  assignments: ChoreAssignment[];
  createdAt: string;
}

export interface ChoreInstance {
  id: string;
  choreId: string;
  choreName: string;
  choreDescription: string;
  effortLevel: 1 | 2 | 3;
  rewardPoints: number;
  requiresPhoto: boolean;
  requiresApproval: boolean;
  assignedTo: string; // profileId
  dueDate: string; // 'YYYY-MM-DD'
  dueTime: string; // 'HH:mm'
  status: ChoreStatus;
  room: string;
  category: string;
  checklist: ChecklistItem[];
  checklistCompleted: Record<string, boolean>;
  photos: string[]; // mock URLs
  rejectionFeedback: string;
  xpAwarded: number;
  startedAt: string | null;
  completedAt: string | null;
  approvedAt: string | null;
}

const today = format(new Date(), 'yyyy-MM-dd');
const yesterday = format(subDays(new Date(), 1), 'yyyy-MM-dd');
const tomorrow = format(addDays(new Date(), 1), 'yyyy-MM-dd');
const dayAfter = format(addDays(new Date(), 2), 'yyyy-MM-dd');

// --- Chore definitions (the "templates" that exist in the household) ---
export const mockChores: Chore[] = [
  {
    id: 'c-001',
    name: 'Clean Kitchen',
    description: 'Wipe counters, clean sink, sweep floor',
    effortLevel: 2,
    rewardPoints: 20,
    requiresPhoto: true,
    requiresApproval: true,
    scheduleType: 'recurring',
    recurrencePattern: 'weekly',
    recurrenceDays: [0, 3], // Monday & Thursday
    monthlyRules: [],
    recurrenceInterval: 1,
    completeByTime: '18:00',
    room: 'Kitchen',
    category: 'Cleaning',
    isActive: true,
    checklist: [
      { id: 'cl-001', description: 'Wipe all counters', order: 0 },
      { id: 'cl-002', description: 'Clean sink and faucet', order: 1 },
      { id: 'cl-003', description: 'Sweep and mop floor', order: 2 },
      { id: 'cl-004', description: 'Take out kitchen trash', order: 3 },
    ],
    assignments: [
      { profileId: 'p-003', rotationOrder: 0, timesAssigned: 12, lastAssigned: yesterday },
      { profileId: 'p-004', rotationOrder: 1, timesAssigned: 11, lastAssigned: null },
    ],
    createdAt: '2026-01-15T10:00:00Z',
  },
  {
    id: 'c-002',
    name: 'Make Bed',
    description: '',
    effortLevel: 1,
    rewardPoints: 5,
    requiresPhoto: false,
    requiresApproval: false,
    scheduleType: 'recurring',
    recurrencePattern: 'daily',
    recurrenceDays: [],
    monthlyRules: [],
    recurrenceInterval: 1,
    completeByTime: '09:00',
    room: 'Bedroom',
    category: 'General',
    isActive: true,
    checklist: [],
    assignments: [
      { profileId: 'p-003', rotationOrder: 0, timesAssigned: 30, lastAssigned: today },
      { profileId: 'p-004', rotationOrder: 0, timesAssigned: 28, lastAssigned: today },
    ],
    createdAt: '2026-01-15T10:00:00Z',
  },
  {
    id: 'c-003',
    name: 'Take Out Trash',
    description: 'Take kitchen and bathroom trash to outdoor bin',
    effortLevel: 1,
    rewardPoints: 10,
    requiresPhoto: false,
    requiresApproval: true,
    scheduleType: 'recurring',
    recurrencePattern: 'weekly',
    recurrenceDays: [1, 4], // Tuesday & Friday
    monthlyRules: [],
    recurrenceInterval: 1,
    completeByTime: '20:00',
    room: 'General',
    category: 'General',
    isActive: true,
    checklist: [],
    assignments: [
      { profileId: 'p-003', rotationOrder: 0, timesAssigned: 8, lastAssigned: null },
      { profileId: 'p-004', rotationOrder: 1, timesAssigned: 7, lastAssigned: null },
    ],
    createdAt: '2026-01-20T10:00:00Z',
  },
  {
    id: 'c-004',
    name: 'Vacuum Living Room',
    description: 'Vacuum all carpet areas, move furniture if needed',
    effortLevel: 3,
    rewardPoints: 30,
    requiresPhoto: true,
    requiresApproval: true,
    scheduleType: 'recurring',
    recurrencePattern: 'weekly',
    recurrenceDays: [5], // Saturday
    monthlyRules: [],
    recurrenceInterval: 1,
    completeByTime: '17:00',
    room: 'Living Room',
    category: 'Cleaning',
    isActive: true,
    checklist: [
      { id: 'cl-010', description: 'Move small furniture out of the way', order: 0 },
      { id: 'cl-011', description: 'Vacuum all carpet areas', order: 1 },
      { id: 'cl-012', description: 'Vacuum under couch cushions', order: 2 },
    ],
    assignments: [
      { profileId: 'p-003', rotationOrder: 0, timesAssigned: 3, lastAssigned: null },
    ],
    createdAt: '2026-01-25T10:00:00Z',
  },
  {
    id: 'c-005',
    name: 'Fold Laundry',
    description: 'Fold clean laundry from dryer and put away',
    effortLevel: 2,
    rewardPoints: 15,
    requiresPhoto: false,
    requiresApproval: true,
    scheduleType: 'recurring',
    recurrencePattern: 'bi_weekly',
    recurrenceDays: [6], // Sunday
    monthlyRules: [],
    recurrenceInterval: 2,
    completeByTime: '17:00',
    room: 'General',
    category: 'Laundry',
    isActive: true,
    checklist: [],
    assignments: [
      { profileId: 'p-004', rotationOrder: 0, timesAssigned: 4, lastAssigned: null },
    ],
    createdAt: '2026-02-01T10:00:00Z',
  },
  {
    id: 'c-006',
    name: 'Deep Clean Bathroom',
    description: 'Full bathroom deep clean — scrub tub, toilet, sink, floor, mirrors',
    effortLevel: 3,
    rewardPoints: 40,
    requiresPhoto: true,
    requiresApproval: true,
    scheduleType: 'recurring',
    recurrencePattern: 'monthly',
    recurrenceDays: [],
    monthlyRules: [{ days_of_month: [1] }], // 1st of every month
    recurrenceInterval: 1,
    completeByTime: '16:00',
    room: 'Bathroom',
    category: 'Cleaning',
    isActive: true,
    checklist: [
      { id: 'cl-020', description: 'Scrub bathtub/shower', order: 0 },
      { id: 'cl-021', description: 'Clean toilet inside and out', order: 1 },
      { id: 'cl-022', description: 'Wipe sink and counter', order: 2 },
      { id: 'cl-023', description: 'Clean mirrors', order: 3 },
      { id: 'cl-024', description: 'Mop floor', order: 4 },
    ],
    assignments: [
      { profileId: 'p-003', rotationOrder: 0, timesAssigned: 1, lastAssigned: null },
      { profileId: 'p-004', rotationOrder: 1, timesAssigned: 1, lastAssigned: null },
    ],
    createdAt: '2026-02-01T10:00:00Z',
  },
  {
    id: 'c-007',
    name: 'Wash Car',
    description: 'Wash exterior, clean windows, vacuum interior',
    effortLevel: 3,
    rewardPoints: 35,
    requiresPhoto: true,
    requiresApproval: true,
    scheduleType: 'on_request',
    recurrencePattern: null,
    recurrenceDays: [],
    monthlyRules: [],
    recurrenceInterval: 14, // ideal interval: every 2 weeks
    completeByTime: '17:00',
    room: 'Outdoor',
    category: 'Outdoor',
    isActive: true,
    checklist: [],
    assignments: [], // No default assignment — assigned at request time
    createdAt: '2026-02-05T10:00:00Z',
  },
  {
    id: 'c-008',
    name: 'Clean Bathroom',
    description: 'Wipe counters, clean toilet, sweep floor',
    effortLevel: 2,
    rewardPoints: 20,
    requiresPhoto: false,
    requiresApproval: true,
    scheduleType: 'on_request',
    recurrencePattern: null,
    recurrenceDays: [],
    monthlyRules: [],
    recurrenceInterval: 7, // ideal interval: weekly
    completeByTime: '17:00',
    room: 'Bathroom',
    category: 'Cleaning',
    isActive: true,
    checklist: [],
    assignments: [],
    createdAt: '2026-02-05T10:00:00Z',
  },
  {
    id: 'c-009',
    name: 'Organize Garage',
    description: 'Sort tools, sweep floor, organize shelves',
    effortLevel: 3,
    rewardPoints: 35,
    requiresPhoto: true,
    requiresApproval: true,
    scheduleType: 'one_time',
    recurrencePattern: null,
    recurrenceDays: [],
    monthlyRules: [],
    recurrenceInterval: 0,
    completeByTime: '17:00',
    room: 'Garage',
    category: 'Organization',
    isActive: true,
    checklist: [
      { id: 'cl-030', description: 'Sort all tools into bins', order: 0 },
      { id: 'cl-031', description: 'Sweep garage floor', order: 1 },
      { id: 'cl-032', description: 'Organize shelves', order: 2 },
    ],
    assignments: [
      { profileId: 'p-004', rotationOrder: 0, timesAssigned: 0, lastAssigned: null },
    ],
    createdAt: '2026-02-20T10:00:00Z',
  },
];

// --- Chore instances (specific occurrences with status) ---
export const mockChoreInstances: ChoreInstance[] = [
  // TODAY - Emma's chores
  {
    id: 'ci-001', choreId: 'c-001', choreName: 'Clean Kitchen',
    choreDescription: 'Wipe counters, clean sink, sweep floor',
    effortLevel: 2, rewardPoints: 20, requiresPhoto: true, requiresApproval: true,
    assignedTo: 'p-003', dueDate: today, dueTime: '18:00', status: 'pending',
    room: 'Kitchen', category: 'Cleaning',
    checklist: [
      { id: 'cl-001', description: 'Wipe all counters', order: 0 },
      { id: 'cl-002', description: 'Clean sink and faucet', order: 1 },
      { id: 'cl-003', description: 'Sweep and mop floor', order: 2 },
      { id: 'cl-004', description: 'Take out kitchen trash', order: 3 },
    ],
    checklistCompleted: {}, photos: [], rejectionFeedback: '',
    xpAwarded: 0, startedAt: null, completedAt: null, approvedAt: null,
  },
  {
    id: 'ci-002', choreId: 'c-002', choreName: 'Make Bed',
    choreDescription: '', effortLevel: 1, rewardPoints: 5,
    requiresPhoto: false, requiresApproval: false,
    assignedTo: 'p-003', dueDate: today, dueTime: '09:00', status: 'approved',
    room: 'Bedroom', category: 'General',
    checklist: [], checklistCompleted: {}, photos: [], rejectionFeedback: '',
    xpAwarded: 10, startedAt: today + 'T07:30:00Z', completedAt: today + 'T07:35:00Z',
    approvedAt: today + 'T07:35:00Z',
  },
  // TODAY - Jack's chores
  {
    id: 'ci-003', choreId: 'c-003', choreName: 'Take Out Trash',
    choreDescription: 'Take kitchen and bathroom trash to outdoor bin',
    effortLevel: 1, rewardPoints: 10, requiresPhoto: false, requiresApproval: true,
    assignedTo: 'p-004', dueDate: today, dueTime: '20:00', status: 'awaiting_approval',
    room: 'General', category: 'General',
    checklist: [], checklistCompleted: {}, photos: [], rejectionFeedback: '',
    xpAwarded: 0, startedAt: today + 'T18:00:00Z', completedAt: today + 'T18:05:00Z',
    approvedAt: null,
  },
  {
    id: 'ci-004', choreId: 'c-002', choreName: 'Make Bed',
    choreDescription: '', effortLevel: 1, rewardPoints: 5,
    requiresPhoto: false, requiresApproval: false,
    assignedTo: 'p-004', dueDate: today, dueTime: '09:00', status: 'in_progress',
    room: 'Bedroom', category: 'General',
    checklist: [], checklistCompleted: {}, photos: [], rejectionFeedback: '',
    xpAwarded: 0, startedAt: today + 'T08:00:00Z', completedAt: null, approvedAt: null,
  },
  // TODAY - Dad's chore (admin can have chores too)
  {
    id: 'ci-005', choreId: 'c-001', choreName: 'Clean Kitchen',
    choreDescription: 'Wipe counters, clean sink, sweep floor',
    effortLevel: 2, rewardPoints: 20, requiresPhoto: true, requiresApproval: true,
    assignedTo: 'p-002', dueDate: today, dueTime: '18:00', status: 'pending',
    room: 'Kitchen', category: 'Cleaning',
    checklist: [
      { id: 'cl-001', description: 'Wipe all counters', order: 0 },
      { id: 'cl-002', description: 'Clean sink and faucet', order: 1 },
      { id: 'cl-003', description: 'Sweep and mop floor', order: 2 },
      { id: 'cl-004', description: 'Take out kitchen trash', order: 3 },
    ],
    checklistCompleted: {}, photos: [], rejectionFeedback: '',
    xpAwarded: 0, startedAt: null, completedAt: null, approvedAt: null,
  },
  // YESTERDAY - Completed chores
  {
    id: 'ci-010', choreId: 'c-004', choreName: 'Vacuum Living Room',
    choreDescription: 'Vacuum all carpet areas, move furniture if needed',
    effortLevel: 3, rewardPoints: 30, requiresPhoto: true, requiresApproval: true,
    assignedTo: 'p-003', dueDate: yesterday, dueTime: '17:00', status: 'approved',
    room: 'Living Room', category: 'Cleaning',
    checklist: [
      { id: 'cl-010', description: 'Move small furniture out of the way', order: 0 },
      { id: 'cl-011', description: 'Vacuum all carpet areas', order: 1 },
      { id: 'cl-012', description: 'Vacuum under couch cushions', order: 2 },
    ],
    checklistCompleted: { 'cl-010': true, 'cl-011': true, 'cl-012': true },
    photos: ['https://placeholder.co/300x400/png?text=Vacuumed'],
    rejectionFeedback: '',
    xpAwarded: 45, startedAt: yesterday + 'T14:00:00Z',
    completedAt: yesterday + 'T14:30:00Z', approvedAt: yesterday + 'T15:00:00Z',
  },
  {
    id: 'ci-011', choreId: 'c-002', choreName: 'Make Bed',
    choreDescription: '', effortLevel: 1, rewardPoints: 5,
    requiresPhoto: false, requiresApproval: false,
    assignedTo: 'p-003', dueDate: yesterday, dueTime: '09:00', status: 'approved',
    room: 'Bedroom', category: 'General',
    checklist: [], checklistCompleted: {}, photos: [], rejectionFeedback: '',
    xpAwarded: 10, startedAt: yesterday + 'T07:20:00Z',
    completedAt: yesterday + 'T07:25:00Z', approvedAt: yesterday + 'T07:25:00Z',
  },
  {
    id: 'ci-012', choreId: 'c-003', choreName: 'Take Out Trash',
    choreDescription: '', effortLevel: 1, rewardPoints: 10,
    requiresPhoto: false, requiresApproval: true,
    assignedTo: 'p-003', dueDate: yesterday, dueTime: '20:00', status: 'rejected',
    room: 'General', category: 'General',
    checklist: [], checklistCompleted: {}, photos: [],
    rejectionFeedback: 'Recycling bin was still full — please sort recycling too',
    xpAwarded: 0, startedAt: yesterday + 'T19:00:00Z',
    completedAt: yesterday + 'T19:05:00Z', approvedAt: null,
  },
  // TOMORROW - Upcoming
  {
    id: 'ci-020', choreId: 'c-003', choreName: 'Take Out Trash',
    choreDescription: 'Take kitchen and bathroom trash to outdoor bin',
    effortLevel: 1, rewardPoints: 10, requiresPhoto: false, requiresApproval: true,
    assignedTo: 'p-004', dueDate: tomorrow, dueTime: '20:00', status: 'pending',
    room: 'General', category: 'General',
    checklist: [], checklistCompleted: {}, photos: [], rejectionFeedback: '',
    xpAwarded: 0, startedAt: null, completedAt: null, approvedAt: null,
  },
  {
    id: 'ci-021', choreId: 'c-002', choreName: 'Make Bed',
    choreDescription: '', effortLevel: 1, rewardPoints: 5,
    requiresPhoto: false, requiresApproval: false,
    assignedTo: 'p-003', dueDate: tomorrow, dueTime: '09:00', status: 'pending',
    room: 'Bedroom', category: 'General',
    checklist: [], checklistCompleted: {}, photos: [], rejectionFeedback: '',
    xpAwarded: 0, startedAt: null, completedAt: null, approvedAt: null,
  },
  // DAY AFTER TOMORROW
  {
    id: 'ci-030', choreId: 'c-001', choreName: 'Clean Kitchen',
    choreDescription: 'Wipe counters, clean sink, sweep floor',
    effortLevel: 2, rewardPoints: 20, requiresPhoto: true, requiresApproval: true,
    assignedTo: 'p-004', dueDate: dayAfter, dueTime: '18:00', status: 'pending',
    room: 'Kitchen', category: 'Cleaning',
    checklist: [
      { id: 'cl-001', description: 'Wipe all counters', order: 0 },
      { id: 'cl-002', description: 'Clean sink and faucet', order: 1 },
      { id: 'cl-003', description: 'Sweep and mop floor', order: 2 },
      { id: 'cl-004', description: 'Take out kitchen trash', order: 3 },
    ],
    checklistCompleted: {}, photos: [], rejectionFeedback: '',
    xpAwarded: 0, startedAt: null, completedAt: null, approvedAt: null,
  },
];
```

---

## 7. Zustand Stores (New + Updated)

```typescript
// src/stores/choreStore.ts — NEW
// Manages: chores (definitions), choreInstances, filters, sort preferences
// State:
//   chores: Chore[]
//   choreInstances: ChoreInstance[]
//   activeTab: 'today' | 'upcoming' | 'completed'
//   sortBy: 'all' | 'room' | 'category'
//   searchQuery: string
// Actions:
//   setActiveTab, setSortBy, setSearchQuery
//   startChore(instanceId) → sets status to in_progress
//   completeChore(instanceId, checklistCompleted, photos) → sets to awaiting_approval or approved
//   unmarkChore(instanceId) → resets to in_progress
//   redoChore(instanceId) → resets to in_progress (after rejection)
//   approveChore(instanceId) → admin action, sets to approved
//   rejectChore(instanceId, feedback) → admin action, sets to rejected
//   createChore(chore) → adds to chores list
//   updateChore(choreId, updates) → updates chore definition
//   deleteChore(choreId) → removes chore
//   toggleAssignment(choreId, profileId) → add/remove assignment
//   requestChore(choreId, profileId) → creates new instance for on-request chore
//   getInstancesForDate(date) → filter instances by due_date
//   getInstancesForProfile(profileId) → filter instances by assignedTo
//   getInstancesForDateRange(start, end) → filter for calendar views

// src/stores/calendarStore.ts — NEW
// Manages: calendar view state, selected date, view mode, group mode
// State:
//   viewMode: 'month' | 'week' | 'day'
//   selectedDate: string (YYYY-MM-DD)
//   currentMonth: { year: number, month: number }
//   groupBy: 'all' | 'child' | 'chore'
//   chartZoom: number (days visible)
// Actions:
//   setViewMode, setSelectedDate, navigateMonth(+1/-1), navigateWeek(+1/-1)
//   setGroupBy, zoomIn, zoomOut

// src/stores/profileStore.ts — UPDATE from M1
// Add: calendarProfileColors map (profileId → color string)
// The existing profiles already have id/name/role — just add color mapping
```

---

## 8. New Components

```
src/components/chores/
  ChoreCard.tsx         — Enhanced from M1. Shows name, effort, room, status, time, points, avatar.
                          Supports compact mode (for calendar) and full mode (for My Chores list).
  ChoreStatusBadge.tsx  — Colored status pill (Pending/In Progress/Awaiting/Approved/Rejected/Overdue).
  EffortDots.tsx        — 1-3 colored dots showing effort level.
  ChecklistView.tsx     — Interactive checklist with checkboxes. Used in detail + completion popup.
  PhotoCapture.tsx      — Camera/gallery picker with thumbnail previews. Uses expo-image-picker.
  SchedulePreview.tsx   — Horizontal scrollable timeline strip showing assignment forecast dots.
  ChoreForm.tsx         — Shared form component used by Create and Edit screens.
  SuggestionPicker.tsx  — Dropdown for selecting chore preset suggestions.
  AssignmentGrid.tsx    — The core grid: chores × users with checkmark cells.
  AssigneeModal.tsx     — Modal with avatar checkbox list for selecting assignees.
  RecurrenceConfig.tsx  — Schedule configuration sub-form (daily/weekly/bi-weekly/monthly).
  MonthlyDayPicker.tsx — Day-of-month grid (1-28) with multi-select checkboxes.

src/components/calendar/
  CalendarMonth.tsx     — Month grid with date cells and chore dots.
  CalendarWeek.tsx      — 7-day column layout with stacked chore cards.
  CalendarDay.tsx       — Single day timeline with hour markers.
  ChoreChart.tsx        — Gantt-style forecast grid (Group by child / Group by chore).
  DateCell.tsx          — Individual calendar day cell with dot indicators.
  DayDetailPanel.tsx    — Expandable panel showing chore instances for selected day.
```

---

## 9. M1 Integration Points (Updates to Existing Screens)

1. **Home Dashboard** (`app/(app)/index.tsx`):
   - Chore cards now navigate to `chores/[id]` (was: toast "Coming soon")
   - Quick action "Calendar" now navigates to `calendar/index.tsx` (was: placeholder)
   - Quick action "Request" now navigates to `chores/request.tsx` (was: placeholder)
   - Today's chore data now comes from `choreStore` instead of `choresPreview.ts`

2. **Bottom Tab** (`app/(app)/_layout.tsx`):
   - Tab 2 "My Chores" now routes to `chores/index.tsx` (real screen)

3. **Admin Settings Home** (`app/(admin)/index.tsx`):
   - "Manage Chores" card navigates to `admin/chores/index.tsx` (was: placeholder)
   - "Assign Chores" card navigates to `admin/chores/assign.tsx` (was: placeholder)

4. **Notification Center** (unchanged, but chore-related notifications will eventually deep-link to detail screens — for now just mark as read)

---

## 10. Claude Code Prompt

Use this prompt to kick off the build:

```
## Sprint M2: Chores + Calendar — HouseHeld

You are building the second sprint of HouseHeld. M1 (Auth + Profiles + Home) is
already complete. You are adding chore management, chore completion, admin chore
creation/assignment, and calendar views.

### CRITICAL RULES:
- ALL MOCK DATA — no API calls, no backend integration
- Use the SAME design tokens from M1 (Colors, Typography, Spacing, BorderRadius, Shadows)
- Use Zustand for state management (add new stores, don't break existing ones)
- Use Expo Router file-based routing
- Use expo-image-picker for photo capture in chore completion
- Install date-fns for date manipulation in calendar views
- Reuse M1 components (Button, Card, Avatar, Badge, TabBar, Modal, EmptyState, etc.)
- Minimum touch target: 44px
- Handle safe area insets properly
- Admin screens are behind the existing PIN gate from M1

### WHAT'S ALREADY BUILT (M1):
- Auth flow (login/register/profile selection)
- Home dashboard with chore preview cards (update to use new mock data + navigate to detail)
- Bottom tab navigation (update Tab 2 from placeholder to real My Chores screen)
- Admin PIN gate + Admin Settings Home (update Manage Chores + Assign Chores links)
- Component library: Button, Card, Avatar, Badge, TabBar, Modal, EmptyState, Toast, etc.
- Zustand stores: authStore, profileStore, notificationStore

### SCREENS TO BUILD (in order):

1. **My Chores Tab** (app/(app)/chores/index.tsx)
   Replace M1 placeholder. Three sub-tabs: Today/Upcoming/Completed.
   Sort options: All/By Room/By Category. Progress bar on Today tab.
   Chore cards with status indicators (pending/in_progress/awaiting/approved/rejected/overdue).
   Tap → chore detail. Admin profiles see all family chores.

2. **Chore Detail Screen** (app/(app)/chores/[id].tsx)
   Full chore info + completion flow. Status banner at top.
   Detail card with room, category, effort, points, due time, schedule, assignee.
   Interactive checklist section (if chore has checklist items).
   Photo section (if requires photo) — camera/gallery via expo-image-picker.
   Action buttons: Start → Mark Complete → Awaiting Approval → Approved.
   Completion popup for chores with checklist/photo requirements.

3. **Request Chores** (app/(app)/chores/request.tsx)
   Available on-demand chores with point values + Request buttons.
   Custom Request section with name/description form.

4. **Daily Overview** (app/(app)/chores/daily-overview.tsx)
   Today's schedule with time-ordered chore list + progress ring.
   Yesterday's recap with completion stats + points earned.
   Active streak display.

5. **Admin: Manage Chores** (app/(admin)/chores/index.tsx)
   List all household chores. Filter: All/Active/Paused. Search by name.
   Swipe actions: Edit, Pause, Delete. Quick Add from suggestions section.

6. **Admin: Create Chore** (app/(admin)/chores/create.tsx)
   Suggestion box dropdown (presets by category that auto-fill fields).
   Form: Name, Description, Room, Category, Effort, Points, Photo toggle,
   Checklist items (reorderable), Schedule type (Recurring/One-Time/On-Request).
   Recurring config: Daily (interval), Weekly (day checkboxes), Bi-Weekly,
   Monthly (day-of-month grid: 1-28 checkboxes, multiple days selectable).
   Schedule preview strip showing next 14 days assignment dots.

7. **Admin: Assign Chores** (app/(admin)/chores/assign.tsx)
   Grid: chores as rows × users as columns × checkmark cells.
   Tab toggle: Scheduled / Request Only.
   Expandable chore detail in grid. Assignment type indicators.
   Rotation config when 2+ assignees (Same schedule / Rotate toggle).

8. **Calendar: Month View** (app/(app)/calendar/index.tsx)
   View toggle: Month/Week/Day. Group by: All/Child/Chore.
   Month grid with colored chore dots. Tap day → detail panel.

9. **Calendar: Week View** (same route, week mode)
   7 columns with stacked compact chore cards. Color-coded by assignee.

10. **Calendar: Day View** (same route, day mode)
    Timeline layout with hour markers. Chore blocks at due times.

11. **Chore Chart** (app/(app)/calendar/chart.tsx)
    Gantt-style: Group by child / Group by chore.
    Horizontally scrollable date timeline. User/chore rows with checkboxes.
    Zoom in/out. Expandable chore headers with details.

### NEW MOCK DATA:
- 9 chore definitions covering all schedule types (daily, weekly, bi-weekly, monthly, one-time, on-request)
- 12+ chore instances across today/yesterday/tomorrow with varied statuses
- Chore templates library (50+ suggestions organized by room category)
- Use date-fns for dynamic date calculations (today, tomorrow, yesterday, etc.)

### NEW ZUSTAND STORES:
- choreStore.ts: chores, instances, CRUD actions, status transitions, filtering
- calendarStore.ts: view mode, selected date, month navigation, group by

### UPDATE EXISTING:
- Home dashboard: chore cards navigate to chores/[id], quick actions work
- Bottom tabs: Tab 2 is real My Chores screen
- Admin home: Manage Chores + Assign Chores navigate to real screens

### CHORE STATUS COLORS (use existing design tokens):
- pending → textTertiary (#94A3B8)
- in_progress → primary (#2563EB)
- awaiting_approval → warning (#f59e0b)
- approved → success (#22c55e)
- rejected → error (#ef4444)
- overdue → accent (#eb2563)

### EFFORT LEVEL DISPLAY:
- Level 1 (Easy): ● ○ ○ in success green
- Level 2 (Medium): ● ● ○ in warning yellow
- Level 3 (Hard): ● ● ● in error red

### CALENDAR PROFILE COLORS:
- Mom (#ec4899 pink), Dad (#2563EB blue), Emma (#f59e0b gold), Jack (#22c55e green)
```

---

## 11. Completion Checklist

### My Chores Tab
- [ ] Three sub-tabs working: Today, Upcoming, Completed
- [ ] Sort toggles: All / By Room / By Category — groups chore cards correctly
- [ ] Today tab shows progress bar (X of Y complete)
- [ ] Chore cards show: name, effort dots (colored), room tag, due time, points, status
- [ ] Status indicators: colored left border + badge text for all 6 states
- [ ] Tap chore card → navigates to Chore Detail screen
- [ ] Upcoming tab grouped by date with future chore instances
- [ ] Completed tab shows last 7 days with completion status
- [ ] Empty states for all three tabs
- [ ] Admin profiles see all family members' chores (member profiles see only their own)

### Chore Detail + Completion
- [ ] Status banner at top (color changes per status)
- [ ] Detail card: room, category, effort, points, due time, schedule description, assignee
- [ ] Checklist section with interactive checkboxes (for chores with checklist)
- [ ] Photo section with camera/gallery picker (for chores requiring photo)
- [ ] Multi-photo support (up to 3 photos)
- [ ] Action buttons change per status (Start → Complete → Unmark, etc.)
- [ ] Completion popup enforces checklist + photo requirements before submit
- [ ] Simple chores (no checklist, no photo) complete directly
- [ ] Chores with points show "Pending Approval" after completion
- [ ] Rejected chores show feedback text + Redo button

### Request Chores
- [ ] Available on-demand chores list with point values and Request buttons
- [ ] Custom Request section with name/description form
- [ ] Request confirmation dialog
- [ ] Empty state when no chores available

### Daily Overview
- [ ] Today's chore list in time order with progress ring
- [ ] Yesterday's recap with completion stats and points
- [ ] Active streak display

### Admin: Manage Chores
- [ ] List all chores with schedule type badge, effort, room, assignee count
- [ ] Filter tabs: All/Active/Paused
- [ ] Search by name
- [ ] Tap → navigate to detail edit
- [ ] "+" button → navigate to Create Chore

### Admin: Create/Edit Chore
- [ ] Suggestion box auto-fills form fields from preset
- [ ] All form fields: name, description, room, category, effort, points, photo toggle
- [ ] Checklist items: add, reorder, delete
- [ ] Schedule type toggle: Recurring / One-Time / On-Request
- [ ] Daily recurrence: interval input ("Every X days")
- [ ] Weekly recurrence: day-of-week toggles (Mon-Sun), at least 1 required
- [ ] Bi-Weekly: same as weekly but 2-week interval
- [ ] Monthly: day-of-month grid (1-28 checkboxes), at least 1 required
- [ ] One-Time: date + time pickers
- [ ] On-Request: ideal interval input
- [ ] Schedule preview strip shows next 14 days with assignment dots
- [ ] Points > 0 auto-enables approval with info text
- [ ] Validation: name required, schedule config required

### Admin: Assign Chores
- [ ] Grid layout: chores × users with checkmark cells
- [ ] Tab toggle: Scheduled / Request Only
- [ ] Sort options: Alphabetical, Recently Used, By Room, By Category
- [ ] Tappable checkmarks to toggle assignments
- [ ] Expandable chore row showing details
- [ ] Multi-assignee → Same schedule / Rotate toggle appears
- [ ] Request Only tab shows "times assigned" counts for fairness

### Calendar Views
- [ ] Month View: grid with dots per chore instance, day tap → detail panel
- [ ] Week View: 7 columns with stacked chore cards
- [ ] Day View: timeline with hour markers and chore blocks
- [ ] View toggle (Month/Week/Day) works
- [ ] Group by toggle (All/Child/Chore) changes dot/card coloring
- [ ] Month navigation arrows work
- [ ] Today highlighted in calendar
- [ ] Empty day states

### Chore Chart (Gantt)
- [ ] Group by child: user headers with chore rows underneath
- [ ] Group by chore: chore headers with user rows underneath
- [ ] Horizontally scrollable date timeline (~14-30 days)
- [ ] Checkboxes at date/user/chore intersections
- [ ] Zoom in/out buttons adjust day density
- [ ] Pinned left column (names) while dates scroll
- [ ] Expandable chore headers show details

### Integration with M1
- [ ] Home dashboard chore cards navigate to chore detail (not toast)
- [ ] Home quick action Calendar navigates to calendar
- [ ] Home quick action Request navigates to request chores
- [ ] Bottom Tab 2 "My Chores" loads real screen (not placeholder)
- [ ] Admin home "Manage Chores" navigates to real screen
- [ ] Admin home "Assign Chores" navigates to real screen
- [ ] All M1 screens still work correctly (no regressions)

### Design Consistency
- [ ] All screens use M1 design tokens (colors, typography, spacing, shadows)
- [ ] Consistent card styling with M1 cards
- [ ] Consistent button styling (primary/secondary/outline)
- [ ] Consistent modal/bottom sheet styling
- [ ] Touch targets minimum 44px throughout
- [ ] Safe area insets on all screens
- [ ] Works on both iOS and Android simulators
