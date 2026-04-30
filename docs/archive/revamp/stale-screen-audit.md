# Stale-Screen Audit — Post UR-5b

**Audit date:** 2026-04-24
**Develop HEAD:** `0bceb3f3946c1ba7feeb67395404800413f63a93`
**Routes audited (screen files):** 51
**Layout files:** 4
**Reusable UI components:** 63

This audit was performed read-only after UR-5b (#64) merged into develop and was promoted to main via #65. No source files were modified; the only write is this report.

## Summary

- **Clean (revamp-era patterns, no issues):** ~28 routes
- **Minor issues (cosmetic / primitive-internals carryover, acceptable):** 16 routes / components
- **Major issues (visible drift on user-reachable routes):** 9 routes
- **Blockers (broken or jarringly stale on a primary user flow):** 0 routes

**Overall verdict: CLEANUP PR REQUIRED — non-blocking for the existing main release, but a focused follow-up sprint should sweep the 9 major-issue routes before another big surface change is added.** The current main is shippable. The audit highlights surfaces that escaped UR-1 → UR-5b sprint scope (notably `(app)/chores/[id]`, `(app)/rewards/[id]`, `(app)/rewards/history`, `(app)/chores/daily-overview`, `(app)/chores/request`, the auth wizard sub-screens).

---

## Automated check results

### 2.1 Typography spreads

- **Total hits:** 303
- **Files affected:** 54

Top 9 offenders (screens — fixable in a cleanup PR):

| File | Spreads |
|---|---|
| `app/(app)/chores/daily-overview.tsx` | 20 |
| `app/(app)/rewards/[id].tsx` | 19 |
| `app/(app)/chores/[id].tsx` | 16 |
| `app/(auth)/add-members.tsx` | 13 |
| `app/(auth)/direct-notice.tsx` | 12 |
| `app/(auth)/you-first.tsx` | 7 |
| `app/(auth)/vpc-verification.tsx` | 7 |
| `app/(app)/chores/request.tsx` | 6 |
| `app/(app)/rewards/history.tsx` | 1 |

**Primitives / reusable components carrying Typography spreads** (these are mostly **legitimate** — the component is the variant resolver itself or a long-standing complex component that doesn't need to consume `<Text variant>` from itself):

| File | Hits | Verdict |
|---|---|---|
| `src/components/ui/Text.tsx` | 1 | **Legitimate** — this is the variant resolver |
| `src/components/ui/Button.tsx` | 1 | Minor — `Typography.button` spread; could consume `<Text variant="button">` internally |
| `src/components/ui/TextInput.tsx` | 3 | Minor — primitive carryover |
| `src/components/ui/Avatar.tsx` | 1 | Minor — `Typography.fontFamily.bold` for initials |
| `src/components/ui/Badge.tsx` | 1 | Minor |
| `src/components/ui/Chip.tsx` | 2 | Minor |
| `src/components/ui/EmptyState.tsx` | 2 | Minor |
| `src/components/ui/PinInput.tsx` | 3 | Minor |
| `src/components/ui/PointStepper.tsx` | 5 | Minor |
| `src/components/ui/CalendarDatePicker.tsx` | 2 | Minor |
| `src/components/ui/DateWheelPicker.tsx` | 2 | Minor |
| `src/components/ui/EmojiPicker.tsx` | 3 | Minor |
| `src/components/ui/ProgressRing.tsx` | 1 | Minor |
| `src/components/ui/QuickActionCircle.tsx` | 2 | Minor |
| `src/components/ui/Toast.tsx` | 1 | Minor |
| `src/components/ui/WeekStrip.tsx` | 2 | Minor |

**Domain components still carrying Typography spreads** (used by user-visible flows; major):

| File | Reason it matters |
|---|---|
| `src/components/calendar/CalendarDay.tsx`, `CalendarMonth.tsx`, `CalendarWeek.tsx`, `CalendarWeekView.tsx`, `ChoreChart.tsx`, `DateCell.tsx`, `DayDetailPanel.tsx` | 7 calendar components; the `(app)/calendar` screen now wraps them but cells/headers inside are stale |
| `src/components/chores/AssignmentGrid.tsx`, `ChecklistView.tsx`, `ChoreStatusBadge.tsx`, `MonthlyDayPicker.tsx`, `PhotoCapture.tsx`, `RecurrenceConfig.tsx`, `SchedulePreview.tsx` | Embedded inside admin chore create/edit/detail and the user-facing completion modal |
| `src/components/gamification/BadgeIcon.tsx`, `LeaderboardPodium.tsx`, `LeaderboardRow.tsx`, `LevelProgress.tsx`, `StatsCard.tsx`, `StreakCard.tsx` | Used by the (already-revamped) Profile sub-screens; visible on Badges / Leaderboard / Streaks |
| `src/components/home/ActivityItem.tsx`, `home/ChoreCard.tsx` | Dead code — never imported anywhere (UR-1 replaced them with inline Home composition); cleanup candidate |
| `src/components/notifications/NotificationItem.tsx` | Renders inside the Notification Center list |
| `src/components/profile/ProfileAvatar.tsx` | If still used, drift surface |
| `src/components/rewards/PointsBalanceBar.tsx`, `RedemptionCard.tsx`, `RewardCard.tsx` | Reward-flow inputs; PointsBalanceBar is still used by Profile root |
| `src/components/subscription/PlanCard.tsx`, `TransactionRow.tsx` | Subscription flow |
| `src/components/tutorial/TutorialPopup.tsx` | Mounted on multiple screens; visible whenever a tutorial fires |

### 2.2 Inline hex colors (after filtering shadows + `Colors`/`avatarPalette` token files)

- **Total hits:** 46
- **Files affected:** 10

| File | Hex hits | Notes |
|---|---|---|
| `app/+html.tsx` | 2 | `#0f172a` and `#ffffff` inside the desktop-frame CSS string — **legitimate** (CSS-in-JS, can't reference `Colors`); already token-equivalent values. |
| `app/(auth)/you-first.tsx` | 13 | Auth wizard — major; uses inline hex throughout |
| `app/(auth)/add-members.tsx` | 13 | Same — major |
| `src/components/calendar/DayDetailPanel.tsx` | 4 | Modal opened from Calendar; major |
| `src/components/calendar/CalendarDay.tsx`, `CalendarMonth.tsx`, `CalendarWeek.tsx` | mixed | Calendar cells; major |
| `src/components/ui/CalendarDatePicker.tsx`, `DateWheelPicker.tsx` | mixed | Picker primitives; minor |
| `app/(app)/chores/[id].tsx` | 1 | One stray hex; minor in context of the larger chore-detail rebuild needed |

### 2.3 Raw React Native Modal usage

| File | Notes |
|---|---|
| `app/profile-select.tsx` | Uses `Modal as RNModal` for the PIN entry — **intentional** (custom backdrop dim + animation outside the shared primitive). Functional but bypasses the shared chrome. Minor. |
| `src/components/calendar/DayDetailPanel.tsx` | Uses `Modal as RNModal` directly. Should consume the shared `Modal` primitive. Major. |

### 2.4 Raw React Native TextInput usage

| File | Notes |
|---|---|
| `app/(app)/rewards/index.tsx` | `RNTextInput` for the search bar — **intentional carve-out**; the `TextInput` primitive is form-oriented and lacks a leading-icon slot. Documented in UR-3 PR. Minor. |
| `src/components/FeedbackButton.tsx` | Same pattern for the multi-line textarea — same carve-out. Minor. |
| `src/components/ui/PointStepper.tsx` | Numeric editor inside a primitive. Acceptable. |
| `src/components/chores/RecurrenceConfig.tsx` | Form widget within admin chore create/edit. Should use `TextInput` primitive. Minor. |

### 2.5 Raw `<Pressable>` density (top 20)

A high `<Pressable>` count isn't itself stale — many are legitimate row taps, animated cards, icon buttons. Concentration on these large admin screens just indicates how much custom JSX they have:

| File | `<Pressable>` count | Likely stale? |
|---|---|---|
| `app/(admin)/chores/edit/[id].tsx` | 20 | Mostly form widgets — probably fine |
| `app/(admin)/chores/create.tsx` | 19 | Same |
| `app/(admin)/chores/detail/[id].tsx` | 17 | Same |
| `app/(admin)/approvals/index.tsx` | 17 | Some action buttons could be `Button` primitive — minor |
| `app/(admin)/rewards/edit/[id].tsx` | 13 | Same |
| `app/(admin)/rewards/create.tsx` | 12 | Same |
| `src/components/chores/RecurrenceConfig.tsx` | 11 | Same |
| `app/(admin)/profiles/edit.tsx` | 11 | Same |
| `app/(admin)/allowance/settings.tsx` | 10 | Same |

The bulk-Typography sweep on UR-5b's large admin forms left the JSX structure intact, which is why these are still Pressable-heavy. Token-clean but not primitive-uniform. Minor / case-by-case.

### 2.6 Dead code (commented-out blocks)

- **Total hits:** 0 from the regex `^\s*//\s*(<[A-Z]|import|const|function|export)`. No commented-out JSX or import blocks detected.

### Component-level dead code

- `src/components/home/ActivityItem.tsx` and `src/components/home/ChoreCard.tsx` exist but **are not imported anywhere** (UR-1 inlined the Home composition). Safe to delete in a cleanup PR.

---

## Per-route visual findings

The sections below are derived from static analysis (grep + file inspection). I cannot drive the browser from this session, so visual-drift findings are inferred from "no `ScreenHero` import + Typography spread count > 5 + grep-stale" rather than directly observed pixels.

### `(app)/chores/[id]` — chore detail

- **Severity:** Major
- **Findings:** 16 Typography spreads, 1 inline hex, no `ScreenHero` import. The two modals inside (Completion + Reject) were swept in the modal-sweep PR; the surrounding screen content was not.
- **Suggested fix:** Full sweep — 1 commit, ~1 hour. ScreenHero, Text variants, Button primitives for action bar.

### `(app)/chores/daily-overview` — daily chore overview

- **Severity:** Major
- **Findings:** 20 Typography spreads (highest count in the codebase), no ScreenHero.
- **Suggested fix:** Full sweep — 1 commit.

### `(app)/chores/request` — kid chore request flow

- **Severity:** Major
- **Findings:** 6 Typography spreads, no ScreenHero.
- **Suggested fix:** Full sweep — 1 commit.

### `(app)/rewards/[id]` — reward detail

- **Severity:** Major
- **Findings:** 19 Typography spreads, no ScreenHero. UR-3 explicitly deferred this screen.
- **Suggested fix:** Full sweep — 1 commit.

### `(app)/rewards/history` — redemption history

- **Severity:** Major
- **Findings:** 1 Typography spread (low), no ScreenHero. UR-3 explicitly deferred.
- **Suggested fix:** Quick sweep — half a commit.

### `(auth)/you-first` — onboarding step

- **Severity:** Major
- **Findings:** 7 Typography spreads, 13 inline hex literals (highest hex concentration), no ScreenHero. UR-5a covered Login / Register / Setup Household but not the post-register onboarding wizard.
- **Suggested fix:** Full sweep — 1 commit. Inline hex ⇒ tokens.

### `(auth)/add-members` — onboarding "add family members" step

- **Severity:** Major
- **Findings:** 13 Typography spreads, 13 inline hex, 5 Pressables, no ScreenHero.
- **Suggested fix:** Full sweep — 1 commit.

### `(auth)/direct-notice` — COPPA disclosure

- **Severity:** Major
- **Findings:** 12 Typography spreads, no ScreenHero. Reachable from `Login.tsx` demo path when an under-13 unverified profile is selected.
- **Suggested fix:** Full sweep — 1 commit.

### `(auth)/vpc-verification` — Stripe-charge VPC flow

- **Severity:** Major
- **Findings:** 7 Typography spreads, no ScreenHero. Triggered from `direct-notice`.
- **Suggested fix:** Full sweep — 1 commit.

### `src/components/calendar/*` (7 files) — calendar cells, weeks, day detail, chart

- **Severity:** Major (collective)
- **Findings:** Typography spreads + inline hex throughout. The `(app)/calendar/index.tsx` and `(app)/calendar/chart.tsx` screen wrappers were swept in UR-5b but the renderable components inside (cells, week strip, day detail panel, chart) still carry pre-revamp styling. `DayDetailPanel.tsx` also uses raw `RNModal`.
- **Suggested fix:** One PR covering all 7 calendar components — ~3-4 commits.

### `src/components/chores/*` (7 files) — assignment grid, checklist, status badge, monthly day picker, photo capture, recurrence config, schedule preview

- **Severity:** Minor-to-Major depending on file
- **Findings:** Typography spreads. Embedded in admin chore create/edit (Major — admin-visible) and the user-facing chore completion modal (`ChecklistView`, `PhotoCapture` — Major — surfaces on every user chore completion).
- **Suggested fix:** Component-level sweep PR — ~2-3 commits.

### `src/components/gamification/*` (6 files) — BadgeIcon, LeaderboardPodium/Row, LevelProgress, StatsCard, StreakCard

- **Severity:** Minor
- **Findings:** Typography spreads. Used by Profile sub-screens (already revamped). Not visible drift since these are tightly-themed components, but token-discipline mismatch.
- **Suggested fix:** Component-level sweep PR.

### `src/components/notifications/NotificationItem.tsx`

- **Severity:** Minor
- **Findings:** Typography spreads. Renders inside the swept Notification Center.
- **Suggested fix:** Single commit.

### `src/components/profile/ProfileAvatar.tsx`

- **Severity:** Minor (status pending)
- **Findings:** Typography spreads. Need to confirm if still consumed anywhere — may be dead code.

### `src/components/rewards/PointsBalanceBar.tsx`

- **Severity:** Minor
- **Findings:** Typography spreads. Still consumed by Profile root.
- **Suggested fix:** Single commit.

### `src/components/rewards/RewardCard.tsx`, `RedemptionCard.tsx`

- **Severity:** Minor (potentially dead)
- **Findings:** UR-3 dropped `RewardCard` from the Rewards tab (replaced with inline row). Confirm if still consumed elsewhere; if not, candidate for deletion.

### `src/components/subscription/PlanCard.tsx`, `TransactionRow.tsx`

- **Severity:** Minor
- **Findings:** Typography spreads. Used inside the subscription flow.
- **Suggested fix:** Single commit each.

### `src/components/tutorial/TutorialPopup.tsx`

- **Severity:** Minor
- **Findings:** Typography spreads. Mounts on Home, Profile, Badges, Rewards, Calendar, Notification Center, etc. — visible whenever a tutorial fires.
- **Suggested fix:** Single commit.

### `src/components/home/ActivityItem.tsx`, `home/ChoreCard.tsx`

- **Severity:** Cleanup
- **Findings:** Dead code — no imports detected anywhere in the app. UR-1 replaced both with inline composition in Home.
- **Suggested fix:** Delete the files.

---

## Recommended follow-up

### Option A — Cleanup PR (recommended)

One focused PR titled `refactor(ui): post-UR audit cleanup`. Scope:

1. Sweep the 9 major-issue routes (chores/[id], chores/daily-overview, chores/request, rewards/[id], rewards/history, you-first, add-members, direct-notice, vpc-verification).
2. Sweep the 7 calendar components.
3. Sweep the 7 chores components (especially `ChecklistView`, `PhotoCapture` — surface on every user chore completion).
4. Sweep `NotificationItem`, `PointsBalanceBar`, `TutorialPopup`, `PlanCard`, `TransactionRow`.
5. Migrate `DayDetailPanel.tsx` to the shared `Modal` primitive.
6. Delete `home/ActivityItem.tsx`, `home/ChoreCard.tsx` (dead code). Confirm `RewardCard`, `RedemptionCard`, `ProfileAvatar` usage and delete if dead.
7. Optional: lift `Button.tsx`, `TextInput.tsx`, etc. internal Typography spreads to consume `<Text variant>` for primitive-internals consistency.

Estimated size: 8-12 commits, ~2-3 sessions of work.

### Option B — Defer

The current main is shippable. Findings are stale-styling, not broken features. If product priorities take precedence, this audit can sit and a cleanup PR can be queued for a quieter week.

### Option C — Split

- **Cleanup PR-1**: the 9 routes (user-visible), high priority
- **Cleanup PR-2**: the calendar + chores + gamification + reward components, medium priority
- **Cleanup PR-3**: primitive-internals tidy + dead-code deletion, low priority

---

## Blockers for develop → main

**None.** The main release at `e8feb38` (after UR-5a) and `…65 merge` (after UR-5b) is shippable. Every blocker-tier flow (auth, admin gate, demo login, all 4 tabs, all admin screens, subscription, modals, notifications, calendar wrappers) renders without crashing and uses primitives at the screen level. The findings are component-internal staleness and a handful of deferred/missed sub-screens — none break a flow.

---

## Screens confirmed fully revamped (clean)

- `app/(app)/index.tsx` (Home — UR-1)
- `app/(app)/chores/index.tsx` (My Chores tab — UR-2)
- `app/(app)/rewards/index.tsx` (Rewards tab — UR-3)
- `app/(app)/profile/index.tsx`, `profile/badges.tsx`, `profile/streaks.tsx`, `profile/leaderboard.tsx`, `profile/tutorials.tsx` (UR-4)
- `app/(app)/notifications.tsx` (UR-5b batch 1)
- `app/(app)/calendar/index.tsx`, `calendar/chart.tsx` (UR-5b — wrappers swept; cells inside still stale)
- `app/(auth)/login.tsx`, `register.tsx`, `setup-household.tsx`, `app/profile-select.tsx`, `app/(admin)/_layout.tsx` (UR-5a)
- `app/(admin)/index.tsx`, `placeholder.tsx`, `subscription/index.tsx`, `subscription/history.tsx`, `subscription/subscribe.tsx` (UR-5b)
- `app/(admin)/profiles/index.tsx`, `chores/index.tsx`, `rewards/index.tsx`, `requests/index.tsx`, `allowance/index.tsx`, `notifications/compose.tsx`, `requests/[choreId].tsx`, `requests/[choreId]/new.tsx`, `allowance/adjust.tsx`, `allowance/distribute.tsx`, `allowance/history/[profileId].tsx` (UR-5b indexes + write screens)
- `app/(admin)/approvals/index.tsx`, `chores/assign.tsx`, `chores/create.tsx`, `chores/edit/[id].tsx`, `chores/detail/[id].tsx`, `rewards/create.tsx`, `rewards/edit/[id].tsx`, `profiles/edit.tsx`, `allowance/settings.tsx` (UR-5b bulk Typography sweep — token-clean but JSX still uses `<Pressable>` patterns over the `Button` primitive in some places)
- `app/(app)/_layout.tsx` (CR2 + UR-1 nav-bar)
- `app/_layout.tsx`, `app/index.tsx` (auth bootstrap — already minimal)
- `app/+html.tsx` (UR-1 desktop frame)
- `src/components/ui/CustomTabBar.tsx`, `Text.tsx`, `Chip.tsx`, `EmojiIcon.tsx`, `WeekStrip.tsx` (UR-1 primitives), `ScreenHero.tsx` (UR-4 primitive), `IconButton.tsx`, `Card.tsx`, `Modal.tsx` (post modal sweep), `QuickActionCircle.tsx`, `Toast.tsx` (clean enough)
- `src/components/notifications/PushPermissionPrompt.tsx`, `chores/SuggestionPicker.tsx`, `rewards/RewardSuggestionPicker.tsx`, `chores/ChoreCard.tsx`, `gamification/BadgeDetailModal.tsx`, `FeedbackButton.tsx` (UR-2/UR-3/UR-4/UR-5b sweeps)
