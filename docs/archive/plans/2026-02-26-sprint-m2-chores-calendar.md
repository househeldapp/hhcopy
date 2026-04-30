# Sprint M2: Chores + Calendar Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build chore management, chore completion, admin chore creation/assignment, and calendar views — all mock data, no backend.

**Architecture:** Zustand stores (choreStore, calendarStore) + file-based Expo Router screens + shared chore components. Builds on M1's design system, component library, and existing stores.

**Tech Stack:** React Native (Expo 54), Expo Router 6, Zustand 5, date-fns, expo-image-picker, TypeScript

**Reference Doc:** SPRINT_M2_EXECUTION.md (full spec with screen details, mock data, types)

---

## Task 1: Foundation — Types, Mock Data, Dependencies

**Files:**
- Modify: `mobile/src/types/index.ts` — Add all M2 types (Chore, ChoreInstance, ChecklistItem, etc.)
- Create: `mobile/src/mocks/chores.ts` — 9 chore definitions + 12 chore instances (copy from SPRINT_M2_EXECUTION.md Section 6)
- Create: `mobile/src/mocks/choreTemplates.ts` — 50+ chore templates by room category
- Modify: `mobile/src/mocks/index.ts` — Re-export new mocks

**Steps:**
1. Install date-fns and expo-image-picker: `cd mobile && npx expo install expo-image-picker && npm install date-fns --legacy-peer-deps`
2. Add M2 types to `src/types/index.ts`: ScheduleType, RecurrencePattern, ChecklistItem, MonthlyRule, ChoreAssignment, Chore (full definition), ChoreInstance (full with photos/checklist/rejection). Update ChoreStatus to include 'rejected'. Keep existing M1 types unchanged.
3. Create `src/mocks/chores.ts` — copy the 9 mockChores and 12+ mockChoreInstances from SPRINT_M2_EXECUTION.md Section 6 verbatim. Uses date-fns for today/yesterday/tomorrow.
4. Create `src/mocks/choreTemplates.ts` — copy the choreTemplates Record from SPRINT_M2_EXECUTION.md Section 6 (Kitchen, Bathroom, Bedroom, Living Room, Outdoor, General categories).
5. Update `src/mocks/index.ts` to re-export new mock files.
6. Run prettier + type-check to verify.
7. Commit: `feat(m2): add chore types, mock data, and dependencies`

---

## Task 2: Zustand Stores — choreStore + calendarStore

**Files:**
- Create: `mobile/src/stores/choreStore.ts`
- Create: `mobile/src/stores/calendarStore.ts`
- Modify: `mobile/src/stores/index.ts` — Re-export new stores

**Steps:**
1. Create `choreStore.ts` with state and actions as specified in SPRINT_M2_EXECUTION.md Section 7:
   - State: chores, choreInstances, activeTab, sortBy, searchQuery
   - Actions: loadMockData, setActiveTab, setSortBy, setSearchQuery, startChore, completeChore, unmarkChore, redoChore, approveChore, rejectChore, createChore, updateChore, deleteChore, toggleAssignment, requestChore
   - Selectors: getInstancesForDate, getInstancesForProfile, getInstancesForDateRange, getTodayInstances, getUpcomingInstances, getCompletedInstances
2. Create `calendarStore.ts`:
   - State: viewMode, selectedDate, currentMonth, groupBy, chartZoom
   - Actions: setViewMode, setSelectedDate, navigateMonth, navigateWeek, setGroupBy, zoomIn, zoomOut
3. Update `src/stores/index.ts` to re-export.
4. Run type-check.
5. Commit: `feat(m2): add choreStore and calendarStore`

---

## Task 3: Shared Chore Components

**Files:**
- Create: `mobile/src/components/chores/EffortDots.tsx`
- Create: `mobile/src/components/chores/ChoreStatusBadge.tsx`
- Create: `mobile/src/components/chores/ChoreCard.tsx` (enhanced M2 version)
- Create: `mobile/src/components/chores/ChecklistView.tsx`
- Create: `mobile/src/components/chores/PhotoCapture.tsx`
- Create: `mobile/src/components/chores/index.ts`

**Steps:**
1. **EffortDots:** 3 dots, filled count = effortLevel. Colors: 1=success, 2=warning, 3=error. Props: level (1|2|3), size?
2. **ChoreStatusBadge:** Colored pill badge. Status → color mapping from SPRINT_M2_EXECUTION.md. Props: status (ChoreStatus | 'overdue')
3. **ChoreCard (M2 enhanced):** Replace M1's simple ChoreCard. Shows: name, EffortDots, room tag, due time, points badge, ChoreStatusBadge, assigned avatar. Colored left border by status. Compact mode for calendar. Props: instance (ChoreInstance), onPress, compact?, showAssignee?
4. **ChecklistView:** Interactive checklist with checkboxes. Shows progress "2 of 4 steps done". Props: items (ChecklistItem[]), completed (Record<string, boolean>), onToggle, readOnly?
5. **PhotoCapture:** Camera/gallery picker using expo-image-picker. Thumbnail previews, "Add another" (max 3), "Retake". Props: photos (string[]), onAddPhoto, onRemovePhoto, maxPhotos?, required?
6. Create index.ts barrel export.
7. Run prettier + type-check.
8. Commit: `feat(m2): add shared chore components`

