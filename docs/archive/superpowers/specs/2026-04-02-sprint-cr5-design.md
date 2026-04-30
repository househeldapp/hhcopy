# Sprint CR5: Approval UIs + Gamification Polish — Design Spec

**Date:** 2026-04-02
**Branch:** `feature/cr5-approval-gamification`
**Base:** `develop`

---

## Overview

Four medium items: chore approval UI rework (M8), reward approval UI rework (M9), leaderboard period filtering (M5), and family streak on home page (M6).

---

## M8: Chore Approval UI Rework

### Current State
`app/(admin)/approvals/index.tsx` has a two-tab layout (Chores/Rewards) with inline approve/reject buttons on each card. Rejection uses a Modal for feedback input. FloatingXP animation exists for approval.

### New Design: List → Detail Popup

**List View (Chores tab):**
- Replace current cards with simplified tappable rows
- Each row: `[emoji icon] [chore name (bold) + completer · relative time] [chevron ›]`
- No approve/reject buttons on the list
- Tap row → open detail popup

**Detail Popup (Modal):**
- Header: chore name (h3) + close X
- Large emoji icon (48px)
- Detail rows (label: value format):
  - Completed by: Avatar + name
  - Submitted: relative time (e.g., "2 hours ago")
  - Due: formatted date + time
  - Effort: effort dots + level text ("Easy"/"Medium"/"Hard")
  - Reward Points: "X pts ($Y.YY)"
- Checklist: "X/Y items completed" with green check or warning icon
- Photo proof: thumbnail if exists, tap → full-screen (reuse existing photo modal pattern)
- XP Award: "+X XP on approval" info text

**Bottom actions:**
- "Reject" button (Colors.error bg, white text, left side)
- "Approve" button (Colors.success bg, white text, right side)

**Reject flow:** Tapping Reject replaces action buttons with:
- TextInput placeholder "Reason for rejection (optional)..."
- "Submit Rejection" button + "Cancel" link
- On submit: close popup, remove from list, toast "Chore rejected"

**Approve flow:** Tapping Approve:
- FloatingXP animation (keep existing)
- Close popup
- Remove from list
- Toast "Chore approved! +X XP awarded"

### Implementation
All changes in `app/(admin)/approvals/index.tsx`. Extract the detail popup as a local component within the same file (ChoreApprovalDetail). No new files needed — the screen is self-contained.

---

## M9: Reward Approval UI Rework

### Same Pattern as M8

**List View (Rewards tab):**
- Simplified rows: `[emoji icon] [reward name (bold) + redeemer · points · relative time] [chevron ›]`
- Tap → detail popup

**Detail Popup:**
- Header: reward name + close X
- Large emoji (48px)
- Detail rows:
  - Redeemed by: Avatar + name
  - Cost: "X pts ($Y.YY)" — use `getRewardPrice` for user-specific price
  - Purchase Date: formatted date + time of redemption request
  - Scheduled For: scheduled date+time, or "Immediate" if not scheduled
  - Limit: "X/period (Y remaining)" or "Unlimited" — use `checkLimit`
- Bottom: "Deny" (Colors.error) + "Approve" (Colors.success)
- Deny flow: reason input → submit → close, remove, toast "Reward denied. Points refunded."
- Approve flow: close, remove, toast "Reward approved!"

### Implementation
Same file `app/(admin)/approvals/index.tsx`. Extract RewardApprovalDetail as a second local component. Import `getRewardPrice` from rewardStore and `checkLimit`.

---

## M5: Leaderboard Period Filtering

### UI
**File:** `app/(app)/profile/leaderboard.tsx`

Add period filter chips below the existing sort pills:

`[Daily] [Weekly] [Monthly] [Yearly] [All Time]`

- Active: Colors.primary bg + Colors.white text
- Inactive: Colors.surfaceSecondary bg + Colors.textSecondary text
- Default: "All Time" selected

### Data (Mock Multiplier Approach)

**File:** `src/stores/gamificationStore.ts`

Add state:
```typescript
leaderboardPeriod: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'allTime';
setLeaderboardPeriod: (period) => void;
```

Default: `'allTime'`

Update `getSortedLeaderboard` to apply multiplier before sorting:

| Period | Multiplier |
|--------|-----------|
| daily | 0.05 |
| weekly | 0.15 |
| monthly | 0.35 |
| yearly | 0.80 |
| allTime | 1.0 |

Apply to `totalXp` and `totalCompletions`. Level stays unchanged.

```typescript
getSortedLeaderboard: () => {
  const { leaderboard, leaderboardSort, leaderboardPeriod } = get();
  const multiplier = PERIOD_MULTIPLIERS[leaderboardPeriod];
  const adjusted = leaderboard.map(e => ({
    ...e,
    totalXp: Math.round(e.totalXp * multiplier),
    totalCompletions: Math.round(e.totalCompletions * multiplier),
  }));
  // then sort as before
}
```

Sort + period work together: sort determines the metric, period scales the values.

---

## M6: Family Streak on Home Page

### Data

**File:** `src/mocks/gamification.ts` + `src/stores/gamificationStore.ts`

Add type and mock:
```typescript
interface FamilyStreak {
  currentStreak: number;
  longestStreak: number;
  lastCompleteDate: string | null;
  streakBrokenBy: string[] | null; // profile names, not IDs
}

// Mock:
{ currentStreak: 12, longestStreak: 18, lastCompleteDate: '2026-03-31', streakBrokenBy: null }
```

Add to gamificationStore: `familyStreak: FamilyStreak` + load in `loadMockData`.

### UI Changes

**File:** `app/(app)/index.tsx`

**a) Today's Tasks card** — add streak counter top-right:
- Format: fire emoji + number
- Color: Colors.secondary (gold), bold
- Hidden when `currentStreak === 0`
- Position: absolute top-right corner of the card, or inline with the title row

**b) Yesterday's Recap** — conditional message:
- When `streakBrokenBy` is not null and has names:
  - Show: "fire+X emoji [Names] broke the family streak" in Colors.error
  - Multiple names: "Emma and Jack broke the family streak"
- When `streakBrokenBy` is null and `currentStreak > 0`:
  - Optional positive: "fire emoji Family streak continues! Day [N]" in Colors.success
- When `currentStreak === 0`: hide streak messaging

---

## Files Changed Summary

### Modified Files
| File | Changes |
|------|---------|
| `app/(admin)/approvals/index.tsx` | Full rework: list rows + ChoreApprovalDetail + RewardApprovalDetail popups |
| `app/(app)/profile/leaderboard.tsx` | Period filter chips, use updated getSortedLeaderboard |
| `src/stores/gamificationStore.ts` | leaderboardPeriod state + multiplier in getSortedLeaderboard + familyStreak |
| `src/mocks/gamification.ts` | FamilyStreak type + mockFamilyStreak data |
| `app/(app)/index.tsx` | Streak counter on Today's Tasks card + recap message |

### No New Files
All changes are modifications to existing files.

---

## Constraints

- All mock data, no backend
- Only existing design tokens from `src/constants/`
- No new hex values
- SafeAreaView from `react-native-safe-area-context`
- StatusBar barStyle="dark-content" on all light screens
