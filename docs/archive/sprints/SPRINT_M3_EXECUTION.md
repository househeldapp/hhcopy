# Sprint M3: Rewards + Gamification + Allowance — Execution Document

**Sprint:** M3 (Phase 1, Sprint 3 of 4)
**Duration:** ~1 week
**Scope:** Reward shop (browse, redeem, history), admin reward creation, XP/level progress, badge collection, streak tracking, leaderboard, admin allowance config/distribution, manual point adjustment
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** M1 + M2 complete (design tokens, component library, navigation, Zustand stores, chore system, profile data with XP/points/level fields)

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors, spacing, typography, or shadow definitions.

### M3-Specific Color Usage
```typescript
// Badge tier colors (already defined in M1 Colors constants):
// Common:    Colors.badgeCommon    (#9ca3af) — grey
// Uncommon:  Colors.badgeUncommon  (#22c55e) — green
// Rare:      Colors.badgeRare      (#3b82f6) — blue
// Epic:      Colors.badgeEpic      (#8b5cf6) — purple
// Elite:     Colors.badgeElite     (#ec4899) — pink
// Legendary: Colors.badgeLegendary (#f59e0b) — gold
// Mythic:    Colors.badgeMythic    (#ef4444) — red
// Ultimate:  Colors.badgeUltimate  (#06b6d4) — cyan

// XP & Rewards use existing tokens:
// Points/gold: Colors.secondary (#ebad25)
// XP bar fill: Colors.primary (#2563EB)
// Level text: Colors.primaryDark (#0e3b9c)
// Streak fire: Colors.secondary (#ebad25)

// Leaderboard:
// 1st place: Colors.secondary (#ebad25) — gold
// 2nd place: Colors.textTertiary (#94A3B8) — silver
// 3rd place: Colors.secondary with opacity — bronze

// Allowance:
// Paid: Colors.success (#22c55e)
// Declined: Colors.error (#ef4444)
// Pending: Colors.warning (#f59e0b)

// Redemption status:
// Pending: Colors.warning (#f59e0b)
// Approved: Colors.success (#22c55e)
// Denied: Colors.error (#ef4444)
// Fulfilled: Colors.primary (#2563EB)
```

---

## 2. Flow Reference & Design Decisions

### Flow 7: Reward Creation & Redemption
**Redemption (User):** Reward Shop → Browse → Select → Enough Points? → (No: Cannot Redeem) → (Yes: Scheduling Required?) → Pick Date/Time → Confirm → Requires Approval? → (Yes: Pending Parent Approval → Approved? → Points Deducted / Denied → Points Refunded) → (No: Points Deducted) → Parent Notified → Redemption History Updated

**Creation (Parent):** Household Settings → Rewards → Create New → Name → Description → Set Point Cost → Add Image (optional) → Set Redemption Limits → Limit Type (Per User / Per Household) → Set Time Period (Daily/Weekly/Monthly/Yearly/Allowance) → Scheduling Option (Require Scheduling? default ON) → Save Reward

**Key rules:**
- 10:1 point-to-dollar ratio (e.g., $20 reward = 200 points)
- All limits reset at calendar boundaries (end of day/week/month/year)
- "Redemptions Available?" check happens after points check
- ALL admins notified on ANY redemption (not just approval-required ones)
- Denied redemptions refund points immediately

### Flow 8: Allowance Distribution
**Setup:** Household Settings → Allowance → Set Period (Daily/Weekly/Monthly/Disabled) → Set Amount Per User (each child can have different amount)
**Distribution:** Allowance Day Arrives → System Notification to Whole Family → Admin Receives Action Required → Open Allowance Page → View User List → For Each User: Pay/Decline → Award Points or No Points + User Notified → Distribution Complete

**Key rules:**
- Auto-payout toggle (default: manual — parent gets notification and must approve each user)
- Dual-mode: scheduled allowance works alongside per-chore reward points simultaneously
- Manual point adjustment: admin can add/remove points with reason, user notified, logged in history

### Flow 9: Badge Progression
**Trigger:** Chore Completed → Requires Approval? → (Yes: Wait → Approved? → Process / No Badge Progress) → (No: Process Immediately) → Increment Completion Count → Check Thresholds → New Tier? → Award Badge → Popup "Badge Earned!" → Add to Collection
**View:** Profile > Badges → View Collection → Unlocked: Show Details (tier, chore, date) / Locked: Show "Locked" (requirements hidden)

**8 Badge Tiers:** Common(1), Uncommon(10), Rare(25), Epic(50), Elite(100), Legendary(150), Mythic(200), Ultimate(300)
- Progress tracked per user per chore
- Completion count persists across time
- Badge earned triggers popup notification

---

## 3. Screen Inventory (Build Order)

### CHILD/MEMBER SCREENS (Tab 3: Rewards + Tab 4: Profile)
1. **Reward Shop** — Browse available rewards, point balance, filter/sort
2. **Reward Detail / Redeem** — Full reward info, scheduling picker, point check, redeem flow
3. **Redemption History** — Past redemptions with status
4. **Profile Tab** — XP/Level progress, stats overview
5. **Badge Collection** — All badges per chore, unlocked/locked states
6. **Streak Tracking** — Per-chore streaks with current/longest/total
7. **Leaderboard** — Family rankings by XP, level, or completions

### ADMIN SCREENS (Household Settings)
8. **Admin: Manage Rewards** — List all rewards with CRUD
9. **Admin: Create/Edit Reward** — Full form with limits, scheduling, image
10. **Admin: Allowance Config** — Period, per-user amounts, auto-payout
11. **Admin: Allowance Distribution** — Pay/decline per user
12. **Admin: Manual Point Adjustment** — Add/remove points with reason

---

## 4. Screen Specifications

### Screen 1: Reward Shop
**Route:** `app/(app)/rewards/index.tsx` (replaces M2 placeholder)
**Purpose:** Browse and redeem rewards using earned points
**UI:**

- **Header:** "Reward Shop" title (h2)
- **Points balance bar** (sticky at top, below header):
  - Gold coin icon + current point balance in large text (e.g., "120 pts")
  - 10:1 ratio helper: small text "(= $12.00 value)" using Colors.secondary
  - Background: Colors.surfaceSecondary with subtle gold border

