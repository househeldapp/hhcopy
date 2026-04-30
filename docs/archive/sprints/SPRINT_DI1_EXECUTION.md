# Sprint DI-1: Quick Fixes + BF2 + Bug Fixes — Execution Document

**Sprint:** DI-1 (Design Iteration Week, Sprint 1 of 2)
**Duration:** ~2 days
**Scope:** BF2 (remove request chores + one-time rename), 8 quick fixes, 2 bug fixes
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** All previous sprints complete (P1-P4, CR1-CR5, BF1)

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors.

---

## 2. Item Specifications

### BF2-R1: Remove Request Chore Feature

**Leo's decision:** Child-facing "Request Chore" feature removed entirely. One-Time is a parent-side scheduling option only.

**Remove:**
1. Request Chores screen for children — remove from navigation or redirect to chores list. File: likely `app/(app)/chores/request.tsx`
2. "Request" quick action button on Home — remove from quick links
3. Request chore cards on Home dashboard (if separate section exists)
4. Mock data: remove chores with `recurrencePattern: 'on_request'` or rename to `one_time`
5. `chore_requested` notification type — remove from mock notifications + getNotificationRoute
6. Any request-specific approval flow
7. Navigation references to request screen — remove or redirect

### BF2-R2: Rename On-Request to One-Time

1. In frequency selector: rename "On-Request" / "Once" to "One-Time"
   Options should be: Daily | Weekly | Bi-Weekly | Monthly | One-Time
2. Rename enum value: `on_request` → `one_time` EVERYWHERE
   Search: 'on_request', 'on-request', 'On-Request', 'On Request' — all become 'one_time' / 'One-Time'
3. One-Time behavior: parent creates → assigns → optional due date → child sees it → complete → approve → doesn't repeat
4. SchedulePreview: "One-time chore" or "Does not repeat"

### BF2-R3: Update Home Quick Links

After removing Request button:
- Top row: 2 equal buttons [Settings] [Calendar] (flex: 1 each)
- Below: full-width Approvals button (admin only, from BF1)
- Child profile: just [Settings] [Calendar]

---

### Q-9: Parent My Chores → Own Only

**File:** `app/(app)/chores/index.tsx`

**Current:** Admin profiles see ALL household chores. Line ~225-226: `isAdmin ? undefined : activeProfile?.id`

**Change:** ALL profiles (admin + member) see only their own assigned chores on "My Chores":
```typescript
// BEFORE: isAdmin ? undefined : activeProfile?.id
// AFTER: activeProfile?.id (always filter by active profile)
```

The Home page already shows everyone's chores — "My Chores" should be personal.

---

### Q-11: Wheel Picker for Recurring Chore Time

**File:** `RecurrenceConfig.tsx` (lines ~188-194)

**Current:** Recurring chores use a TextInput for "complete by time" (user types "18:00").

**Change:** Replace TextInput with DateWheelPicker (same component used for one-time chores):
- mode="time"
- display="spinner"
- Shows hours 1-12 + AM/PM wheel
- Same as one-time chore time field

---

### Q-12: Wheel Picker for Birthday on Profile Creation

**File:** `app/(auth)/create-profile.tsx` (lines ~92-105, 362-369)

**Current:** DOB uses TextInput with MM/DD/YYYY auto-formatting.

**Change:** Replace TextInput with DateWheelPicker:
- mode="date"
- display="spinner"
- Reasonable date range (e.g., 1920 to today)
- Still triggers COPPA consent check when DOB makes user under 13

---

### Q-15: Scheduled Rewards Must Require Approval

**File:** `app/(admin)/rewards/create.tsx`, `edit/[id].tsx`

**Current:** "Requires Scheduling" and "Requires Approval" are independent toggles.

**Change:** When scheduling is toggled ON → force approval ON and disable the toggle:
```typescript
// When scheduling changes:
if (requiresScheduling) {
  setRequiresApproval(true);
  // Disable the approval toggle (lock it ON)
}
// When scheduling is OFF: approval toggle becomes independent again
```