---

## Task 4: My Chores Tab Screen

**Files:**
- Rewrite: `mobile/app/(app)/chores/index.tsx` — Replace M1 placeholder

**Steps:**
1. Build My Chores screen per SPRINT_M2_EXECUTION.md Screen 1:
   - Header: "My Chores" (h2) + admin gear icon (if admin profile)
   - Sub-tab bar using existing TabBar component: Today | Upcoming | Completed
   - Sort controls: pill toggles "All" | "By Room" | "By Category"
   - Today tab: progress bar (X of Y complete) + ChoreCard list with status indicators
   - Upcoming tab: grouped by date headers (Tomorrow, date, etc.)
   - Completed tab: last 7 days with completion timestamps + approval status
   - Empty states for each tab
   - Admin sees all family chores, member sees own only
   - Tap card → navigate to `chores/[id]`
2. Wire up to choreStore (getTodayInstances, etc.)
3. Run prettier + type-check.
4. Commit: `feat(m2): build My Chores tab with Today/Upcoming/Completed`

---

## Task 5: Chore Detail Screen + Completion Flow

**Files:**
- Create: `mobile/app/(app)/chores/[id].tsx`

**Steps:**
1. Build Chore Detail per SPRINT_M2_EXECUTION.md Screen 2:
   - Status banner (full-width colored bar with status text)
   - Detail card: name, description, room, category, effort, points, due time, schedule, assignee avatar+name
   - Checklist section (if has checklist): interactive ChecklistView
   - Photo section (if requires photo): PhotoCapture component
   - Action buttons (bottom fixed) change per status:
     - Pending → "Start Chore"
     - In Progress → "Mark Complete" (disabled if checklist/photo incomplete)
     - Awaiting Approval → "Unmark as Incomplete"
     - Approved → completion summary
     - Rejected → "Redo Chore" + feedback text
   - Admin overflow menu: mock approve/reject for demo
2. Build Completion Popup (bottom sheet modal, Screen 3):
   - Enforces checklist completion + photo requirements
   - "Submit for Approval" or "Mark Complete" depending on requiresApproval
   - Shows missing requirements
3. Wire up choreStore actions (startChore, completeChore, etc.)
4. Run prettier + type-check.
5. Commit: `feat(m2): build Chore Detail screen with completion flow`

---

## Task 6: Request Chores + Daily Overview Screens

**Files:**
- Create: `mobile/app/(app)/chores/request.tsx`
- Create: `mobile/app/(app)/chores/daily-overview.tsx`

**Steps:**
1. **Request Chores** (Screen 4): Available on-demand chores list with point values + "Request" buttons. Custom Request section with form modal. Confirmation dialog. Empty state.
2. **Daily Overview** (Screen 5): Today's schedule (time-ordered list + ProgressRing). Yesterday's recap (stats + chore status list). Streak section with motivational message.
3. Wire up choreStore for on-request chores and date filtering.
4. Run prettier + type-check.
5. Commit: `feat(m2): build Request Chores and Daily Overview screens`

---

## Task 7: Admin — Manage Chores Screen

**Files:**
- Create: `mobile/app/(admin)/chores/index.tsx`

**Steps:**
1. Build per SPRINT_M2_EXECUTION.md Screen 6:
   - Header: "Manage Chores" + "+" button → Create Chore
   - Filter tabs: All | Active | Paused
   - Search bar for filtering by name
   - Chore list: name, schedule type badge, effort dots, room tag, assignee count, active/paused
   - Swipe actions: Edit, Pause/Resume, Delete (use Swipeable from react-native-gesture-handler or simple buttons)
   - Tap → navigate to detail edit
   - Preset Suggestions section at bottom (expandable, grouped by category)
2. Wire up choreStore CRUD actions.
3. Run prettier + type-check.
4. Commit: `feat(m2): build Admin Manage Chores screen`

---

## Task 8: Admin — Create/Edit Chore Form

**Files:**
- Create: `mobile/src/components/chores/SuggestionPicker.tsx`
- Create: `mobile/src/components/chores/RecurrenceConfig.tsx`
- Create: `mobile/src/components/chores/MonthlyDayPicker.tsx`
- Create: `mobile/src/components/chores/SchedulePreview.tsx`
- Create: `mobile/app/(admin)/chores/create.tsx`
- Create: `mobile/app/(admin)/chores/edit/[id].tsx`

**Steps:**
1. **SuggestionPicker:** Dropdown grouped by room category. Selecting preset auto-fills form fields.
2. **RecurrenceConfig:** Sub-form for Daily (interval), Weekly (day toggles), Bi-Weekly, Monthly (MonthlyDayPicker).
3. **MonthlyDayPicker:** Grid of 1-28 with multi-select checkboxes.
4. **SchedulePreview:** Horizontal scrollable 14-day timeline strip with assignment dots.
5. **Create Chore screen** (Screen 7): Full form with sections — Basic Info, Effort & Points, Requirements (photo toggle + checklist), Schedule (RecurrenceConfig). Suggestion box at top. Validation. "Create Chore" button.
6. **Edit Chore screen:** Same form pre-filled from existing chore data. "Save Changes" button.
7. Run prettier + type-check.
8. Commit: `feat(m2): build Admin Create/Edit Chore with schedule config`