- **Filter/Sort controls:**
  - Sort: "Lowest Cost" | "Highest Cost" | "Newest"
  - Filter: "All" | "Available" (can afford) | "Unavailable" (can't afford)

- **Reward grid** (2-column card grid, scrollable):
  - Each card:
    - Reward image (or placeholder icon if no image)
    - Reward name (bold)
    - Point cost badge: "200 pts" with gold coin icon
    - Dollar equivalent: "($20.00)" in small text
    - Availability indicator:
      - Affordable: primary button "Redeem"
      - Can't afford: greyed out card + "Need X more pts" text
      - Limit reached: "Limit reached" badge + disabled
    - Scheduling indicator: small calendar icon if scheduling required
  - Tap card → Reward Detail Screen

- **Redemption History link:** "View Redemption History →" text link at bottom

- **Empty state:** "No rewards yet! Ask your parents to create some." with gift icon

---

### Screen 2: Reward Detail / Redeem
**Route:** `app/(app)/rewards/[id].tsx`
**Purpose:** Full reward details + redemption flow
**UI:**

- **Header:** Back arrow + reward name
- **Reward image** (large, top of screen — placeholder if none)
- **Detail card:**
  - Name (h3)
  - Description text
  - Point cost: large "200 pts" with gold coin + dollar equivalent
  - Redemption limit info: "2 per week (1 used)" or "Unlimited"
  - Scheduling: "Scheduling required" or "Instant redemption"

- **Redemption flow** (bottom section):
  - **Step 1 — Point check:**
    - Show current balance vs cost
    - If insufficient: red text "You need X more points" + disabled button
    - If sufficient: proceed to step 2
  - **Step 2 — Scheduling** (if required):
    - Date picker
    - Time picker
    - "When would you like this reward?"
  - **Step 3 — Confirm:**
    - Summary: reward name, cost, scheduled date/time (if applicable)
    - "Confirm Redemption" primary button
    - "Your balance after: X pts"
  - **After confirmation:**
    - If requires approval: "Sent for approval! Your parents will review it." + pending badge
    - If no approval needed: "Redeemed! Enjoy your reward!" + celebration animation
    - Points deducted from balance immediately (refunded if denied)

- **Limit check feedback:**
  - If limit reached for period: "You've already redeemed this X times this [week/month]. Try again [next Monday/next month]."

---

### Screen 3: Redemption History
**Route:** `app/(app)/rewards/history.tsx`
**Purpose:** View all past redemptions with statuses
**UI:**

- **Header:** "Redemption History"
- **List of redemption cards** (sorted by date, newest first):
  - Each card:
    - Reward name + image thumbnail
    - Points spent
    - Date redeemed
    - Scheduled date/time (if applicable)
    - Status badge: Pending (yellow), Approved (green), Denied (red), Fulfilled (blue)
    - If denied: denial reason text shown
- **Empty state:** "No redemptions yet. Browse the Reward Shop to get started!"

---

### Screen 4: Profile Tab
**Route:** `app/(app)/profile/index.tsx` (replaces M2 placeholder)
**Purpose:** User profile with XP, level, stats, and navigation to badges/streaks/leaderboard
**UI:**

- **Profile header:**
  - Large avatar (center)
  - Profile name (h2)
  - Role badge ("Parent" or "Child")

- **Level & XP section:**
  - Current level: "Level 3" in large text with Colors.primaryDark
  - XP progress bar toward next level:
    - Bar fill: Colors.primary
    - Label: "450 / 600 XP to Level 4"
    - Formula: level * (level + 1) / 2 * 100 cumulative XP per level
  - Total XP earned: "450 XP total"

- **Points balance:**
  - Gold coin icon + "120 pts" + "(= $12.00)"
  - "Go to Reward Shop →" link

- **Stats cards** (2-column grid):
  - "Chores Completed": total count
  - "Current Streaks": count of active streaks
  - "Badges Earned": count of unlocked badges
  - "Points Earned": lifetime total

- **Navigation cards** (list):
  - "🏅 Badge Collection" → badge collection screen
  - "🔥 Streak Tracking" → streak tracking screen
  - "🏆 Leaderboard" → leaderboard screen

---

### Screen 5: Badge Collection
**Route:** `app/(app)/profile/badges.tsx`
**Purpose:** View all earned badges and progress toward locked ones
**Entry Point:** Profile > Badges
**UI:**

- **Header:** "Badge Collection" + total count "12 badges earned"
- **Chore-based grouping:** Badges organized by chore (since progress is per-user-per-chore)
  - Each chore section:
    - Chore name heading
    - Horizontal row of 8 badge slots (one per tier)
    - Unlocked badges: full color (tier color), tier name, completion count
    - Locked badges: greyed out/dimmed, lock icon, tier name only
    - Current progress indicator below the row: "47/50 completions to Epic"

- **Badge detail modal** (tap an unlocked badge):
  - Badge icon with tier color
  - Tier name (e.g., "Rare")
  - Chore name
  - "Earned on [date]"
  - Completion count at time of earning
  - Next tier preview: "Next: Epic at 50 completions (25 more to go)"

- **Locked badge tap:**
  - Shows tier name only
  - "Requirements hidden — keep completing chores!"
  - Does NOT reveal the threshold numbers

- **Empty state:** "Complete chores to start earning badges! Your first badge is just one completion away."

---

### Screen 6: Streak Tracking
**Route:** `app/(app)/profile/streaks.tsx`
**Purpose:** View all active and historical streaks per chore
**UI:**

- **Header:** "Streak Tracking" + "🔥" icon
- **Active Streaks section:**
  - List of chores with active streaks (current_streak > 0):
    - Chore name + room tag
    - "🔥 7 days" current streak (large, Colors.secondary)
    - "Longest: 12 days" secondary text
    - "Total completions: 45"
    - Progress bar toward next badge tier
  - Sorted by current streak descending

- **No Active Streaks section:**
  - Chores assigned but streak = 0
  - "Complete this chore to start a streak!"

- **Streak rules info** (collapsible):
  - "How streaks work"
  - "Complete your assigned chore on time = +1 day"
  - "Miss a chore or get rejected = streak resets to 0"

---

### Screen 7: Leaderboard
**Route:** `app/(app)/profile/leaderboard.tsx`
**Purpose:** Family rankings across different metrics
**UI:**

- **Header:** "Family Leaderboard" + "🏆" icon
- **Sort toggle:** "By XP" (default) | "By Level" | "By Completions"
- **Podium display** (top 3, if 3+ members):
  - 1st place: center, tallest, gold crown icon, Colors.secondary highlight
  - 2nd place: left, silver
  - 3rd place: right, bronze
  - Each shows: avatar, name, metric value

- **Full rankings list** (below podium):
  - All household members ranked
  - Each row: rank number, avatar, name, metric value, trend arrow (up/down/same vs last week)
  - Active profile row highlighted with primary color background

- **Metric details per sort:**
  - By XP: shows total XP earned
  - By Level: shows current level + XP progress
  - By Completions: shows total chores completed

---

### Screen 8: Admin — Manage Rewards
**Route:** `app/(admin)/rewards/index.tsx`
**Purpose:** Admin list of all rewards with CRUD
**UI:**

- **Header:** "Manage Rewards" + "+" button (top right) → Create Reward
- **Reward list:**
  - Each item: reward image thumbnail, name, point cost, limit summary, active/paused status
  - Swipe left: Edit, Pause/Resume, Delete
  - Tap → Edit Reward screen
- **Empty state:** "No rewards created yet. Tap + to create your first reward!"

---

### Screen 9: Admin — Create/Edit Reward
**Route:** `app/(admin)/rewards/create.tsx` and `app/(admin)/rewards/edit/[id].tsx`
**Purpose:** Full reward creation form with all fields
**UI:**

- **Header:** "Create Reward" or "Edit Reward" + Cancel/Save

- **Form sections:**

  **Section 1: Basic Info**
  - Name (required): TextInput
  - Description (optional): Multi-line TextInput
  - Image (optional): Image picker (camera/gallery) with square preview
    - Placeholder: dashed outline with camera icon + "Add Image"

  **Section 2: Point Cost**
  - Point cost: Numeric input with +/- stepper buttons
  - Dollar equivalent auto-calculated: "= $[cost/10].00 value"
  - 10:1 ratio helper text: "10 points = $1.00"

  **Section 3: Redemption Limits**
  - Limit type: Segmented control — "Per User" | "Per Household"
  - Limit count: Numeric input (0 = unlimited)
  - Limit period: Dropdown — "Daily" | "Weekly" | "Monthly" | "Yearly" | "Unlimited"
    - Info text: "Limits reset at the start of each [period]"
  - "Redemptions Available?" indicator showing remaining count

  **Section 4: Options**
  - Require scheduling: Toggle switch (default ON)
    - Helper: "Users must pick a date/time when redeeming"
  - Require approval: Toggle switch (default OFF)
    - Helper: "Redemption requires parent approval before fulfilling"
    - Note: ALL admins are notified regardless of this setting

- **Save button:** "Create Reward" / "Save Changes" full-width primary
- **Validation:** Name required, point cost > 0

---

### Screen 10: Admin — Allowance Config
**Route:** `app/(admin)/allowance/index.tsx`
**Purpose:** Configure allowance period and per-user amounts
**Entry Point:** Household Settings > Allowance
**UI:**

- **Header:** "Allowance Settings"

- **Period selector:**
  - Segmented control: "Disabled" | "Daily" | "Weekly" | "Monthly"
  - If Disabled: show info text "Allowance is currently disabled. Points are only earned through chores."
  - If Weekly: show day-of-week dropdown (Mon-Sun) — "Distribute on: [Monday]"
  - If Monthly: show day-of-month picker (1-28) — "Distribute on: [1st] of each month"
  - If Daily: no additional config needed

- **Auto-payout toggle:**
  - Toggle switch (default OFF)
  - OFF label: "Manual — you'll be notified to approve each distribution"
  - ON label: "Automatic — points distributed automatically on schedule"

- **Per-user amounts:**
  - List of all member (non-admin) profiles:
    - Avatar + name
    - Point amount input with +/- stepper
    - Dollar equivalent: "(= $X.00)"
  - Each child can have a different amount
  - Admin profiles not shown (admins don't receive allowance)

- **Dual-mode info box:**
  - "ℹ️ Allowance works alongside chore reward points. Children earn points from both sources."

- **Save button:** "Save Settings" full-width primary

---

### Screen 11: Admin — Allowance Distribution
**Route:** `app/(admin)/allowance/distribute.tsx`
**Purpose:** Process pending allowance payments — pay or decline per user
**Entry Point:** Allowance notification → Open Allowance Page, or Household Settings > Allowance > "Pending Distribution" button
**UI:**

- **Header:** "Allowance Distribution" + period label ("Weekly — Monday")
- **Distribution status banner:**
  - If pending: yellow banner "Distribution pending — review below"
  - If all processed: green banner "All allowances processed for this period"
  - If auto-payout: blue banner "Auto-payout is enabled. Allowances distributed automatically."

- **User list:**
  - For each member profile:
    - Avatar + name
    - Amount: "50 pts ($5.00)"
    - Two action buttons:
      - "Pay" (green, Colors.success) → awards points, shows checkmark
      - "Decline" (red outline, Colors.error) → no points, user notified
    - Status after action: "Paid ✓" or "Declined ✗"
  - All users shown even if already processed for the period

- **Distribution history link:** "View Past Distributions →"

---

### Screen 12: Admin — Manual Point Adjustment
**Route:** `app/(admin)/allowance/adjust.tsx`
**Purpose:** Add or remove points from any user's balance with a reason
**UI:**

- **Header:** "Adjust Points"
- **User selector:** Dropdown or avatar list to pick which profile
- **Adjustment type:** Segmented control — "Add Points" | "Remove Points"
- **Amount:** Numeric input with +/- stepper
- **Dollar equivalent:** "(= $X.00)"
- **Reason** (optional but recommended): TextInput — "Why are you adjusting?"
- **Preview:** "Emma's balance: 120 pts → 170 pts" (or → 70 pts for removal)
- **Confirm button:** "Add 50 Points" / "Remove 50 Points" full-width
  - Add: Colors.success button
  - Remove: Colors.error button
- **Confirmation dialog:** "Add 50 points to Emma's balance?" + Cancel/Confirm
- **After adjustment:** Toast "Points adjusted! Emma has been notified."

---

## 5. Updated Navigation Structure

```
app/
├── (app)/
│   ├── _layout.tsx           # Bottom tabs (update Tab 3 + Tab 4 from placeholder)
│   ├── index.tsx             # Home dashboard [M1+M2]
│   │
│   ├── chores/ ...           # [M2, unchanged]
│   ├── calendar/ ...         # [M2, unchanged]
│   │
│   ├── rewards/
│   │   ├── index.tsx         # ★ Reward Shop (browse + redeem)
│   │   ├── [id].tsx          # ★ Reward Detail / Redeem flow
│   │   └── history.tsx       # ★ Redemption History
│   │
│   ├── profile/
│   │   ├── index.tsx         # ★ Profile Tab (XP, level, stats, nav)
│   │   ├── badges.tsx        # ★ Badge Collection
│   │   ├── streaks.tsx       # ★ Streak Tracking
│   │   └── leaderboard.tsx   # ★ Leaderboard
│   │
│   └── notifications.tsx     # [M1, unchanged]
│
└── (admin)/
    ├── _layout.tsx           # [M1, unchanged]
    ├── index.tsx             # Admin home [update: Manage Rewards + Allowance navigate to real screens]
    ├── profiles/ ...         # [M1, unchanged]
    ├── chores/ ...           # [M2, unchanged]
    │
    ├── rewards/
    │   ├── index.tsx         # ★ Manage Rewards (list)
    │   ├── create.tsx        # ★ Create Reward
    │   └── edit/
    │       └── [id].tsx      # ★ Edit Reward
    │
    └── allowance/
        ├── index.tsx         # ★ Allowance Config
        ├── distribute.tsx    # ★ Allowance Distribution
        └── adjust.tsx        # ★ Manual Point Adjustment
```

### Bottom Tab Updates:
- Tab 3 "Rewards" now navigates to `rewards/index.tsx` (real Reward Shop)
- Tab 4 "Profile" now navigates to `profile/index.tsx` (real Profile with XP/badges/streaks/leaderboard)
- Admin home "Manage Rewards" card navigates to `admin/rewards/index.tsx`
- Admin home "Allowance" card navigates to `admin/allowance/index.tsx`

---

## 6. Mock Data

### Rewards
```typescript
// src/mocks/rewards.ts

export type LimitType = 'per_user' | 'per_household';
export type LimitPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'unlimited';
export type RedemptionStatus = 'pending' | 'approved' | 'denied' | 'fulfilled';

export interface Reward {
  id: string;
  name: string;
  description: string;
  pointCost: number;
  imageUrl: string | null;
  limitType: LimitType;
  limitPeriod: LimitPeriod;
  limitCount: number; // 0 = unlimited
  requiresScheduling: boolean;
  requiresApproval: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface Redemption {
  id: string;
  rewardId: string;
  rewardName: string;
  profileId: string;
  pointsSpent: number;
  status: RedemptionStatus;
  scheduledDate: string | null;
  scheduledTime: string | null;
  denialReason: string;
  createdAt: string;
  processedAt: string | null;
}

export const mockRewards: Reward[] = [
  {
    id: 'rw-001',
    name: 'Movie Night',
    description: 'Pick any movie for family movie night this weekend!',
    pointCost: 100,
    imageUrl: null,
    limitType: 'per_user',
    limitPeriod: 'weekly',
    limitCount: 1,
    requiresScheduling: true,
    requiresApproval: false,
    isActive: true,
    createdAt: '2026-02-01T10:00:00Z',
  },
  {
    id: 'rw-002',
    name: 'Extra Screen Time (30 min)',
    description: 'Get an extra 30 minutes of screen time today',
    pointCost: 50,
    imageUrl: null,
    limitType: 'per_user',
    limitPeriod: 'daily',
    limitCount: 1,
    requiresScheduling: false,
    requiresApproval: true,
    isActive: true,
    createdAt: '2026-02-01T10:00:00Z',
  },
  {
    id: 'rw-003',
    name: 'Ice Cream Trip',
    description: 'A trip to the ice cream shop — pick any flavor!',
    pointCost: 200,
    imageUrl: null,
    limitType: 'per_household',
    limitPeriod: 'weekly',
    limitCount: 2,
    requiresScheduling: true,
    requiresApproval: false,
    isActive: true,
    createdAt: '2026-02-05T10:00:00Z',
  },
  {
    id: 'rw-004',
    name: 'New Book',
    description: 'Choose any book under $15 from the bookstore',
    pointCost: 150,
    imageUrl: null,
    limitType: 'per_user',
    limitPeriod: 'monthly',
    limitCount: 1,
    requiresScheduling: true,
    requiresApproval: true,
    isActive: true,
    createdAt: '2026-02-10T10:00:00Z',
  },
  {
    id: 'rw-005',
    name: 'Stay Up Late (1 hour)',
    description: 'Stay up one hour past bedtime on a weekend night',
    pointCost: 75,
    imageUrl: null,
    limitType: 'per_user',
    limitPeriod: 'weekly',
    limitCount: 1,
    requiresScheduling: true,
    requiresApproval: false,
    isActive: true,
    createdAt: '2026-02-10T10:00:00Z',
  },
  {
    id: 'rw-006',
    name: 'Skip One Chore',
    description: 'Skip any one assigned chore (not a high-effort one)',
    pointCost: 300,
    imageUrl: null,
    limitType: 'per_user',
    limitPeriod: 'monthly',
    limitCount: 1,
    requiresScheduling: false,
    requiresApproval: true,
    isActive: true,
    createdAt: '2026-02-15T10:00:00Z',
  },
];

export const mockRedemptions: Redemption[] = [
  {
    id: 'rd-001', rewardId: 'rw-002', rewardName: 'Extra Screen Time (30 min)',
    profileId: 'p-003', pointsSpent: 50, status: 'approved',
    scheduledDate: null, scheduledTime: null, denialReason: '',
    createdAt: '2026-02-22T14:00:00Z', processedAt: '2026-02-22T14:30:00Z',
  },
  {
    id: 'rd-002', rewardId: 'rw-001', rewardName: 'Movie Night',
    profileId: 'p-003', pointsSpent: 100, status: 'fulfilled',
    scheduledDate: '2026-02-23', scheduledTime: '19:00', denialReason: '',
    createdAt: '2026-02-20T10:00:00Z', processedAt: '2026-02-20T10:30:00Z',
  },
  {
    id: 'rd-003', rewardId: 'rw-002', rewardName: 'Extra Screen Time (30 min)',
    profileId: 'p-004', pointsSpent: 50, status: 'denied',
    scheduledDate: null, scheduledTime: null,
    denialReason: 'Complete your chores first, then you can redeem this.',
    createdAt: '2026-02-21T16:00:00Z', processedAt: '2026-02-21T16:30:00Z',
  },
  {
    id: 'rd-004', rewardId: 'rw-003', rewardName: 'Ice Cream Trip',
    profileId: 'p-003', pointsSpent: 200, status: 'pending',
    scheduledDate: '2026-03-01', scheduledTime: '15:00', denialReason: '',
    createdAt: '2026-02-24T09:00:00Z', processedAt: null,
  },
];
```

### Gamification Data
```typescript
// src/mocks/gamification.ts

export interface BadgeTierInfo {
  tier: number;
  name: string;
  threshold: number;
  color: string;
}

export const BADGE_TIERS: BadgeTierInfo[] = [
  { tier: 1, name: 'Common', threshold: 1, color: '#9ca3af' },
  { tier: 2, name: 'Uncommon', threshold: 10, color: '#22c55e' },
  { tier: 3, name: 'Rare', threshold: 25, color: '#3b82f6' },
  { tier: 4, name: 'Epic', threshold: 50, color: '#8b5cf6' },
  { tier: 5, name: 'Elite', threshold: 100, color: '#ec4899' },
  { tier: 6, name: 'Legendary', threshold: 150, color: '#f59e0b' },
  { tier: 7, name: 'Mythic', threshold: 200, color: '#ef4444' },
  { tier: 8, name: 'Ultimate', threshold: 300, color: '#06b6d4' },
];

export interface ChoreProgress {
  choreId: string;
  choreName: string;
  completionCount: number;
  currentTier: number; // 0 = no badge yet
}

export interface BadgeAward {
  id: string;
  profileId: string;
  choreId: string;
  choreName: string;
  tier: number;
  tierName: string;
  tierColor: string;
  awardedAt: string;
}

export interface ChoreStreak {
  choreId: string;
  choreName: string;
  room: string;
  currentStreak: number;
  longestStreak: number;
  lastCompletedDate: string | null;
  totalCompletions: number;
}

export interface XPTransaction {
  id: string;
  amount: number;
  source: 'chore' | 'bonus' | 'badge';
  description: string;
  createdAt: string;
}

export interface LeaderboardEntry {
  profileId: string;
  profileName: string;
  avatarUrl: string | null;
  role: string;
  totalXp: number;
  currentLevel: number;
  totalCompletions: number;
  pointsBalance: number;
}

// Mock data for Emma (p-003)
export const mockEmmaChoreProgress: ChoreProgress[] = [
  { choreId: 'c-001', choreName: 'Clean Kitchen', completionCount: 47, currentTier: 3 }, // Rare, 3 more to Epic
  { choreId: 'c-002', choreName: 'Make Bed', completionCount: 30, currentTier: 3 }, // Rare
  { choreId: 'c-003', choreName: 'Take Out Trash', completionCount: 8, currentTier: 1 }, // Common
  { choreId: 'c-004', choreName: 'Vacuum Living Room', completionCount: 3, currentTier: 1 }, // Common
];

export const mockEmmaBadges: BadgeAward[] = [
  { id: 'ba-001', profileId: 'p-003', choreId: 'c-001', choreName: 'Clean Kitchen', tier: 1, tierName: 'Common', tierColor: '#9ca3af', awardedAt: '2026-01-16T10:00:00Z' },
  { id: 'ba-002', profileId: 'p-003', choreId: 'c-001', choreName: 'Clean Kitchen', tier: 2, tierName: 'Uncommon', tierColor: '#22c55e', awardedAt: '2026-02-01T10:00:00Z' },
  { id: 'ba-003', profileId: 'p-003', choreId: 'c-001', choreName: 'Clean Kitchen', tier: 3, tierName: 'Rare', tierColor: '#3b82f6', awardedAt: '2026-02-15T10:00:00Z' },
  { id: 'ba-004', profileId: 'p-003', choreId: 'c-002', choreName: 'Make Bed', tier: 1, tierName: 'Common', tierColor: '#9ca3af', awardedAt: '2026-01-17T10:00:00Z' },
  { id: 'ba-005', profileId: 'p-003', choreId: 'c-002', choreName: 'Make Bed', tier: 2, tierName: 'Uncommon', tierColor: '#22c55e', awardedAt: '2026-02-05T10:00:00Z' },
  { id: 'ba-006', profileId: 'p-003', choreId: 'c-002', choreName: 'Make Bed', tier: 3, tierName: 'Rare', tierColor: '#3b82f6', awardedAt: '2026-02-20T10:00:00Z' },
  { id: 'ba-007', profileId: 'p-003', choreId: 'c-003', choreName: 'Take Out Trash', tier: 1, tierName: 'Common', tierColor: '#9ca3af', awardedAt: '2026-01-25T10:00:00Z' },
  { id: 'ba-008', profileId: 'p-003', choreId: 'c-004', choreName: 'Vacuum Living Room', tier: 1, tierName: 'Common', tierColor: '#9ca3af', awardedAt: '2026-02-10T10:00:00Z' },
];

export const mockEmmaStreaks: ChoreStreak[] = [
  { choreId: 'c-002', choreName: 'Make Bed', room: 'Bedroom', currentStreak: 7, longestStreak: 12, lastCompletedDate: '2026-02-24', totalCompletions: 30 },
  { choreId: 'c-001', choreName: 'Clean Kitchen', room: 'Kitchen', currentStreak: 5, longestStreak: 8, lastCompletedDate: '2026-02-24', totalCompletions: 47 },
  { choreId: 'c-003', choreName: 'Take Out Trash', room: 'General', currentStreak: 0, longestStreak: 4, lastCompletedDate: '2026-02-20', totalCompletions: 8 },
  { choreId: 'c-004', choreName: 'Vacuum Living Room', room: 'Living Room', currentStreak: 2, longestStreak: 2, lastCompletedDate: '2026-02-24', totalCompletions: 3 },
];

export const mockLeaderboard: LeaderboardEntry[] = [
  { profileId: 'p-003', profileName: 'Emma', avatarUrl: null, role: 'member', totalXp: 450, currentLevel: 3, totalCompletions: 88, pointsBalance: 120 },
  { profileId: 'p-004', profileName: 'Jack', avatarUrl: null, role: 'member', totalXp: 280, currentLevel: 2, totalCompletions: 52, pointsBalance: 80 },
  { profileId: 'p-001', profileName: 'Mom', avatarUrl: null, role: 'admin', totalXp: 0, currentLevel: 1, totalCompletions: 0, pointsBalance: 0 },
  { profileId: 'p-002', profileName: 'Dad', avatarUrl: null, role: 'admin', totalXp: 0, currentLevel: 1, totalCompletions: 0, pointsBalance: 0 },
];
```

### Allowance Data
```typescript
// src/mocks/allowance.ts

export type AllowancePeriod = 'disabled' | 'daily' | 'weekly' | 'monthly';
export type PaymentStatus = 'pending' | 'paid' | 'declined';

export interface AllowanceConfig {
  period: AllowancePeriod;
  dayOfWeek: number; // 0=Mon for weekly
  dayOfMonth: number; // 1-28 for monthly
  autoPayout: boolean;
  perUserAmounts: Record<string, number>; // profileId → point amount
}

export interface AllowancePayment {
  id: string;
  profileId: string;
  profileName: string;
  amount: number;
  status: PaymentStatus;
  periodLabel: string;
  createdAt: string;
  processedAt: string | null;
}

export interface PointAdjustment {
  id: string;
  profileId: string;
  profileName: string;
  amount: number; // positive = add, negative = remove
  reason: string;
  createdAt: string;
}

export const mockAllowanceConfig: AllowanceConfig = {
  period: 'weekly',
  dayOfWeek: 0, // Monday
  dayOfMonth: 1,
  autoPayout: false,
  perUserAmounts: {
    'p-003': 50,  // Emma gets 50 pts ($5.00) per week
    'p-004': 40,  // Jack gets 40 pts ($4.00) per week
  },
};

export const mockPendingPayments: AllowancePayment[] = [
  {
    id: 'ap-001', profileId: 'p-003', profileName: 'Emma',
    amount: 50, status: 'pending', periodLabel: 'Week of Feb 24',
    createdAt: '2026-02-24T07:00:00Z', processedAt: null,
  },
  {
    id: 'ap-002', profileId: 'p-004', profileName: 'Jack',
    amount: 40, status: 'pending', periodLabel: 'Week of Feb 24',
    createdAt: '2026-02-24T07:00:00Z', processedAt: null,
  },
];

export const mockPaymentHistory: AllowancePayment[] = [
  {
    id: 'ap-010', profileId: 'p-003', profileName: 'Emma',
    amount: 50, status: 'paid', periodLabel: 'Week of Feb 17',
    createdAt: '2026-02-17T07:00:00Z', processedAt: '2026-02-17T08:00:00Z',
  },
  {
    id: 'ap-011', profileId: 'p-004', profileName: 'Jack',
    amount: 40, status: 'paid', periodLabel: 'Week of Feb 17',
    createdAt: '2026-02-17T07:00:00Z', processedAt: '2026-02-17T08:30:00Z',
  },
  {
    id: 'ap-012', profileId: 'p-003', profileName: 'Emma',
    amount: 50, status: 'paid', periodLabel: 'Week of Feb 10',
    createdAt: '2026-02-10T07:00:00Z', processedAt: '2026-02-10T09:00:00Z',
  },
  {
    id: 'ap-013', profileId: 'p-004', profileName: 'Jack',
    amount: 40, status: 'declined', periodLabel: 'Week of Feb 10',
    createdAt: '2026-02-10T07:00:00Z', processedAt: '2026-02-10T09:00:00Z',
  },
];

export const mockPointAdjustments: PointAdjustment[] = [
  { id: 'pa-001', profileId: 'p-003', profileName: 'Emma', amount: 20, reason: 'Bonus for helping neighbor', createdAt: '2026-02-20T10:00:00Z' },
  { id: 'pa-002', profileId: 'p-004', profileName: 'Jack', amount: -10, reason: 'Deducted for breaking house rule', createdAt: '2026-02-18T14:00:00Z' },
];
```

---

## 7. Zustand Stores (New + Updated)

```typescript
// src/stores/rewardStore.ts — NEW
// Manages: rewards, redemptions, filters
// State:
//   rewards: Reward[]
//   redemptions: Redemption[]
//   sortBy: 'lowest' | 'highest' | 'newest'
//   filterBy: 'all' | 'available' | 'unavailable'
// Actions:
//   createReward, updateReward, deleteReward, toggleRewardActive
//   redeemReward(rewardId, profileId, scheduledDate?, scheduledTime?) → creates Redemption
//   approveRedemption(redemptionId), denyRedemption(redemptionId, reason)
//   canAfford(rewardId, profileId) → boolean
//   checkLimit(rewardId, profileId) → { allowed: boolean, remaining: number, message: string }
//   getRedemptionsForProfile(profileId) → Redemption[]

// src/stores/gamificationStore.ts — NEW
// Manages: badge progress, streaks, leaderboard, XP history
// State:
//   choreProgress: Record<string, ChoreProgress[]> // profileId → progress
//   badges: Record<string, BadgeAward[]> // profileId → badges
//   streaks: Record<string, ChoreStreak[]> // profileId → streaks
//   leaderboard: LeaderboardEntry[]
//   leaderboardSort: 'xp' | 'level' | 'completions'
// Actions:
//   setLeaderboardSort
//   getBadgesForProfile(profileId) → BadgeAward[]
//   getProgressForProfile(profileId) → ChoreProgress[]
//   getStreaksForProfile(profileId) → ChoreStreak[]
//   getLevelInfo(totalXp) → { level, currentXp, nextLevelXp, progress% }

// src/stores/allowanceStore.ts — NEW
// Manages: config, pending payments, payment history, adjustments
// State:
//   config: AllowanceConfig
//   pendingPayments: AllowancePayment[]
//   paymentHistory: AllowancePayment[]
//   adjustments: PointAdjustment[]
// Actions:
//   updateConfig(config) → saves allowance settings
//   payUser(paymentId) → marks as paid, adds points to profile
//   declineUser(paymentId) → marks as declined
//   adjustPoints(profileId, amount, reason) → creates adjustment, updates profile balance

// src/stores/profileStore.ts — UPDATE from M1/M2
// Add actions:
//   updatePointsBalance(profileId, delta) → called by rewardStore and allowanceStore
//   updateXp(profileId, amount) → called by gamificationStore
```

---

## 8. New Components

```
src/components/rewards/
  RewardCard.tsx        — Grid card: image, name, cost badge, availability, redeem button.
  PointsBalanceBar.tsx  — Sticky bar: gold coin + balance + dollar equivalent.
  RedemptionCard.tsx    — History list item: name, cost, date, status badge.
  RewardForm.tsx        — Shared form for Create/Edit Reward screens.
  LimitConfig.tsx       — Limit type + period + count configuration sub-form.
  SchedulingPicker.tsx  — Date + time picker for reward scheduling.

src/components/gamification/
  LevelProgress.tsx     — XP bar with level number + progress label.
  BadgeGrid.tsx         — 8-slot horizontal badge row per chore.
  BadgeIcon.tsx         — Single badge: tier color, icon, locked/unlocked state.
  BadgeDetailModal.tsx  — Modal: tier info, chore name, date earned, next tier.
  StreakCard.tsx         — Chore name + fire emoji + streak count + longest + total.
  LeaderboardPodium.tsx — Top 3 visual podium with avatars and metric values.
  LeaderboardRow.tsx    — Ranked row: rank, avatar, name, metric, trend arrow.
  StatsCard.tsx         — Small stat card: icon, label, value.

src/components/allowance/
  AllowancePeriodPicker.tsx — Segmented control + day config.
  UserAmountRow.tsx     — Avatar + name + point stepper for per-user config.
  PaymentActionCard.tsx — User card with Pay/Decline buttons + status.
  AdjustmentForm.tsx    — User picker + add/remove toggle + amount + reason.
```

---

## 9. M2 Integration Points (Updates to Existing Screens)

1. **Bottom Tabs** (`app/(app)/_layout.tsx`):
   - Tab 3 "Rewards" routes to `rewards/index.tsx` (real Reward Shop)
   - Tab 4 "Profile" routes to `profile/index.tsx` (real Profile screen)

2. **Admin Settings Home** (`app/(admin)/index.tsx`):
   - "Manage Rewards" card navigates to `admin/rewards/index.tsx` (was: placeholder)
   - "Allowance" card navigates to `admin/allowance/index.tsx` (was: placeholder)

3. **Home Dashboard** (`app/(app)/index.tsx`):
   - Points balance display (already in header) now sourced from profileStore (already done in M1)
   - Reward Shop accessible via Rewards tab

4. **Chore Detail Screen** (M2):
   - Points earned on approval already displays — no change needed

---

## 10. Claude Code Prompt

Use this prompt to kick off the build:

```
## Sprint M3: Rewards + Gamification + Allowance — HouseHeld

You are building the third sprint of HouseHeld. M1 (Auth + Profiles + Home) and
M2 (Chores + Calendar) are already complete. You are adding the reward shop,
gamification system, and allowance management.

### CRITICAL RULES:
- ALL MOCK DATA — no API calls, no backend integration
- Use the SAME design tokens from M1 (Colors, Typography, Spacing, BorderRadius, Shadows)
- Use Zustand for state management (add new stores, don't break existing ones)
- Use Expo Router file-based routing
- Badge tier colors are ALREADY defined in M1's Colors constants (badgeCommon through badgeUltimate)
- Reuse M1/M2 components (Button, Card, Avatar, Badge, TabBar, Modal, etc.)
- Minimum touch target: 44px
- Handle safe area insets properly
- StatusBar barStyle="dark-content" on light screens (Bryson feedback from M2)
- Admin screens are behind the existing PIN gate from M1

### WHAT'S ALREADY BUILT (M1+M2):
- Auth flow, profile selection, home dashboard with grouped chore list
- My Chores tab, chore detail + completion, request chores, daily overview
- Calendar views (month/week/day), chore chart (Gantt)
- Admin: manage chores, create/edit chore, assign chores
- Component library, Zustand stores (auth, profile, notification, chore, calendar)
- Profile mock data includes: totalXp, currentLevel, pointsBalance fields

### SCREENS TO BUILD (in order):

1. **Reward Shop** (app/(app)/rewards/index.tsx)
   Replace placeholder. Points balance bar (sticky), 2-column reward grid.
   Each card: image, name, cost (pts + dollar equiv), availability, redeem button.
   Sort: Lowest/Highest/Newest. Filter: All/Available/Unavailable.

2. **Reward Detail / Redeem** (app/(app)/rewards/[id].tsx)
   Full details + 3-step redemption: point check → scheduling (if required) → confirm.
   Limit enforcement with period-specific messages.
   After redeem: approval pending or instant confirmation.

3. **Redemption History** (app/(app)/rewards/history.tsx)
   Past redemptions with status badges (pending/approved/denied/fulfilled).

4. **Profile Tab** (app/(app)/profile/index.tsx)
   Replace placeholder. Avatar, name, role badge.
   Level + XP progress bar (formula: cumulative = level*(level+1)/2*100).
   Points balance with dollar equiv. Stats grid. Nav to badges/streaks/leaderboard.

5. **Badge Collection** (app/(app)/profile/badges.tsx)
   Grouped by chore. 8-slot badge row per chore (unlocked=color, locked=grey).
   Progress indicator below each row. Tap unlocked → detail modal.
   Tap locked → "Requirements hidden" message.

6. **Streak Tracking** (app/(app)/profile/streaks.tsx)
   Active streaks sorted by current streak. Fire emoji + count.
   Longest streak, total completions, progress to next badge tier.

7. **Leaderboard** (app/(app)/profile/leaderboard.tsx)
   Sort: By XP / By Level / By Completions. Top 3 podium display.
   Full ranked list with trend arrows. Active profile highlighted.

8. **Admin: Manage Rewards** (app/(admin)/rewards/index.tsx)
   List all rewards. Swipe: Edit/Pause/Delete. Tap → edit.

9. **Admin: Create/Edit Reward** (app/(admin)/rewards/create.tsx)
   Form: Name, description, image picker, point cost with dollar equiv,
   limit type (per user/household), limit period (daily/weekly/monthly/yearly/unlimited),
   limit count, require scheduling toggle (default ON), require approval toggle.

10. **Admin: Allowance Config** (app/(admin)/allowance/index.tsx)
    Period: Disabled/Daily/Weekly/Monthly. Day picker for weekly/monthly.
    Auto-payout toggle (default OFF). Per-user amount list with steppers.

11. **Admin: Allowance Distribution** (app/(admin)/allowance/distribute.tsx)
    Pending payments list. Per-user Pay/Decline buttons. Status indicators.

12. **Admin: Manual Point Adjustment** (app/(admin)/allowance/adjust.tsx)
    User picker, Add/Remove toggle, amount stepper, reason field.
    Preview balance change. Confirmation dialog.

### NEW MOCK DATA:
- 6 rewards with varied limits and scheduling options
- 4 redemptions in different statuses
- Badge progress for Emma: 4 chores, various completion counts (1-47)
- 8 badge awards across multiple chores and tiers
- Streaks: 4 chores with varied streaks (0-7 current, 2-12 longest)
- Leaderboard: all 4 household members ranked
- Allowance config: weekly, Mon, manual, per-user amounts
- Payment history: 2 pending + 4 historical (paid/declined mix)
- 2 point adjustments (one add, one remove)

### NEW ZUSTAND STORES:
- rewardStore.ts: rewards, redemptions, CRUD, redeem flow, limit checking
- gamificationStore.ts: badges, streaks, progress, leaderboard, level calc
- allowanceStore.ts: config, payments, adjustments, pay/decline actions

### UPDATE EXISTING:
- Bottom tabs: Tab 3 Rewards → real Reward Shop, Tab 4 Profile → real Profile
- Admin home: Manage Rewards + Allowance navigate to real screens
- profileStore: add updatePointsBalance and updateXp actions

### GAMIFICATION CONSTANTS:
- XP by effort: Low=10, Medium=25, High=50
- Level formula: cumulative XP = level*(level+1)/2*100
- 8 badge tiers: Common(1), Uncommon(10), Rare(25), Epic(50),
  Elite(100), Legendary(150), Mythic(200), Ultimate(300)
- Badge colors: use Colors.badgeCommon through Colors.badgeUltimate
- Points ratio: 10 points = $1.00
- Streak rules: complete on time = +1, miss or rejected = reset to 0

### REDEMPTION LIMIT LOGIC:
- Daily: resets at midnight
- Weekly: resets Monday 00:00
- Monthly: resets 1st of month 00:00
- Yearly: resets Jan 1 00:00
- Unlimited: no cap
- Per User: limit applies per individual
- Per Household: limit shared across all members
```

---

## 11. Completion Checklist

### Reward Shop
- [ ] Points balance bar (sticky) with gold coin icon + balance + dollar equivalent
- [ ] 2-column reward grid with image, name, cost, availability
- [ ] Sort: Lowest/Highest/Newest working
- [ ] Filter: All/Available/Unavailable working
- [ ] Affordable rewards show "Redeem" button
- [ ] Unaffordable rewards greyed out with "Need X more pts"
- [ ] Limit-reached rewards show "Limit reached" badge
- [ ] Tap card navigates to Reward Detail

### Reward Detail / Redeem
- [ ] Full reward details displayed (name, description, cost, limits, scheduling)
- [ ] Insufficient points shows red text + disabled button
- [ ] Scheduling picker shown when required
- [ ] Confirmation step shows summary + balance after
- [ ] Requires approval → pending status + message
- [ ] No approval → instant confirmation + celebration
- [ ] Limit check with period-specific messages
- [ ] Points deducted from balance on redemption

### Redemption History
- [ ] List of past redemptions sorted newest first
- [ ] Status badges: Pending (yellow), Approved (green), Denied (red), Fulfilled (blue)
- [ ] Denied redemptions show denial reason
- [ ] Empty state message

### Profile Tab
- [ ] Avatar, name, role badge displayed
- [ ] Level and XP progress bar with correct formula
- [ ] Points balance with dollar equivalent
- [ ] Stats cards: Chores Completed, Active Streaks, Badges Earned, Points Earned
- [ ] Navigation cards to Badge Collection, Streak Tracking, Leaderboard

### Badge Collection
- [ ] Badges grouped by chore
- [ ] 8-slot badge row per chore (unlocked=color, locked=grey)
- [ ] Progress indicator showing completions toward next tier
- [ ] Tap unlocked badge → detail modal (tier, chore, date, next tier preview)
- [ ] Tap locked badge → "Requirements hidden" message
- [ ] Empty state for no badges

### Streak Tracking
- [ ] Active streaks listed with fire emoji + count
- [ ] Sorted by current streak descending
- [ ] Each shows: current, longest, total completions
- [ ] Chores with streak = 0 shown in separate section
- [ ] Streak rules info collapsible section

### Leaderboard
- [ ] Sort toggle: By XP / By Level / By Completions
- [ ] Top 3 podium display with avatars and metrics
- [ ] Full ranked list with rank numbers
- [ ] Active profile row highlighted
- [ ] Trend arrows (mock: static up/down/same)

### Admin: Manage Rewards
- [ ] List all rewards with image, name, cost, limit summary
- [ ] Swipe actions: Edit, Pause/Resume, Delete
- [ ] "+" button to create new reward
- [ ] Empty state

### Admin: Create/Edit Reward
- [ ] All form fields: name, description, image, point cost, dollar equiv
- [ ] Limit type: Per User / Per Household
- [ ] Limit period: Daily/Weekly/Monthly/Yearly/Unlimited
- [ ] Limit count input (0 = unlimited)
- [ ] Require scheduling toggle (default ON)
- [ ] Require approval toggle
- [ ] Validation: name required, cost > 0
- [ ] 10:1 ratio helper text

### Admin: Allowance Config
- [ ] Period selector: Disabled/Daily/Weekly/Monthly
- [ ] Day picker for weekly (Mon-Sun) and monthly (1-28)
- [ ] Auto-payout toggle with labels
- [ ] Per-user amount list (members only, not admins)
- [ ] Each user has independent amount stepper
- [ ] Dual-mode info box
- [ ] Save button

### Admin: Allowance Distribution
- [ ] Status banner (pending/processed/auto-payout)
- [ ] Per-user Pay/Decline buttons
- [ ] Status updates after action (Paid ✓ / Declined ✗)
- [ ] Points actually added to profile balance on Pay

### Admin: Manual Point Adjustment
- [ ] User selector (all profiles)
- [ ] Add/Remove toggle
- [ ] Amount stepper with dollar equivalent
- [ ] Reason text input
- [ ] Balance preview (before → after)
- [ ] Confirmation dialog
- [ ] Success toast

### Integration with M1/M2
- [ ] Bottom Tab 3 "Rewards" loads real Reward Shop
- [ ] Bottom Tab 4 "Profile" loads real Profile screen
- [ ] Admin home "Manage Rewards" navigates to real screen
- [ ] Admin home "Allowance" navigates to real screen
- [ ] Points balance consistent across Home header and Reward Shop
- [ ] All M1/M2 screens still work (no regressions)

### Design Consistency
- [ ] All screens use M1 design tokens
- [ ] Badge tier colors match M1 constants (badgeCommon through badgeUltimate)
- [ ] StatusBar barStyle="dark-content" on light screens
- [ ] Touch targets minimum 44px
- [ ] Safe area insets on all screens
- [ ] Works on both iOS and Android simulators