Show help text when locked: "Scheduled rewards always require approval"

Apply to both create and edit screens.

---

### Q-16: Pending Payment Due Dates

**File:** `app/(admin)/allowance/index.tsx` (lines ~75-106)

**Current:** Pending payment cards show user avatar + name + amount. No date.

**Change:** Add the payment period date to each card. The `periodLabel` field already exists in mock data (e.g., "Week of Feb 24").

Render: avatar + name + amount + period label text below (Colors.textSecondary):
```
👤 Emma    50 pts
   Week of Mar 24
   [Pay] [Decline]
```

---

### Q-18: Leaderboard Period Date Labels

**File:** Leaderboard screen (`leaderboard.tsx`)

**Current:** Period chips show generic labels: "Daily", "Weekly", "Monthly", "Yearly", "All Time"

**Change:** Show actual date ranges as subtitle or replacement:
- Daily → "Today" (or "Apr 6, 2026")
- Weekly → "Mar 31 - Apr 6" (current week range)
- Monthly → "April 2026"
- Yearly → "2026"
- All Time → "All Time" (unchanged)

**Implementation:** Compute the date range dynamically based on current date:
```typescript
function getPeriodLabel(period: string): string {
  const now = new Date();
  switch (period) {
    case 'daily': return 'Today';
    case 'weekly': {
      // Get start of week (Monday) and end (Sunday)
      return `${formatShort(startOfWeek)} - ${formatShort(endOfWeek)}`;
    }
    case 'monthly': return format(now, 'MMMM yyyy'); // "April 2026"
    case 'yearly': return format(now, 'yyyy'); // "2026"
    case 'allTime': return 'All Time';
  }
}
```

Display as subtitle below or beside the period chip name. Or replace the chip label entirely.

---

### Q-19: All Preset Points Default to 0

**File:** `choreTemplates.ts`

**Change:** Set `rewardPoints: 0` on ALL chore presets. Currently only 6 hygiene/education presets are 0.

**Exceptions (non-zero):**
- Wash the Car → keep at 30 pts (or some non-zero value)
- Mow the Lawn → ADD this preset if it doesn't exist. Category: Outdoor, Room: Yard/Outdoor, Effort: Hard, Points: 30, Icon: 🌱 or 🏡

**Also add Mow the Lawn preset if missing:**
```typescript
{
  name: 'Mow the Lawn',
  icon: '🌱',
  difficulty: 'hard',
  room: 'Outdoor',
  category: 'Outdoor',
  rewardPoints: 30,
}
```

All other presets: rewardPoints = 0.

---

### BUG-14: Reward Icons on Manage Rewards Page

**File:** `app/(admin)/rewards/index.tsx` (lines ~93-95)

**Bug:** Manage Rewards list always shows hardcoded Ionicons "gift" icon instead of the reward's actual emoji icon.

**Fix:** Check for `reward.icon` first:
```typescript
{reward.icon ? (
  <Text style={{ fontSize: 24 }}>{reward.icon}</Text>
) : (
  <Ionicons name="gift" size={24} color={Colors.textTertiary} />
)}
```

Same pattern as RewardCard component which already does this correctly.

---

### BUG-17: Points & Allowance Badge Not Loading

**File:** `app/(admin)/index.tsx` (line ~51-54), `app/(app)/index.tsx` (line ~31)

**Bug:** Allowance store isn't loaded on mount in admin home or app home. Badge shows 0 until user navigates to allowance page.

**Fix:** In both admin home and app home, load allowance data on mount:
```typescript
useEffect(() => {
  // Existing loads:
  choreStore.loadChores();
  rewardStore.loadRewards();
  // ADD:
  allowanceStore.loadAllowanceData(); // or whatever the load method is called
}, []);
```

If allowanceStore doesn't have an explicit load method (data is static mock), ensure the store is imported and its state is accessed so it initializes. The badge reads `pendingPayments.length` — that must be populated before render.

