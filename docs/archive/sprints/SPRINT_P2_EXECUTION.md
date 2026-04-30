# Sprint P2: Chore System Updates — Execution Document

**Sprint:** P2 (Phase 2, Sprint 2 of 4)
**Duration:** ~2-3 days
**Scope:** Simplify chore states, fix checklist in edit chore, add checklist step reordering, add suggested chores, fix custom room/category input
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** Phase 1 (M1–M4) + Sprint P1 complete

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors.

### Updated Chore Status Color Mapping

The current status system has: pending, in_progress, awaiting_approval, approved, rejected.

Bryson wants 6 simplified states with these colors:

```
Incomplete       → Colors.error (#ef4444)        — red
Overdue          → Colors.primaryDark (#0e3b9c)   — dark red/dark blue (distinct from incomplete)
Rejected         → Colors.warning (#f59e0b)       — yellow
Complete         → Colors.success (#22c55e)       — green
Pending          → Colors.info (#3b82f6)          — blue (awaiting approval)
Upcoming         → Colors.textTertiary (#94A3B8)  — grey (not yet due)
```

**Note on Overdue color:** Bryson said "dark red" but we don't have a dark red token. Options:
- Use `Colors.primaryDark` (#0e3b9c) for a visually distinct dark shade
- Use `Colors.error` with a darker opacity or border treatment
- The key is Overdue must be visually distinct from Incomplete

For the spec, we'll use `Colors.error` for Incomplete and a darker variant for Overdue. If `Colors.primaryDark` doesn't feel right, Claude Code can darken the error color slightly. The important thing: they must be **visually distinguishable at a glance**.

---

## 2. Item Specifications

### L2: Simplify Chore States

**The single biggest change in this sprint.** Touches multiple files across the app.

**Current state machine:**
```
pending → in_progress → awaiting_approval → approved
                                          → rejected → pending (redo)
```

**New state machine:**
```
upcoming → incomplete → awaiting_approval → complete
                      → rejected → incomplete (redo)

Any state can transition to overdue if due_date + due_time has passed and
status is incomplete or upcoming.
```

**State definitions:**

| State | Internal Value | Display Label | When | Color |
|---|---|---|---|---|
| Upcoming | `upcoming` | "Upcoming" | Chore exists but due date is in the future | Colors.textTertiary (grey) |
| Incomplete | `incomplete` | "Incomplete" | Chore is due (today or within due window) and not started/completed | Colors.error (red) |
| Overdue | `overdue` | "Overdue" | Due date + time has passed, chore not completed | Dark red variant |
| Pending | `awaiting_approval` | "Pending" | Child marked complete, awaiting admin review | Colors.info (blue) |
| Complete | `approved` | "Complete" | Admin approved (or auto-approved if no approval required) | Colors.success (green) |
| Rejected | `rejected` | "Rejected" | Admin rejected, needs redo | Colors.warning (yellow) |

**What gets removed:**
- `in_progress` status — gone entirely
- "Start Chore" button on chore detail — gone. User goes straight to "Mark Complete"
- `started_at` field in mock data — no longer needed

**What gets added:**
- `upcoming` status for future-dated chores
- `overdue` — this is a **computed state**, not a stored value. If `status === 'incomplete'` AND `dueDate + dueTime < now`, display as "Overdue" with dark red styling. The stored status remains `incomplete`.

**Files to update:**

1. **Type definitions** (`src/types/index.ts` or wherever ChoreInstance status types are defined):
   - Remove `in_progress` from status union
   - Add `upcoming` to status union
   - Keep `incomplete` (rename from `pending` if that was the old name)
   - Keep `awaiting_approval`, `approved`, `rejected`

2. **Mock data** (`src/mocks/choresPreview.ts`, `src/mocks/` chore-related files):
   - Update mock chore instances to use new status values
   - Remove any `started_at` fields
   - Add some `upcoming` status chores (future dates)
   - Add at least 1 overdue chore (past due date, status `incomplete`)

3. **Chore Store** (`src/stores/choreStore.ts`):
   - Remove `startChore` action (no more in_progress transition)
   - Update `completeChore` — goes directly from `incomplete` → `awaiting_approval` (if approval required) or `incomplete` → `approved` (if no approval needed)
   - Update `rejectChore` — goes to `incomplete` (not `pending`)
   - Add helper: `getDisplayStatus(instance)` — returns the visual status considering overdue logic:
     ```typescript
     function getDisplayStatus(instance: ChoreInstance): DisplayStatus {
       if (instance.status === 'approved') return 'complete';
       if (instance.status === 'awaiting_approval') return 'pending';
       if (instance.status === 'rejected') return 'rejected';
       if (instance.status === 'upcoming') return 'upcoming';
       // instance.status === 'incomplete'
       const dueDateTime = new Date(`${instance.dueDate}T${instance.dueTime}`);
       if (dueDateTime < new Date()) return 'overdue';
       return 'incomplete';
     }
     ```

4. **ChoreCard component** (both home and chores list versions):
   - Update status badge colors and labels to new mapping
   - Use `getDisplayStatus()` for display
   - Remove any "In Progress" badge/indicator

5. **Chore Detail screen** (`app/(app)/chores/[id].tsx`):
   - **Remove "Start Chore" button entirely**
   - When viewing an incomplete chore, the primary action is "Mark Complete" directly
   - "Mark Complete" button should be:
     - **Active** (primary color) when all requirements are met (checklist done, photo taken if required)
     - **Greyed out / disabled** when requirements are missing — show a hint text explaining what's needed: "Complete all checklist items" or "Photo required"
   - Rejected chore shows "Redo Chore" which resets to incomplete

6. **Calendar views** — update any status-based color coding to new states

7. **Approvals queue** — the status it reads is `awaiting_approval`, which stays the same. No changes needed here.

8. **Home Dashboard chore list** — update status display

---

### L5: Checklist Steps in Edit Chore

**Bug fix:** When editing a chore, there is currently no way to add, edit, or delete checklist steps. The create chore screen has checklist functionality but the edit screen doesn't.

**Files:** `app/(admin)/chores/edit/[id].tsx` or equivalent edit chore screen

**What to add:**
- The same checklist section that exists in the create chore screen
- Pre-populate with existing checklist items from the chore being edited
- Each step shows:
  - Step number (1, 2, 3...)
  - Description text
  - Delete button (X or trash icon)
- "Add Step" button at the bottom of the list
  - Tapping opens a text input (inline or modal)
  - Type step description → confirm → added to list
- Edit existing step: tap the step text to edit inline
- Save: when "Save Changes" is tapped, the updated checklist is saved to the chore in the store

**Important:** The checklist items need an `order` field. When saving, preserve the current order. This sets up for L4 (reordering) next.

---

### L4: Checklist Step Reordering

**New capability:** Users can drag to reorder checklist steps in both create and edit chore screens.

**Implementation approach:**

Option A (simpler, recommended for mock phase): **Move Up / Move Down buttons**
- Each checklist step gets small up/down arrow buttons on the right side
- Tapping up swaps with the item above, tapping down swaps with the item below
- First item has no up button, last item has no down button
- This avoids adding a drag-and-drop library dependency

Option B (richer UX): **Drag handle with react-native-draggable-flatlist**
- Add `react-native-draggable-flatlist` package
- Each checklist item gets a drag handle (≡ hamburger icon) on the left
- Long press or press-and-hold the handle to drag
- Items reorder in real time as you drag

**Recommendation:** Go with Option A (up/down buttons) for the mock data phase. It's simpler, no new dependency, and gets the job done. If Bryson wants drag-and-drop, that can be added during backend integration when we're already adding polish.

**Files:**
- Chore creation screen checklist section
- Chore edit screen checklist section (from L5 above)

**UI per checklist item:**
```
[1] Clean countertops          [↑] [↓] [✕]
[2] Wipe down appliances       [↑] [↓] [✕]
[3] Sweep floor                [↑] [↓] [✕]
[+ Add Step]
```

- Step number auto-updates when order changes
- Up/down buttons swap the item with its neighbor
- Delete (✕) removes the item and renumbers

---

### M15: Add Suggested Chores

**Files:** `src/mocks/` wherever suggested/pre-made chores are defined (likely a suggestions or templates file)

**Add these chores to the suggestion bank:**

**Bathroom suggestions:**
| Chore Name | Default Effort | Default Room | Default Category |
|---|---|---|---|
| Brush Teeth | 1 (Easy) | Bathroom | Hygiene |
| Wash Face | 1 (Easy) | Bathroom | Hygiene |
| Shower | 1 (Easy) | Bathroom | Hygiene |
| Do Makeup | 1 (Easy) | Bathroom | Hygiene |
| Brush Hair | 1 (Easy) | Bathroom | Hygiene |

**Bedroom suggestions:**
| Chore Name | Default Effort | Default Room | Default Category |
|---|---|---|---|
| Do Homework | 2 (Medium) | Bedroom | Education |

**All suggested chores:**
- `rewardPoints: 0` (per S1 — points default to 0)
- `scheduleType: 'recurring'` (default, user can change)
- `requiresPhoto: false`
- `requiresApproval: false` (no points = no auto-approval requirement)
- `checklistItems: []` (user can add their own)

---

### M16: Custom Room/Category Input Fix + Add Hygiene

**Bug fix:** Selecting "Custom" for room or category when creating a chore breaks the UI.

**Files:** Chore creation screen, chore edit screen — room and category selector components

**Current behavior (broken):** Selecting "Custom" likely shows nothing or crashes because there's no text input wired up for custom entry.

**Fix:**
1. When user selects "Custom" from the room or category dropdown/picker:
   - Show a text input field below the selector
   - Placeholder: "Enter custom room" or "Enter custom category"
   - The typed value becomes the room/category value for the chore
   - Text input should auto-focus when "Custom" is selected
2. When user selects a predefined option after having selected "Custom":
   - Hide the text input
   - Clear the custom value
   - Use the predefined value

**Add "Hygiene" to predefined categories:**
- Find the categories list (likely an array constant)
- Add "Hygiene" to it
- Also add "Education" if it doesn't already exist (for the Do Homework suggestion)

**Predefined categories should now include:**
- Cleaning, Kitchen, Laundry, Outdoor, Pet Care, Organization, Hygiene, Education, General, Custom

**Predefined rooms should now include:**
- Kitchen, Bathroom, Bedroom, Living Room, Dining Room, Garage, Yard, General, Custom

---

## 3. Claude Code Prompt

```
Phase 2, Sprint P2: Chore System Updates

Context: HouseHeld family chore app. Phase 1 (M1-M4) + Sprint P1 complete.
ALL MOCK DATA. Use ONLY existing design tokens from src/constants/ — no new
hex values. SafeAreaView from 'react-native-safe-area-context'. StatusBar
barStyle="dark-content" on all light screens.

Apply these 5 changes:

--- LARGE ITEMS ---

L2. Simplify chore states — Remove "in_progress" state entirely. Remove
    "Start Chore" button from chore detail. New states:

    - upcoming (grey, Colors.textTertiary) — due date in the future
    - incomplete (red, Colors.error) — due today or within due window,
      not completed
    - overdue (COMPUTED, not stored) — if status is 'incomplete' AND
      dueDate+dueTime has passed, display as "Overdue" with a darker
      red treatment (use Colors.error with 80% opacity background or
      a border-left accent to distinguish from incomplete)
    - awaiting_approval (blue, Colors.info) — display label "Pending"
    - approved (green, Colors.success) — display label "Complete"
    - rejected (yellow, Colors.warning) — display label "Rejected"

    Changes needed:
    a) Types: Remove 'in_progress' from status union. Add 'upcoming'.
       Keep 'incomplete' (rename 'pending' to 'incomplete' if that was
       the old stored value).
    b) Mock data: Update all chore instances. Remove started_at fields.
       Add upcoming chores (future dates). Add at least 1 overdue chore
       (past due, status 'incomplete').
    c) Chore store: Remove startChore action. completeChore goes from
       incomplete → awaiting_approval (if approval required) or
       incomplete → approved (if not). rejectChore → incomplete.
       Add getDisplayStatus(instance) helper that computes overdue.
    d) ChoreCard: Update status badges — colors and labels per new mapping.
       Use getDisplayStatus() for display. Remove "In Progress" badge.
    e) Chore detail: Remove "Start Chore" button. Primary action is
       "Mark Complete" directly. Button is ACTIVE when all requirements
       met (checklist done, photo taken if required). Button is GREYED
       OUT with hint text when requirements missing ("Complete all
       checklist items to submit" or "Photo required"). Rejected chore
       shows "Redo" which resets to incomplete.
    f) Calendar, home dashboard chore list: update status colors.
    g) Do NOT change approvals queue — it reads awaiting_approval which
       stays the same.

L5. Checklist steps in Edit Chore — BUG FIX. The edit chore screen is
    missing checklist management. Add:
    - Pre-populate with existing checklist items
    - Each step: number, description text, delete (X) button
    - "Add Step" button → text input → added to list
    - Tap step text to edit inline
    - Each item has an 'order' field
    - Save button persists updated checklist to store

L4. Checklist step reordering — In BOTH create and edit chore screens,
    add up/down arrow buttons to each checklist step for reordering:
    - Each step: [↑] [↓] [✕] buttons on the right
    - ↑ swaps with item above, ↓ swaps with item below
    - First item: no ↑ button. Last item: no ↓ button.
    - Step numbers auto-update after reorder
    - Layout per item: [number] [description text]  [↑] [↓] [✕]
    Do NOT add a drag-and-drop library. Simple up/down buttons only.

--- MEDIUM ITEMS ---

M15. Add suggested chores — Add to the chore suggestions/templates data:
     Bathroom: Brush Teeth, Wash Face, Shower, Do Makeup, Brush Hair
     (all Easy effort, Bathroom room, Hygiene category)
     Bedroom: Do Homework (Medium effort, Bedroom room, Education category)
     All with rewardPoints: 0, requiresPhoto: false,
     requiresApproval: false, checklistItems: [].

M16. Fix custom room/category — When "Custom" is selected for room or
     category in chore creation/edit:
     - Show a text input field below the selector
     - Placeholder "Enter custom room" / "Enter custom category"
     - Auto-focus the input
     - Selecting a predefined option hides the input and clears custom value
     Add "Hygiene" and "Education" to predefined categories list.
     Predefined categories: Cleaning, Kitchen, Laundry, Outdoor, Pet Care,
     Organization, Hygiene, Education, General, Custom.
     Predefined rooms: Kitchen, Bathroom, Bedroom, Living Room, Dining Room,
     Garage, Yard, General, Custom.

--- VERIFICATION ---

After all changes:
- TypeScript: 0 errors
- No new hardcoded hex colors
- Chore detail screen: no "Start Chore" button anywhere
- Chore detail screen: "Mark Complete" greyed out when requirements not met
- All 6 chore statuses render with correct colors
- Edit chore: checklist section present and functional
- Checklist reorder: up/down buttons work in both create and edit
- Custom room/category: selecting "Custom" shows text input, works correctly
- New suggested chores appear in suggestion flow
- "Hygiene" and "Education" in category list
```

---

## 4. Sprint P2 Completion Checklist

### L2: Simplified Chore States

**Status Removal:**
- [ ] `in_progress` status does NOT exist in type definitions
- [ ] No "In Progress" badge/label anywhere in the app
- [ ] No "Start Chore" button on chore detail screen
- [ ] No `started_at` field referenced in active code (may exist in types for backend compat, but not displayed)

**New Status Display:**
- [ ] Upcoming chore: grey badge, label "Upcoming"
- [ ] Incomplete chore (due today, not done): red badge, label "Incomplete"
- [ ] Overdue chore (past due, not done): darker red treatment, label "Overdue"
- [ ] Overdue is visually DISTINCT from Incomplete (different shade/treatment)
- [ ] Pending chore (awaiting approval): blue badge, label "Pending"
- [ ] Complete chore (approved): green badge, label "Complete"
- [ ] Rejected chore: yellow badge, label "Rejected"

**State Transitions:**
- [ ] Incomplete chore → tap "Mark Complete" → status becomes awaiting_approval (if approval required)
- [ ] Incomplete chore → tap "Mark Complete" → status becomes approved (if no approval required)
- [ ] Rejected chore → tap "Redo" → status resets to incomplete
- [ ] There is NO intermediate step between incomplete and completion

**Mark Complete Button:**
- [ ] Active (primary color) when ALL requirements met
- [ ] Greyed out / disabled when requirements missing
- [ ] Hint text shows what's missing ("Complete all checklist items" or "Photo required")
- [ ] Works for chores with no requirements (just tap to complete)

**Mock Data:**
- [ ] At least 1 chore with status `upcoming` (future date)
- [ ] At least 1 chore that computes as overdue (past due date, status `incomplete`)
- [ ] At least 1 chore in each other status (incomplete, awaiting_approval, approved, rejected)

**Calendar + Home:**
- [ ] Calendar view shows updated status colors
- [ ] Home dashboard chore list shows updated status badges

### L5: Checklist Steps in Edit Chore

- [ ] Edit chore screen has a "Checklist" section
- [ ] Existing checklist items pre-populated when editing a chore that has them
- [ ] Each step shows: number, description, delete button
- [ ] "Add Step" button adds a new step with text input
- [ ] Tapping step text allows inline editing
- [ ] Deleting a step removes it and renumbers remaining steps
- [ ] Save Changes persists updated checklist to store
- [ ] Editing a chore with NO checklist shows empty state with "Add Step"

### L4: Checklist Step Reordering

**Create Chore Screen:**
- [ ] Each checklist step has ↑ and ↓ buttons
- [ ] First step: no ↑ button (or disabled)
- [ ] Last step: no ↓ button (or disabled)
- [ ] Tapping ↑ swaps step with the one above
- [ ] Tapping ↓ swaps step with the one below
- [ ] Step numbers update correctly after reorder
- [ ] Delete (✕) still works alongside reorder buttons

**Edit Chore Screen:**
- [ ] Same reorder buttons present on edit screen checklist
- [ ] Reorder works on pre-populated items
- [ ] Reorder works on newly added items
- [ ] Saving preserves the new order

### M15: Suggested Chores

- [ ] "Brush Teeth" in suggestions — Easy, Bathroom, Hygiene
- [ ] "Wash Face" in suggestions — Easy, Bathroom, Hygiene
- [ ] "Shower" in suggestions — Easy, Bathroom, Hygiene
- [ ] "Do Makeup" in suggestions — Easy, Bathroom, Hygiene
- [ ] "Brush Hair" in suggestions — Easy, Bathroom, Hygiene
- [ ] "Do Homework" in suggestions — Medium, Bedroom, Education
- [ ] All new suggestions have rewardPoints: 0
- [ ] Selecting a suggestion populates the creation form correctly

### M16: Custom Room/Category Fix

**Room selector:**
- [ ] Predefined rooms include: Kitchen, Bathroom, Bedroom, Living Room, Dining Room, Garage, Yard, General, Custom
- [ ] Selecting "Custom" shows a text input field
- [ ] Text input has placeholder "Enter custom room"
- [ ] Text input auto-focuses
- [ ] Typing a value sets it as the room
- [ ] Selecting a predefined room after "Custom" hides the input and uses the predefined value
- [ ] Does NOT break/crash the UI

**Category selector:**
- [ ] Predefined categories include: Cleaning, Kitchen, Laundry, Outdoor, Pet Care, Organization, Hygiene, Education, General, Custom
- [ ] "Hygiene" is present in the list
- [ ] "Education" is present in the list
- [ ] Selecting "Custom" shows text input with placeholder "Enter custom category"
- [ ] Same behavior as room selector (auto-focus, clear on predefined select)
- [ ] Does NOT break/crash the UI

**Edit chore:**
- [ ] Custom room/category input also works on edit screen
- [ ] If chore has a custom room/category value, it pre-fills correctly

### Cross-Cutting

- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values
- [ ] SafeAreaView from 'react-native-safe-area-context' on any new/touched screens
- [ ] StatusBar barStyle="dark-content" on any new/touched screens
- [ ] All P1 changes still work (no regressions)
- [ ] All M1-M4 functionality still works
- [ ] Works on both iOS and Android simulators
