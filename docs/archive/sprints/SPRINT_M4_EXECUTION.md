# Sprint M4: Admin + Notifications + Tutorials + Subscription — Execution Document

**Sprint:** M4 (Phase 1, Sprint 4 of 4 — FINAL)
**Duration:** ~1 week
**Scope:** Admin household settings home, manage profiles screen, approvals queue (pending chores + rewards with approve/reject), notification center upgrades (grouped by type, mark as read, navigate to source), push notification permission prompt, admin custom notification creation (title, message, recipient selection), tutorial popup component (text blurb + "Got It" / "Skip All"), tutorial settings page, subscription status screen, subscribe flow (plan selection → in-app browser placeholder → success/failure)
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** M1 + M2 + M3 complete (design tokens, component library, navigation, all Zustand stores, chore system, reward shop, gamification, allowance, profile data)

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors, spacing, typography, or shadow definitions. Reference `src/constants/colors.ts`, `typography.ts`, `spacing.ts`, `borderRadius.ts`, `shadows.ts` from M1.

### Additional Subscription Status Colors (use existing semantic tokens)
```
No Subscription → textTertiary (#94A3B8)
Trial            → info (#3b82f6)
Active           → success (#22c55e)
Cancelled        → warning (#f59e0b)
Expired          → error (#ef4444)
```

---

## 2. What's NOT In Scope

Explicitly excluded from M4:

- **Routines** — V2 only. No routine notification types, no routine tutorials, no routine approvals
- **Multi-step tutorials** — V2 only. Tutorials are single text blurb popups, no "Next Tip" flow, no visual guides/animations
- **Routine Setup tutorial** — Bryson's diagrams show 8 tutorial features including "Routine Setup". We skip that one → **7 tutorials total**
- **Routine notification types** — Bryson's notification categories include "Routine Pending/Approved/Denied". We skip those → **~13 notification types for Tier 1**
- **Family plan tier** — Bryson's subscribe flow shows Family/Annual/Monthly. Per spec, we build **2 plans only: Monthly ($7.99) and Annual ($39.99)**
- **Real Stripe integration** — Subscribe flow is a mock in-app browser placeholder. No actual Stripe Checkout session
- **Real push notifications** — Permission prompt is mock UI only, no actual Expo Push Notification registration
- **Real payment website** — No Django template pages. Mock WebView placeholder only

---

## 3. Screen Specifications

### Screen 1: Admin Settings Home (UPGRADE from M1 placeholder)
**Route:** `app/(admin)/index.tsx`
**Purpose:** Landing page after PIN entry — all admin sections now functional
**Context:** M1 built this as a grid with placeholder cards for future sprints. M4 makes ALL cards navigate to real screens.

**UI:**
- "Household Settings" heading with household name subtitle ("The Johnson Family")
- Grid of section cards (2 columns), each with icon + title + brief description + chevron:
  1. **Manage Profiles** — person icon, "Add, edit, or remove family members"
  2. **Manage Chores** — checklist icon, "Create and configure chores" (→ existing M2 admin chore screens)
  3. **Assign Chores** — users icon, "Assign chores to family members" (→ existing M2 assignment screens)
  4. **Manage Rewards** — gift icon, "Create and manage rewards" (→ existing M3 admin reward screens)
  5. **Allowance** — wallet icon, "Configure and distribute allowance" (→ existing M3 allowance screens)
  6. **Approvals** — checkmark-circle icon, "Review pending items" + **pending count badge** (red accent circle with number, e.g., "3")
  7. **Send Notification** — bell icon, "Send a custom alert to family"
  8. **Subscription** — credit-card icon, "Manage your subscription plan"
- "Back to App" button at bottom

**What changes from M1:** Remove all "Coming in Sprint MX" placeholder text. All cards now navigate to real screens. Approvals card shows a dynamic pending count badge from mock data.

---

### Screen 2: Manage Profiles
**Route:** `app/(admin)/profiles/index.tsx`
**Purpose:** List, edit, and delete household profiles
**UI:**
- "Manage Profiles" header with back button
- List of all household profiles, each row showing:
  - Avatar (image or color circle with initials)
  - Name (bold)
  - Role badge ("Parent" or "Child")
  - Level indicator ("Lv 3")
  - Chevron → navigate to edit screen
- **"Add Profile" button** at bottom — navigates to profile creation flow (reuse existing M1 profile creation screens)

**Edit Profile Screen** (`app/(admin)/profiles/[id].tsx`):
- Pre-filled form with current profile data:
  - Name (text input)
  - Avatar (image picker — camera/gallery, reuse M1 avatar component)
  - Date of Birth (date picker)
  - Role (selector: Parent/Child — disabled if only 1 admin left)
- **"Save Changes"** primary button → success toast "Profile updated"
- **"Delete Profile"** destructive button (red text, at bottom) → confirmation dialog:
  - "Delete [Name]'s Profile?"
  - "This will remove all their data including chore history, badges, and rewards."
  - "Cancel" / "Delete" (red) buttons
  - Cannot delete if it's the last admin profile — show error toast "Cannot delete the only admin profile"

---

### Screen 3: Approvals Queue
**Route:** `app/(admin)/approvals/index.tsx`
**Purpose:** Admin reviews and acts on pending chore completions and reward redemptions
**Reference:** Bryson's vibe-coded diagrams show this as a two-tab interface

**UI:**
- "Approvals" header with back button + pending count in header ("3 pending")
- **Two tabs:** "Pending Chores" | "Pending Rewards"
- Empty state per tab: illustration + "No pending [chores/rewards] to review"