---

## 3. Claude Code Prompt

```
Sprint DI-1: Quick Fixes + BF2 + Bug Fixes

Context: HouseHeld family chore app. All previous sprints complete
(P1-P4, CR1-CR5, BF1). ALL MOCK DATA. Use ONLY existing design tokens
from src/constants/ — no new hex values. SafeAreaView from
'react-native-safe-area-context'. StatusBar barStyle="dark-content".

Apply these 12 changes:

--- BF2: REMOVE REQUEST CHORES + ONE-TIME RENAME ---

BF2-R1. Remove child-facing Request Chore feature:
- Remove/redirect Request Chores screen (chores/request.tsx)
- Remove "Request" quick action button from Home
- Remove request chore cards from Home dashboard
- Remove mock data with 'on_request' pattern
- Remove 'chore_requested' notification type + routes
- Remove request-specific approval flow
- Clean up all navigation to request screen

BF2-R2. Rename on_request → one_time:
- Frequency selector: "One-Time" (not "On-Request")
- Rename enum: 'on_request' → 'one_time' everywhere
- Search ALL of: 'on_request', 'on-request', 'On-Request', 'On Request' → rename
- SchedulePreview: "One-time chore" or "Does not repeat"
- One-Time = parent creates, assigns, optional due date, no repeat

BF2-R3. Home quick links:
- 2 buttons top row: [Settings] [Calendar] (flex: 1 each)
- Full-width Approvals button below (admin only)
- Child: just [Settings] [Calendar]

--- QUICK FIXES ---

Q-9. Parent My Chores → own only:
In chores/index.tsx, remove the isAdmin bypass. ALL profiles filter by
activeProfile.id. Change: isAdmin ? undefined : activeProfile?.id
→ always activeProfile?.id

Q-11. Wheel picker for recurring chore time:
In RecurrenceConfig.tsx, replace the TextInput for "complete by time"
with DateWheelPicker (mode="time", display="spinner"). Same component
one-time chores already use.

Q-12. Wheel picker for birthday on profile creation:
In create-profile.tsx, replace DOB TextInput with DateWheelPicker
(mode="date", display="spinner"). Keep COPPA consent logic — still
triggers if DOB makes user under 13.

Q-15. Scheduled rewards must require approval:
In rewards create + edit: when "Requires Scheduling" is ON → force
"Requires Approval" ON and disable the toggle. Show help text:
"Scheduled rewards always require approval". When scheduling OFF →
approval toggle independent again.

Q-16. Pending payment due dates:
In allowance/index.tsx pending payment cards: render the periodLabel
field from mock data below each card's amount (Colors.textSecondary).
Data already has periodLabel (e.g., "Week of Mar 24").

Q-18. Leaderboard period date labels:
Replace generic period names with actual date ranges:
- Daily → "Today"
- Weekly → "Mar 31 - Apr 6" (computed start/end of current week)
- Monthly → "April 2026" (current month + year)
- Yearly → "2026"
- All Time → "All Time" (unchanged)
Show as subtitle below chip or replace chip label.

Q-19. All preset points to 0:
In choreTemplates.ts: set rewardPoints=0 on ALL presets.
Exceptions: Wash the Car (keep non-zero, ~30), Mow the Lawn (ADD if
missing: name "Mow the Lawn", icon 🌱, difficulty hard, room Outdoor,
category Outdoor, rewardPoints 30).

--- BUG FIXES ---

BUG-14. Reward icons on Manage Rewards page:
In (admin)/rewards/index.tsx: reward list items show hardcoded gift
icon. Fix: check reward.icon first → show emoji (24px Text), fallback
to Ionicons gift. Same pattern as RewardCard component.

BUG-17. Points & Allowance badge not loading:
In (admin)/index.tsx and (app)/index.tsx: allowance store data not
loaded on mount. Add allowance store initialization in useEffect
alongside chore/reward loading. Badge count must populate before render.

--- VERIFICATION ---

After all changes:
- TypeScript: 0 errors
- No 'on_request' anywhere in codebase
- No Request Chores screen accessible
- "One-Time" in frequency selector
- Home: 2 buttons + Approvals (admin) or 2 buttons (child)
- My Chores: parent sees ONLY their own chores
- Recurring chore time: wheel picker (not TextInput)
- Birthday: wheel picker (not TextInput)
- Scheduled reward → approval forced ON
- Pending payments show period date
- Leaderboard: date range labels
- All presets 0 pts except Wash Car + Mow the Lawn
- Manage Rewards: shows actual emoji icons
- Allowance badge loads on mount
- All BF1 + CR1-CR5 + P1-P4 changes still work
```