---

## Task 9: Admin — Assign Chores + Detail Edit

**Files:**
- Create: `mobile/src/components/chores/AssignmentGrid.tsx`
- Create: `mobile/app/(admin)/chores/assign.tsx`
- Create: `mobile/app/(admin)/chores/detail/[id].tsx`

**Steps:**
1. **AssignmentGrid:** Core grid component — chores as rows, users as columns, tappable checkmark cells. Expandable chore detail row. Assignment type icons (single/multiple/rotating).
2. **Assign Chores screen** (Screen 8): Tab toggle Scheduled/Request Only. Sort controls. AssignmentGrid. Multi-assignee → rotation config. "Apply" button.
3. **Detail Edit screen** (Screen 9): Accordion sections — Name & Description, Assignees, Options, Schedule. Delete button with confirmation modal.
4. Run prettier + type-check.
5. Commit: `feat(m2): build Admin Assign Chores grid and Detail Edit`

---

## Task 10: Calendar Views — Month, Week, Day

**Files:**
- Create: `mobile/src/components/calendar/CalendarMonth.tsx`
- Create: `mobile/src/components/calendar/CalendarWeek.tsx`
- Create: `mobile/src/components/calendar/CalendarDay.tsx`
- Create: `mobile/src/components/calendar/DateCell.tsx`
- Create: `mobile/src/components/calendar/DayDetailPanel.tsx`
- Create: `mobile/src/components/calendar/index.ts`
- Create: `mobile/app/(app)/calendar/index.tsx`

**Steps:**
1. **DateCell:** Day cell with date number + colored chore dots (max 3, then "+N more").
2. **CalendarMonth:** 7-column grid, today highlighted, navigation arrows, chore dots from choreStore.
3. **DayDetailPanel:** Slides up on day tap, shows chore instances for that day.
4. **CalendarWeek:** 7-column layout with stacked compact ChoreCards per day.
5. **CalendarDay:** Timeline with hour markers (6AM-11PM), chore blocks positioned at due times, "Anytime" section.
6. **Calendar screen:** View toggle (Month/Week/Day) + Group by toggle (All/Child/Chore) + navigation. Renders appropriate sub-component based on calendarStore.viewMode.
7. Wire up calendarStore for navigation and view switching.
8. Run prettier + type-check.
9. Commit: `feat(m2): build Calendar views (month, week, day)`

---

## Task 11: Chore Chart (Gantt View)

**Files:**
- Create: `mobile/src/components/calendar/ChoreChart.tsx`
- Create: `mobile/app/(app)/calendar/chart.tsx`

**Steps:**
1. **ChoreChart component:** Gantt-style grid with:
   - Group by child: user header rows → chore sub-rows with date checkboxes
   - Group by chore: chore header rows → user sub-rows
   - Horizontally scrollable date timeline (~14-30 days)
   - Pinned left column (names) during horizontal scroll
   - Zoom in/out buttons adjusting day column width
   - Expandable headers showing details
2. **Chart screen:** Header + group-by toggle + zoom controls + ChoreChart.
3. Wire up calendarStore zoom and choreStore data.
4. Run prettier + type-check.
5. Commit: `feat(m2): build Chore Chart Gantt view`

---

## Task 12: M1 Integration — Update Existing Screens

**Files:**
- Modify: `mobile/app/(app)/index.tsx` — Home dashboard updates
- Modify: `mobile/app/(app)/_layout.tsx` — Tab 2 update
- Modify: `mobile/app/(admin)/index.tsx` — Admin nav updates

**Steps:**
1. **Home Dashboard:** Replace choresPreview import with choreStore data. Chore cards navigate to `chores/[id]` (not toast). Quick action "Calendar" → `calendar/index`. Quick action "Request" → `chores/request`. Load choreStore mock data on mount.
2. **Tab Layout:** Tab 2 "My Chores" already routes to `chores/index.tsx` which is now the real screen. Verify no changes needed.
3. **Admin Home:** "Manage Chores" card → navigate to `(admin)/chores/index`. "Assign Chores" card → navigate to `(admin)/chores/assign`. Remove placeholder routing.
4. Verify all M1 screens still work (no regressions).
5. Run prettier + lint + type-check.
6. Commit: `feat(m2): integrate M2 screens with M1 navigation`

---

## Task 13: Final Polish + Verification

**Steps:**
1. Run full prettier format: `npx prettier --write "**/*.{js,jsx,ts,tsx,json,md}"`
2. Run lint: `npm run lint`
3. Run type-check: `npm run type-check`
4. Test on device via `npm start -- --tunnel --clear`
5. Verify all 13 screens render and navigate correctly
6. Verify M1 screens have no regressions
7. Fix any issues found
8. Final commit if needed