**Pending Chores Tab:**
Each card shows:
- Chore name (bold, e.g., "Clean Kitchen")
- Who completed it (avatar + name, e.g., "Emma")
- Photo thumbnail (if photo was submitted — tappable to view full size in a modal)
- Checklist completion status (e.g., "3/3 items completed" with green checkmark, or "2/3 items" with warning indicator)
- Timestamp ("2 hours ago")
- **Action buttons:**
  - **"Approve"** (primary/success green button) → mock XP award animation: show floating "+20 XP" text that animates upward and fades, card slides out of list, success toast "Chore approved! +20 XP awarded"
  - **"Reject"** (outline/error red button) → expands to show:
    - Feedback text input ("Reason for rejection..." placeholder)
    - "Submit Rejection" button
    - Card slides out on submit, toast "Chore sent back for redo"

**Pending Rewards Tab:**
Each card shows:
- Reward name (bold, e.g., "Movie Night")
- Who redeemed (avatar + name, e.g., "Jack")
- Points spent ("150 pts" with coin icon)
- Scheduled date/time (if the reward was scheduled, e.g., "Scheduled for Saturday 7pm")
- Timestamp of redemption request
- **Action buttons:**
  - **"Approve"** (primary/success button) → card slides out, toast "Reward approved!"
  - **"Deny"** (outline/error button) → expands to show:
    - Reason input ("Reason for denial..." placeholder)
    - "Submit Denial" button
    - Card slides out on submit, toast "Reward denied. Points refunded."

---

### Screen 4: Notification Center (UPGRADE from M1)
**Route:** `app/(app)/notifications.tsx`
**Purpose:** All notifications past and present, now grouped by type with navigation
**Context:** M1 built a basic notification center grouped by time (Today/Yesterday/Earlier). M4 upgrades it.

**Upgraded UI:**
- "Notifications" header + "Mark All Read" link (right side)
- **Toggle:** "By Time" | "By Type" — defaults to "By Time"
- **By Time view** (existing M1 behavior, keep as-is):
  - Grouped: "Today", "Yesterday", "Earlier"
  - Each notification card: type icon, title (bold), body, timestamp, unread blue dot
- **By Type view** (new):
  - Grouped sections by notification category:
    - "Chore Updates" (assigned, pending, approved, rejected)
    - "Reward Updates" (pending, approved, denied)
    - "Badges & Levels" (badge earned, level up)
    - "Allowance" (due, paid, adjusted)
    - "Custom Alerts" (parent custom notifications)
  - Each section: collapsible header with count, same card format as By Time view