---

## 4. Sprint DI-1 Completion Checklist

### BF2: Remove Request + One-Time
- [ ] No Request Chores screen accessible to children
- [ ] No "Request" button on home quick links
- [ ] No 'on_request' string anywhere in codebase (search all files)
- [ ] 'one_time' exists as frequency option
- [ ] "One-Time" label in frequency selector
- [ ] SchedulePreview: "One-time chore" or "Does not repeat"
- [ ] Home admin: [Settings] [Calendar] + [Approvals full-width]
- [ ] Home child: [Settings] [Calendar] only
- [ ] 2 top buttons fill width evenly
- [ ] No broken navigation

### Q-9: Parent My Chores
- [ ] Parent profile on My Chores tab → sees ONLY their own assigned chores
- [ ] Child profile → sees only their own (unchanged)
- [ ] Home dashboard still shows everyone's chores (unchanged)

### Q-11: Recurring Chore Time Picker
- [ ] RecurrenceConfig: time field is DateWheelPicker (not TextInput)
- [ ] display="spinner" confirmed
- [ ] Shows hours/minutes/AM-PM wheel
- [ ] Works on create screen
- [ ] Works on edit screen

### Q-12: Birthday Wheel Picker
- [ ] Profile creation: DOB field is DateWheelPicker (not TextInput)
- [ ] display="spinner" confirmed
- [ ] COPPA consent still triggers for under-13

### Q-15: Scheduled → Forced Approval
- [ ] Reward create: scheduling ON → approval toggled ON + disabled
- [ ] Help text: "Scheduled rewards always require approval"
- [ ] Scheduling OFF → approval toggle independent
- [ ] Same on reward edit screen
- [ ] Cannot create scheduled + no-approval reward

### Q-16: Pending Payment Dates
- [ ] Pending payment cards show period date (e.g., "Week of Mar 24")
- [ ] Date text in Colors.textSecondary
- [ ] Date comes from periodLabel in mock data

### Q-18: Leaderboard Date Labels
- [ ] Daily shows "Today" (or actual date)
- [ ] Weekly shows date range (e.g., "Mar 31 - Apr 6")
- [ ] Monthly shows month + year (e.g., "April 2026")
- [ ] Yearly shows year (e.g., "2026")
- [ ] All Time unchanged

### Q-19: Preset Points
- [ ] ALL presets have rewardPoints = 0 EXCEPT exceptions
- [ ] Wash the Car: non-zero (e.g., 30)
- [ ] Mow the Lawn: exists, non-zero (e.g., 30), icon present
- [ ] Count: verify zero non-exception presets with points > 0

### BUG-14: Reward Icons
- [ ] Manage Rewards page: rewards with icons show actual emoji (not gift)
- [ ] Rewards without icons: still show gift fallback
- [ ] Approval popup: still shows correct icon (not broken)

### BUG-17: Badge Loading
- [ ] Admin home: Points & Allowance badge shows count on first load
- [ ] App home: settings gear badge includes allowance count on first load
- [ ] No navigation required to populate the badge

### Cross-Cutting
- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values
- [ ] BF1 + CR1-CR5 + P1-P4 changes intact
- [ ] Core flow: register → profile select → home → create one-time chore → assign → complete → approve