- **Tap any notification → navigate to source:**
  - Chore notifications → chore detail screen (or toast "Navigate to chore" if route doesn't exist for that mock item)
  - Reward notifications → reward detail / redemption history
  - Badge notifications → badge collection
  - Level up → profile stats
  - Allowance → allowance view
  - Custom alert → just mark as read (no specific destination)
- **Mark as read:** tapping a notification marks it as read (removes blue dot). "Mark All Read" marks all.

---

### Screen 5: Push Notification Permission Prompt (UPGRADE from M1)
**Route:** Component at `src/components/notifications/PushPermissionPrompt.tsx`
**Purpose:** Mock OS-style permission dialog on first profile login
**Context:** M1 already has a basic "Stay in the Loop!" prompt. M4 upgrades it to look more like an OS dialog.

**UI:**
- Modal overlay (semi-transparent dark background)
- Centered card:
  - Bell icon (large, primary color)
  - **"Stay in the Loop!"** heading
  - "Get notified when chores are approved, rewards are earned, badges are unlocked, and more." body text
  - **"Enable Notifications"** primary button → dismiss modal, set `pushEnabled: true` in mock store
  - **"Maybe Later"** secondary text link → dismiss modal, set `pushEnabled: false`
- Show once per profile on first login to that profile (track in Zustand `notificationStore` per profile ID)
- **Mock only** — does NOT actually call `Notifications.requestPermissionsAsync()`. That happens in backend integration phase.

**Delivery logic (from Bryson's Device Setup flow):**
- Per the flow diagrams: first login on device → prompt. If user allows → register device for that user's notifications. If deny → in-app only.
- For mock: we just track a boolean per profile. When `pushEnabled` is true, the notification card in notification center can show a small "Push" indicator. When false, just "In-App".

---

### Screen 6: Admin Custom Notification Creation
**Route:** `app/(admin)/notifications/create.tsx`
**Purpose:** Admin creates and sends a custom notification to family members
**Reference:** Bryson's Parent Custom Notification flow — Enter Title → Enter Message → Select Recipients → Send

**UI:**
- "Send Notification" header with back button
- **Title input:** text input, "Notification Title" label, placeholder "e.g., Family Game Night!"
- **Message input:** textarea (multi-line, 4+ rows), "Message" label, placeholder "e.g., Reminder: Game night at 7pm tonight!"
- **Recipient Selection:**
  - "Send To" label
  - **"All Family Members"** checkbox (default checked) — when checked, all individual checkboxes below are also checked and disabled
  - Individual profile checkboxes (with avatar + name), unchecking "All" enables individual selection
  - Must select at least 1 recipient
- **"Send Notification"** primary button (full-width, bottom)
  - Validation: title required, message required, at least 1 recipient
  - On send: success toast "Notification sent to [X] family members!"
  - Add the custom notification to mock notification data for each selected recipient
  - Navigate back to admin home

---

### Screen 7: Tutorial Popup Component
**Route:** `src/components/tutorials/TutorialPopup.tsx`
**Purpose:** Reusable modal that appears on first visit to specific feature screens
**Reference:** Bryson's Pop-Up Tutorial System flow — single text blurb, "Got It" / "Skip All"

**UI:**
- **Semi-transparent overlay** (dark background, tappable outside does NOT dismiss — must use buttons)
- **Centered card** (surface background, rounded corners, padding):
  - Feature icon (top, relevant to the feature being explained)
  - **Title** (bold, h3, e.g., "Welcome to the Reward Shop!")
  - **Body text** (body size, 2-3 sentences explaining the feature)
  - **"Got It"** primary button — dismisses popup, marks this tutorial as seen for this profile
  - **"Skip All Tutorials"** text link (below button, textSecondary color) — dismisses popup, sets global skip flag for this profile

**7 Feature Tutorials (content):**

| Feature Key | Screen Route | Title | Body Text |
|---|---|---|---|
| `chore_creation` | Admin chore creation | "Creating Chores" | "Create chores by setting a name, effort level, and point value. Choose a schedule type and assign it to family members. Chores with points require approval when completed." |
| `reward_shop` | Rewards tab | "Welcome to the Reward Shop!" | "Browse rewards created by your parents. Use your earned points to redeem rewards like screen time, activities, or allowance. Some rewards have limits, so plan wisely!" |
| `badge_collection` | Profile > Badges | "Your Badge Collection" | "Earn badges by completing the same chore repeatedly. There are 8 tiers from Common to Ultimate. Keep completing chores to unlock higher tiers!" |
| `allowance_view` | Allowance screen | "Your Allowance" | "Your parents can set up a scheduled allowance that adds points automatically. Check here to see your allowance schedule and history." |
| `leaderboard` | Profile > Leaderboard | "Family Leaderboard" | "See how you rank against other family members! Compare XP, levels, and chore completions. Complete more chores to climb the ranks!" |
| `notification_center` | Notifications screen | "Notification Center" | "All your notifications in one place. See when chores are approved, rewards are earned, and more. Tap any notification to go to the related screen." |
| `profile_stats` | Profile tab | "Your Stats" | "Track your XP, level progress, and achievements here. See your completion stats per chore and your current streaks." |

**Integration:** Wire the TutorialPopup into each of the 7 screens listed above. On screen mount, check `tutorialStore` → if not seen AND tutorials not globally skipped → show popup.

---

### Screen 8: Tutorial Settings
**Route:** `app/(app)/tutorials/index.tsx`
**Purpose:** Manage tutorial preferences — reset, enable, or disable all tutorials
**Reference:** Bryson's Tutorial Settings flow — Profile Settings → Tutorial Preferences → Reset All / Enable / Disable

**UI:**
- "Tutorial Preferences" header with back button
- **List of all 7 tutorials**, each row showing:
  - Feature name (e.g., "Chore Creation")
  - Status indicator: green checkmark + "Seen" or grey circle + "Not Seen"
  - No individual toggle (per Bryson's flow, controls are global only)
- **Divider**
- **Action buttons (stacked):**
  - **"Reset All Tutorials"** — outline button → confirmation dialog "Reset all tutorials? You'll see tutorial popups again when visiting each feature." → Yes: clear all seen flags for this profile, toast "Tutorials reset"
  - **"Re-enable Tutorials"** — outline button (only shown if globally skipped) → clears skip flag, toast "Tutorials re-enabled"
  - **"Skip All Tutorials"** — destructive text button → sets global skip flag, marks all as seen, toast "All tutorials skipped"

**Entry point:** Profile Settings (child settings or admin settings) → add "Tutorial Preferences" row that navigates here.

---

### Screen 9: Subscription Status
**Route:** `app/(app)/subscription/index.tsx`
**Purpose:** Display current subscription status and plan details
**Reference:** Bryson's Subscription Management flow — Profile Settings → Subscription Status → View Current Plan → Options

**UI:**
- "Subscription" header with back button

**Layout varies by subscription state:**

**State: No Subscription**
- Large illustration or icon (lock or sparkle)
- "Unlock HouseHeld" heading
- "Start your free 1-month trial today" subheading
- **Plan comparison cards** (side by side or stacked):
  - **Monthly:** "$7.99/mo" — "Billed monthly" subtitle
  - **Annual:** "$39.99/yr" — "$3.33/mo" subtitle + **"SAVE 58%"** badge (accent/success color)
- "1-month free trial included" callout (info color banner)
- **"Start Free Trial"** primary button (full-width) → navigates to subscribe flow

**State: Trial**
- Status badge: "Trial" (info blue)
- "Trial ends in X days" prominent text
- Current plan details
- "Subscribe Now" CTA
- Plan comparison cards (same as above)

**State: Active**
- Status badge: "Active" (success green)
- Current plan name ("Annual Plan" or "Monthly Plan")
- "Next billing date: [date]"
- **Management options:**
  - "Change Plan" → navigates to subscribe flow with plan selection
  - "Cancel Subscription" → confirmation dialog:
    - "Cancel Subscription?"
    - "Your subscription will remain active until [period end date]. You won't be charged again."
    - "Keep Subscription" / "Cancel" (red) buttons
    - On confirm: update mock state to "cancelled", toast "Subscription cancelled. Active until [date]"
  - "Payment History" → navigate to payment history screen

**State: Cancelled**
- Status badge: "Cancelled" (warning yellow)
- "Active until [date]" text
- "Your subscription won't renew"
- **"Resubscribe"** primary button → subscribe flow

**State: Expired**
- Status badge: "Expired" (error red)
- "Your subscription has expired"
- Plan comparison cards
- **"Subscribe"** primary button → subscribe flow

**Entry point:** Profile Settings → add "Subscription" row that navigates here.

---

### Screen 10: Subscribe Flow
**Route:** `app/(app)/subscription/subscribe.tsx`
**Purpose:** Plan selection and mock payment flow
**Reference:** Bryson's Subscribe Flow — User Taps Subscribe → Display Plan Options → Select Plan → Redirect to Payment Website → Stripe Checkout → Success/Failure

**UI — Step 1: Plan Selection**
- "Choose Your Plan" heading
- **Two plan cards** (selectable, radio-style):
  - **Monthly Plan card:**
    - "$7.99" large price
    - "/month" subtitle
    - "Billed monthly" detail
    - Selection ring (outline when unselected, filled primary when selected)
  - **Annual Plan card:**
    - "$39.99" large price
    - "/year" subtitle
    - "$3.33/mo" calculated monthly
    - **"SAVE 58%"** badge
    - **"BEST VALUE"** ribbon/tag
    - Selection ring
- "1-month free trial" info banner (if first-time subscriber)
- **"Subscribe"** primary button (full-width) → proceed to Step 2

**UI — Step 2: Mock In-App Browser**
- Mock WebView placeholder screen:
  - Browser-style header bar with URL text "payment.househeld.com" (grey, non-editable)
  - "Close" X button (top-left or top-right)
  - Content area shows:
    - Loading spinner briefly (1 second)
    - Then: "Redirecting to secure payment..." text
    - HouseHeld logo
    - Selected plan summary ("Monthly Plan — $7.99/mo" or "Annual Plan — $39.99/yr")
    - Mock "Stripe Checkout" branded area with:
      - "Enter Payment Details" label
      - Mock card input field (pre-filled with "•••• •••• •••• 4242")
      - "Review Order" summary
    - **"Complete Payment"** button → triggers success or failure (mock always succeeds)

**UI — Step 3a: Success**
- Green checkmark circle (animated, scale up)
- "Payment Confirmed!" heading
- "Subscription Activated" subheading (success green)
- Plan summary ("Annual Plan — Active")
- **"Return to App"** primary button → navigate back to subscription status screen, update mock state to "active"

**UI — Step 3b: Failure (accessible via mock toggle for testing)**
- Red X circle
- "Payment Failed" heading
- "There was an issue processing your payment." body text
- **"Try Again"** primary button → go back to Step 2
- **"Return to App"** text link → navigate back without subscription

---

### Screen 11: Payment History
**Route:** `app/(app)/subscription/history.tsx`
**Purpose:** View past payment transactions
**UI:**
- "Payment History" header with back button
- List of mock transactions, each showing:
  - Date ("Jan 15, 2026")
  - Description ("Annual Plan — Renewal" or "Monthly Plan — Payment")
  - Amount ("$39.99" or "$7.99")
  - Status badge: "Paid" (success green) or "Refunded" (warning yellow)
- Empty state if no subscription history: "No payment history yet"

---

## 4. Mock Data

### Approvals Mock Data

```typescript
// src/mocks/approvals.ts
import { mockProfiles } from './profiles';

export type ApprovalType = 'chore' | 'reward';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface ChoreApproval {
  id: string;
  type: 'chore';
  choreName: string;
  choreId: string;
  completedBy: { id: string; name: string; avatar: string | null };
  photoUrl: string | null;
  checklistTotal: number;
  checklistCompleted: number;
  xpReward: number;
  timestamp: string;
  status: ApprovalStatus;
  rejectionFeedback?: string;
}

export interface RewardApproval {
  id: string;
  type: 'reward';
  rewardName: string;
  rewardId: string;
  redeemedBy: { id: string; name: string; avatar: string | null };
  pointsSpent: number;
  scheduledDate?: string;
  scheduledTime?: string;
  timestamp: string;
  status: ApprovalStatus;
  denialReason?: string;
}

export const mockChoreApprovals: ChoreApproval[] = [
  {
    id: 'ca-001', type: 'chore', choreName: 'Clean Kitchen',
    choreId: 'c-001',
    completedBy: { id: 'p-003', name: 'Emma', avatar: null },
    photoUrl: 'https://picsum.photos/200/200?random=1',
    checklistTotal: 3, checklistCompleted: 3, xpReward: 30,
    timestamp: '2026-02-24T15:30:00Z', status: 'pending',
  },
  {
    id: 'ca-002', type: 'chore', choreName: 'Make Bed',
    choreId: 'c-002',
    completedBy: { id: 'p-004', name: 'Jack', avatar: null },
    photoUrl: null,
    checklistTotal: 2, checklistCompleted: 2, xpReward: 10,
    timestamp: '2026-02-24T14:00:00Z', status: 'pending',
  },
  {
    id: 'ca-003', type: 'chore', choreName: 'Vacuum Living Room',
    choreId: 'c-003',
    completedBy: { id: 'p-003', name: 'Emma', avatar: null },
    photoUrl: 'https://picsum.photos/200/200?random=2',
    checklistTotal: 4, checklistCompleted: 3, xpReward: 20,
    timestamp: '2026-02-24T10:15:00Z', status: 'pending',
  },
];

export const mockRewardApprovals: RewardApproval[] = [
  {
    id: 'ra-001', type: 'reward', rewardName: 'Movie Night',
    rewardId: 'rw-001',
    redeemedBy: { id: 'p-004', name: 'Jack', avatar: null },
    pointsSpent: 150,
    scheduledDate: '2026-02-28', scheduledTime: '19:00',
    timestamp: '2026-02-24T12:00:00Z', status: 'pending',
  },
  {
    id: 'ra-002', type: 'reward', rewardName: 'Extra Screen Time (30 min)',
    rewardId: 'rw-002',
    redeemedBy: { id: 'p-003', name: 'Emma', avatar: null },
    pointsSpent: 50,
    timestamp: '2026-02-24T09:30:00Z', status: 'pending',
  },
];
```

### Subscription Mock Data

```typescript
// src/mocks/subscription.ts

export type SubscriptionStatus = 'none' | 'trial' | 'active' | 'cancelled' | 'expired';

export interface SubscriptionPlan {
  id: string;
  name: string;
  price: number;
  interval: 'month' | 'year';
  pricePerMonth: number;
  savingsPercent?: number;
}

export interface SubscriptionState {
  status: SubscriptionStatus;
  planId: string | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  cancelledAt: string | null;
}

export const PLANS: SubscriptionPlan[] = [
  {
    id: 'plan_monthly',
    name: 'Monthly Plan',
    price: 7.99,
    interval: 'month',
    pricePerMonth: 7.99,
  },
  {
    id: 'plan_annual',
    name: 'Annual Plan',
    price: 39.99,
    interval: 'year',
    pricePerMonth: 3.33,
    savingsPercent: 58,
  },
];

// Default mock state — change this to test different states
export const mockSubscription: SubscriptionState = {
  status: 'none',
  planId: null,
  trialEndsAt: null,
  currentPeriodEnd: null,
  cancelledAt: null,
};

export const mockPaymentHistory = [
  {
    id: 'ph-001', date: '2026-01-15',
    description: 'Annual Plan — Payment',
    amount: 39.99, status: 'paid' as const,
  },
  {
    id: 'ph-002', date: '2025-01-15',
    description: 'Annual Plan — Payment',
    amount: 39.99, status: 'paid' as const,
  },
];
```

### Tutorial Mock Data

```typescript
// src/mocks/tutorials.ts

export interface TutorialContent {
  featureKey: string;
  title: string;
  body: string;
  icon: string; // icon name from your icon set
}

export const TUTORIAL_CONTENT: TutorialContent[] = [
  {
    featureKey: 'chore_creation',
    title: 'Creating Chores',
    body: 'Create chores by setting a name, effort level, and point value. Choose a schedule type and assign it to family members. Chores with points require approval when completed.',
    icon: 'clipboard-list',
  },
  {
    featureKey: 'reward_shop',
    title: 'Welcome to the Reward Shop!',
    body: 'Browse rewards created by your parents. Use your earned points to redeem rewards like screen time, activities, or allowance. Some rewards have limits, so plan wisely!',
    icon: 'gift',
  },
  {
    featureKey: 'badge_collection',
    title: 'Your Badge Collection',
    body: 'Earn badges by completing the same chore repeatedly. There are 8 tiers from Common to Ultimate. Keep completing chores to unlock higher tiers!',
    icon: 'shield-check',
  },
  {
    featureKey: 'allowance_view',
    title: 'Your Allowance',
    body: 'Your parents can set up a scheduled allowance that adds points automatically. Check here to see your allowance schedule and history.',
    icon: 'wallet',
  },
  {
    featureKey: 'leaderboard',
    title: 'Family Leaderboard',
    body: 'See how you rank against other family members! Compare XP, levels, and chore completions. Complete more chores to climb the ranks!',
    icon: 'trophy',
  },
  {
    featureKey: 'notification_center',
    title: 'Notification Center',
    body: 'All your notifications in one place. See when chores are approved, rewards are earned, and more. Tap any notification to go to the related screen.',
    icon: 'bell',
  },
  {
    featureKey: 'profile_stats',
    title: 'Your Stats',
    body: 'Track your XP, level progress, and achievements here. See your completion stats per chore and your current streaks.',
    icon: 'chart-bar',
  },
];
```

### Custom Notification Mock Data

```typescript
// Add to src/mocks/notifications.ts

export interface CustomNotificationDraft {
  title: string;
  message: string;
  recipientIds: string[]; // profile IDs, or ['all']
}

// Example sent custom notifications (add to existing mock notifications array)
export const mockCustomNotifications = [
  {
    id: 'n-020', type: 'custom_alert',
    title: 'Family Game Night!',
    body: 'Reminder: Game night at 7pm tonight! Finish your chores first.',
    isRead: false,
    createdAt: '2026-02-24T17:00:00Z',
    data: { senderId: 'p-001' }, // Mom sent it
  },
  {
    id: 'n-021', type: 'custom_alert',
    title: 'Grocery Shopping',
    body: 'We\'re going grocery shopping at 3pm. Let me know if you need anything.',
    isRead: true,
    createdAt: '2026-02-23T11:00:00Z',
    data: { senderId: 'p-002' }, // Dad sent it
  },
];
```

---

## 5. Zustand Stores

### New Stores

```typescript
// src/stores/approvalStore.ts
// Manages: pendingChoreApprovals, pendingRewardApprovals
// Actions:
//   approveChore(id) → remove from pending, add XP to profile (mock), create approved notification
//   rejectChore(id, feedback) → remove from pending, create rejected notification
//   approveReward(id) → remove from pending, create approved notification
//   denyReward(id, reason) → remove from pending, refund points (mock), create denied notification
//   getPendingCount() → total pending across both types

// src/stores/subscriptionStore.ts
// Manages: status, planId, trialEndsAt, currentPeriodEnd, cancelledAt
// Actions:
//   subscribe(planId) → set status to 'active' (or 'trial' if first time), set planId, set currentPeriodEnd
//   cancelSubscription() → set status to 'cancelled', set cancelledAt
//   resubscribe(planId) → set status to 'active'
//   getStatusDisplay() → returns label + color for current status
```

### Updated Stores

```typescript
// src/stores/tutorialStore.ts (created in M1, now fully wired)
// Manages: seenTutorials (Record<profileId, Record<featureKey, boolean>>), skippedAll (Record<profileId, boolean>)
// Actions:
//   markSeen(profileId, featureKey) → set seenTutorials[profileId][featureKey] = true
//   skipAll(profileId) → set skippedAll[profileId] = true, mark all features as seen
//   resetAll(profileId) → clear all seenTutorials for profile, set skippedAll = false
//   enableTutorials(profileId) → set skippedAll = false (without clearing seen flags)
//   shouldShowTutorial(profileId, featureKey) → return !skippedAll && !seenTutorials[featureKey]

// src/stores/notificationStore.ts (upgrade from M1)
// ADD: groupByType() → returns notifications grouped by category
// ADD: navigateToSource(notification) → returns route string based on notification type
// ADD: addCustomNotification(title, message, recipientIds) → creates and adds notification items
// ADD: pushEnabled per profile (Record<profileId, boolean>)
// ADD: setPushEnabled(profileId, enabled) → toggle push preference
```

---

## 6. New Components

```
src/components/approvals/
  ApprovalCard.tsx        — Card for chore or reward approval with action buttons
  ApprovalXPAnimation.tsx — Floating "+20 XP" animation on approve
  PhotoPreviewModal.tsx   — Full-screen photo viewer for submitted chore photos
  RejectionInput.tsx      — Expandable text input for rejection/denial feedback

src/components/tutorials/
  TutorialPopup.tsx       — Modal overlay with feature explanation, "Got It" + "Skip All"

src/components/notifications/
  PushPermissionPrompt.tsx — (upgrade) OS-style mock permission dialog
  NotificationTypeGroup.tsx — Collapsible section for "By Type" grouping
  RecipientPicker.tsx      — "All" checkbox + individual profile checkboxes

src/components/subscription/
  PlanCard.tsx            — Selectable plan card with price, interval, savings badge
  StatusBadge.tsx         — Colored badge for subscription status (None/Trial/Active/etc.)
  MockWebView.tsx         — Fake in-app browser with URL bar, loading, Stripe-style UI
  PaymentResultScreen.tsx — Success (green check) or Failure (red X) with actions
```

---

## 7. Navigation Updates

### New Routes

```
app/(admin)/
  profiles/
    index.tsx            — Profile list
    [id].tsx             — Edit profile
  approvals/
    index.tsx            — Approvals queue (two tabs)
  notifications/
    create.tsx           — Custom notification creation

app/(app)/
  tutorials/
    index.tsx            — Tutorial settings/preferences
  subscription/
    index.tsx            — Subscription status
    subscribe.tsx        — Subscribe flow (plan selection + mock payment)
    history.tsx          — Payment history
```

### Navigation Entry Points

- **Admin Settings Home** → all cards now navigate to real screens (remove placeholders)
- **Profile Settings** (child or parent) → add rows:
  - "Tutorial Preferences" → `app/(app)/tutorials/index.tsx`
  - "Subscription" → `app/(app)/subscription/index.tsx`
- **Notification bell** → existing notification center (now with "By Type" toggle)
- **Approvals card** in admin home → `app/(admin)/approvals/index.tsx`
- **Send Notification card** in admin home → `app/(admin)/notifications/create.tsx`
- **Subscription card** in admin home → `app/(app)/subscription/index.tsx`

---

## 8. Claude Code Prompt

```
Phase 1, Sprint M4: Admin + Notifications + Tutorials + Subscription

Context: HouseHeld family chore app. Sprints M1-M3 are done. ALL MOCK DATA.
This is the FINAL sprint of Phase 1. StatusBar barStyle="dark-content" on all
light screens. Use SafeAreaView from 'react-native-safe-area-context' with
edges={['top', 'bottom']} on all new screens.

Reference the existing design tokens in src/constants/ (Colors, Typography,
Spacing, BorderRadius, Shadows). Do NOT create new color values — use only
existing tokens.

Known pitfalls from M1-M3 code review (avoid these):
- ALWAYS import SafeAreaView from 'react-native-safe-area-context', NEVER
  from 'react-native'. Include edges={['top', 'bottom']}.
- NEVER use hardcoded hex colors. Always reference Colors.xxx tokens.
- deleteProfile MUST check if profile is the last admin before allowing
  deletion (guard already exists in profileStore — reuse it).
- Do NOT use overflow:'hidden' on avatar containers — it clips border rings.
- All selector/picker components that list profiles should use the correct
  filter: chore assignment = members only, notification recipients = ALL
  profiles.

Build these screens and components:

1. Admin Settings Home UPGRADE (app/(admin)/index.tsx) — Remove all
   "Coming in Sprint MX" placeholders. All 8 cards now navigate to real
   screens. Approvals card shows pending count badge (red accent circle
   with number from mock data). Cards: Manage Profiles, Manage Chores
   (existing M2), Assign Chores (existing M2), Manage Rewards (existing M3),
   Allowance (existing M3), Approvals (new), Send Notification (new),
   Subscription (new).

2. Manage Profiles (app/(admin)/profiles/index.tsx) — List all household
   profiles with avatar, name, role badge, level. "Add Profile" button →
   reuse M1 profile creation flow. Each row tappable → edit screen.

   Edit Profile (app/(admin)/profiles/[id].tsx) — Pre-filled form: name,
   avatar (image picker), DOB (date picker), role selector. "Save Changes"
   button → success toast. "Delete Profile" red button → confirmation
   dialog. Cannot delete last admin → error toast.

3. Approvals Queue (app/(admin)/approvals/index.tsx) — Two tabs:
   "Pending Chores" | "Pending Rewards".

   Chore approval card: chore name, completer avatar+name, photo thumbnail
   (tappable → full-screen modal), checklist status (X/Y completed),
   timestamp, XP reward amount. "Approve" green button → floating "+XX XP"
   animation (text animates up and fades), card slides out, success toast.
   "Reject" red outline button → expand feedback text input → "Submit
   Rejection" → card slides out, toast.

   Reward approval card: reward name, redeemer avatar+name, points spent
   with coin icon, scheduled date/time if any, timestamp. "Approve" → card
   out, toast. "Deny" → expand reason input → submit → card out,
   toast "Points refunded."

   Empty state per tab with illustration.

   Use mock data from src/mocks/approvals.ts.

4. Notification Center UPGRADE (app/(app)/notifications.tsx) — Add toggle:
   "By Time" (existing behavior) | "By Type" (new). By Type view groups
   notifications into collapsible sections: "Chore Updates", "Reward Updates",
   "Badges & Levels", "Allowance", "Custom Alerts" — each with count in
   header. Tap any notification → navigate to related screen (chore detail,
   reward detail, badge collection, profile stats, allowance view) or just
   mark as read if no specific destination. Keep existing "Mark All Read"
   functionality.

5. Push Notification Permission Prompt UPGRADE
   (src/components/notifications/PushPermissionPrompt.tsx) — Bell icon,
   "Stay in the Loop!" heading, description text, "Enable Notifications"
   primary button, "Maybe Later" link. Track pushEnabled per profile in
   notificationStore. Show once per profile on first login. Mock only —
   do NOT call actual OS permission APIs.

6. Admin Custom Notification (app/(admin)/notifications/create.tsx) —
   Title input, message textarea, recipient picker: "All Family Members"
   checkbox (when checked, all individuals checked + disabled) + individual
   profile checkboxes with avatar+name. "Send Notification" button →
   validate (title + message + 1+ recipients required) → success toast
   "Notification sent to X family members!" → add mock notification to
   store for each recipient → navigate back.

7. Tutorial Popup Component (src/components/tutorials/TutorialPopup.tsx) —
   Reusable modal: semi-transparent overlay (tapping outside does NOT
   dismiss), centered card with feature icon + title + body text + "Got It"
   primary button + "Skip All Tutorials" text link.

   Wire into 7 screens (show on first visit per profile):
   - Admin chore creation: "Creating Chores" — create chores, set effort...
   - Rewards tab: "Welcome to the Reward Shop!" — browse rewards...
   - Profile > Badges: "Your Badge Collection" — earn badges by completing...
   - Allowance screen: "Your Allowance" — parents set up scheduled...
   - Profile > Leaderboard: "Family Leaderboard" — see how you rank...
   - Notifications screen: "Notification Center" — all notifications...
   - Profile tab: "Your Stats" — track XP, level progress...

   Use tutorialStore to track seen state per profile per feature_key.
   Check shouldShowTutorial on screen mount.

8. Tutorial Settings (app/(app)/tutorials/index.tsx) — List of 7 tutorials
   with feature name + seen/unseen indicator (green check vs grey circle).
   "Reset All Tutorials" button → confirmation → clear all seen flags.
   "Re-enable Tutorials" button (shown only if skipped) → clear skip flag.
   "Skip All Tutorials" destructive text → set global skip flag.

   Add "Tutorial Preferences" row to Profile Settings (both child settings
   and admin settings) that navigates here.

9. Subscription Status (app/(app)/subscription/index.tsx) — Display varies
   by status:
   - None: "Unlock HouseHeld" + plan comparison + "Start Free Trial" CTA
   - Trial: trial days remaining + "Subscribe Now" CTA
   - Active: current plan + next billing date + Change Plan / Cancel /
     Payment History options
   - Cancelled: "Active until [date]" + "Resubscribe" CTA
   - Expired: "Subscription has expired" + plan comparison + "Subscribe" CTA

   Plans: Monthly $7.99/mo, Annual $39.99/yr ($3.33/mo, SAVE 58%).
   Cancel → confirmation dialog → cancels at period end.

   Add "Subscription" row to Profile Settings that navigates here.
   Add "Subscription" card in admin home that navigates here.

10. Subscribe Flow (app/(app)/subscription/subscribe.tsx) —
    Step 1: Plan selection cards (Monthly vs Annual, radio-style selection,
    Annual has "BEST VALUE" tag + "SAVE 58%" badge). "Subscribe" button.

    Step 2: Mock in-app browser. Grey URL bar showing
    "payment.househeld.com". Loading spinner 1 second → mock Stripe
    Checkout UI (plan summary, mock card input "•••• 4242",
    "Complete Payment" button).

    Step 3a Success: Green animated checkmark, "Payment Confirmed!",
    "Subscription Activated", "Return to App" → update store to active,
    navigate to subscription status.

    Step 3b Failure: Red X, "Payment Failed", error message, "Try Again"
    button + "Return to App" link.

    Default behavior: mock always succeeds. Include a small debug toggle
    (only in dev) to test failure state.

11. Payment History (app/(app)/subscription/history.tsx) — List of mock
    transactions: date, description, amount, status badge (Paid green /
    Refunded yellow). Empty state "No payment history yet".

Create these new stores:
- src/stores/approvalStore.ts — pendingChoreApprovals, pendingRewardApprovals,
  approve/reject/deny actions that remove items from pending and create
  notifications in notificationStore
- src/stores/subscriptionStore.ts — status, planId, subscribe/cancel/resubscribe
  actions

Update existing stores:
- notificationStore.ts — add groupByType(), addCustomNotification(),
  pushEnabled per profile, setPushEnabled()
- tutorialStore.ts — fully implement markSeen, skipAll, resetAll,
  enableTutorials, shouldShowTutorial per profile per feature_key

Create mock data files:
- src/mocks/approvals.ts (3 pending chores, 2 pending rewards)
- src/mocks/subscription.ts (plans, default state, payment history)
- src/mocks/tutorials.ts (7 tutorial content items with feature keys, titles,
  body text, icon names)
```

---

## 9. Sprint M4 Completion Checklist

### Admin Screens
- [ ] Admin settings home: all 8 cards navigate to real screens (no placeholders)
- [ ] Approvals card shows pending count badge
- [ ] Manage profiles: list all profiles with avatar, name, role, level
- [ ] Edit profile: pre-filled form, save works, success toast
- [ ] Delete profile: confirmation dialog, cannot delete last admin
- [ ] Add profile: navigates to M1 profile creation flow

### Approvals Queue
- [ ] Two tabs: Pending Chores | Pending Rewards
- [ ] Chore approval card shows: name, completer, photo, checklist status, timestamp
- [ ] Photo thumbnail tappable → full-screen preview modal
- [ ] Approve chore → "+XX XP" floating animation → card slides out → toast
- [ ] Reject chore → feedback input expands → submit → card slides out → toast
- [ ] Reward approval card shows: name, redeemer, points, scheduled date, timestamp
- [ ] Approve reward → card slides out → toast
- [ ] Deny reward → reason input → submit → card slides out → "Points refunded" toast
- [ ] Empty state per tab when no pending items

### Notification Center
- [ ] "By Time" | "By Type" toggle works
- [ ] By Type: grouped sections (Chore Updates, Reward Updates, Badges & Levels, Allowance, Custom Alerts)
- [ ] Each type group: collapsible with count in header
- [ ] Tap notification → navigates to related screen
- [ ] "Mark All Read" still works
- [ ] Unread blue dot indicator works

### Push Notification Prompt
- [ ] Shows once per profile on first login
- [ ] "Enable Notifications" sets pushEnabled = true
- [ ] "Maybe Later" sets pushEnabled = false
- [ ] Does not show again for same profile

### Admin Custom Notification
- [ ] Title input + message textarea
- [ ] "All Family Members" checkbox checks/disables all individuals
- [ ] Individual profile selection with avatars
- [ ] Validation: title + message + 1+ recipients required
- [ ] Send → success toast with recipient count → adds to notification store → navigates back

### Tutorial System
- [ ] TutorialPopup appears on first visit to each of 7 feature screens
- [ ] Popup: icon + title + body + "Got It" button + "Skip All Tutorials" link
- [ ] Tapping outside does NOT dismiss
- [ ] "Got It" marks feature as seen, dismisses
- [ ] "Skip All Tutorials" sets global skip flag, dismisses
- [ ] Tutorial does not appear on subsequent visits to same screen
- [ ] Tutorial Settings: list of 7 tutorials with seen/unseen indicator
- [ ] "Reset All" clears all seen flags → confirmation → toast
- [ ] "Re-enable Tutorials" (shown when skipped) → clears skip flag → toast
- [ ] "Skip All" → sets global skip → toast
- [ ] "Tutorial Preferences" row in Profile Settings navigates to tutorial settings

### Subscription
- [ ] Subscription status screen shows correct UI for each state (none/trial/active/cancelled/expired)
- [ ] Plan comparison: Monthly $7.99 | Annual $39.99 ($3.33/mo, SAVE 58%)
- [ ] "Start Free Trial" / "Subscribe" CTA navigates to subscribe flow
- [ ] Subscribe flow Step 1: plan selection cards (radio-style, Annual has BEST VALUE tag)
- [ ] Subscribe flow Step 2: mock in-app browser with URL bar + mock Stripe UI
- [ ] Subscribe flow Step 3a: success screen with animated checkmark → "Return to App" updates store
- [ ] Subscribe flow Step 3b: failure screen with retry option (testable via debug toggle)
- [ ] Cancel subscription: confirmation dialog → cancels at period end → status updates
- [ ] Payment history: list of mock transactions with status badges
- [ ] "Subscription" row in Profile Settings navigates to subscription status
- [ ] "Subscription" card in admin home navigates to subscription status

### Cross-Cutting
- [ ] StatusBar barStyle="dark-content" on all new light screens
- [ ] SafeAreaView from 'react-native-safe-area-context' (NOT 'react-native') on all new screens
- [ ] All screens use existing design tokens (no new colors, zero hardcoded hex values)
- [ ] No overflow:'hidden' on avatar containers (clips border rings)
- [ ] Delete profile guard: cannot delete last admin profile
- [ ] Recipient picker shows ALL profiles; chore assignee selectors show members only
- [ ] All new stores persist mock state correctly during session
- [ ] All screens work on both iOS and Android simulators

---

## 10. Post-Sprint: Phase 1 Complete Walkthrough

After M4 is built, test this full app flow on both simulators:

1. Launch → splash → register → household setup → create 2+ profiles
2. Profile selection grid → tap child profile
3. Push notification prompt appears (first time)
4. Home dashboard → chores in middle → notification bell shows count
5. Navigate all bottom tabs (Home, Chores, Rewards, Profile)
6. My Chores → chore detail → complete with checklist + photo
7. Calendar → month/week/day/chart views
8. Reward Shop → browse → redeem a reward → scheduling → confirmation
9. Profile → XP/level progress → Badge Collection → Leaderboard
10. Notification Center → By Time works → By Type works → tap navigates
11. Tutorial popup appears on first visit to Reward Shop (and other 6 screens)
12. Settings gear → PIN gate → admin home (all 8 cards functional)
13. Admin: Manage Profiles → edit a profile → save → delete another (not last admin)
14. Admin: Approvals → approve a chore (XP animation) → reject another (with feedback)
15. Admin: Approvals → approve a reward → deny another (with reason, points refunded)
16. Admin: Send Notification → fill title + message → select recipients → send → toast
17. Admin: Subscription → see status → tap Subscribe
18. Subscribe flow → select Annual plan → mock payment → success → return to app
19. Subscription status now shows "Active" → Cancel → confirm → shows "Cancelled"
20. Payment History → see mock transactions
21. Tutorial Settings → reset all → revisit a feature screen → popup reappears
22. Tutorial Settings → skip all → visit another feature → no popup
23. Switch to other profile → push prompt appears again (per profile)
24. All screens: dark-content StatusBar, SafeAreaView, correct spacing/colors
