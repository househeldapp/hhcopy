# Sprint M1: Auth + Profiles + Home — Execution Document

**Sprint:** M1 (Phase 1, Sprint 1 of 4)
**Duration:** ~1.5 weeks
**Scope:** Splash, login/register, household setup, profile creation, Netflix-style profile selection, home dashboard, notification center, bottom tabs, admin PIN gate
**Data:** ALL MOCK DATA — no API calls, no backend integration

---

## 1. Design System

### Brand Personality
This is a **family chore app for kids and parents**. The brand is:
- **Expressive** (not minimal) — vibrant colors, personality in the UI
- **Playful** (not corporate) — fun, engaging, gamification-friendly
- **Approachable** (not luxury) — friendly, warm, easy to use
- **Balanced bold/subtle** — not overwhelming but has presence
- **Leaning human over technical** — emoji-friendly, casual tone

### Colors
```typescript
// src/constants/colors.ts
export const Colors = {
  // Brand
  primary: '#2563EB',        // Main blue
  primaryLight: '#6b95f1',   // Lighter blue (backgrounds, hover states)
  primaryDark: '#0e3b9c',    // Dark blue (pressed states, emphasis)
  secondary: '#ebad25',      // Gold/yellow (rewards, XP, stars, achievements)
  accent: '#eb2563',         // Red/pink (alerts, urgency, notifications badge)

  // Semantic
  success: '#22c55e',        // Approved, completed, streaks
  warning: '#f59e0b',        // Pending, caution
  error: '#ef4444',          // Rejected, errors, overdue
  info: '#3b82f6',           // Informational

  // Neutrals
  background: '#F8FAFC',     // App background (light grey-white)
  surface: '#FFFFFF',        // Card/surface background
  surfaceSecondary: '#F1F5F9', // Secondary surface (grouped sections)
  border: '#E2E8F0',        // Borders, dividers
  textPrimary: '#0F172A',   // Main text (near-black)
  textSecondary: '#64748B', // Secondary text (muted)
  textTertiary: '#94A3B8',  // Placeholder text, disabled
  white: '#FFFFFF',
  black: '#000000',

  // Badge tier colors (for gamification screens later, define now)
  badgeCommon: '#9ca3af',
  badgeUncommon: '#22c55e',
  badgeRare: '#3b82f6',
  badgeEpic: '#8b5cf6',
  badgeElite: '#ec4899',
  badgeLegendary: '#f59e0b',
  badgeMythic: '#ef4444',
  badgeUltimate: '#06b6d4',
};
```

### Typography
```typescript
// src/constants/typography.ts
// Font: Inter (use expo-google-fonts/inter or system font fallback)
export const Typography = {
  fontFamily: {
    regular: 'Inter_400Regular',
    medium: 'Inter_500Medium',
    semiBold: 'Inter_600SemiBold',
    bold: 'Inter_700Bold',
  },
  // Sizes
  h1: { fontSize: 28, lineHeight: 36, fontFamily: 'Inter_700Bold' },
  h2: { fontSize: 24, lineHeight: 32, fontFamily: 'Inter_600SemiBold' },
  h3: { fontSize: 20, lineHeight: 28, fontFamily: 'Inter_600SemiBold' },
  h4: { fontSize: 18, lineHeight: 24, fontFamily: 'Inter_600SemiBold' },
  bodyLarge: { fontSize: 16, lineHeight: 24, fontFamily: 'Inter_400Regular' },
  body: { fontSize: 14, lineHeight: 20, fontFamily: 'Inter_400Regular' },
  bodySmall: { fontSize: 12, lineHeight: 16, fontFamily: 'Inter_400Regular' },
  caption: { fontSize: 11, lineHeight: 14, fontFamily: 'Inter_500Medium' },
  button: { fontSize: 16, lineHeight: 20, fontFamily: 'Inter_600SemiBold' },
  buttonSmall: { fontSize: 14, lineHeight: 18, fontFamily: 'Inter_500Medium' },
};
```

### Spacing
```typescript
// src/constants/spacing.ts
export const Spacing = {
  xs: 8,
  sm: 12,
  md: 20,
  lg: 32,
  xl: 48,
};
```

### Border Radius
```typescript
// src/constants/borderRadius.ts
export const BorderRadius = {
  sm: 6,
  md: 12,
  lg: 16,
  full: 24,   // Pill buttons, tags
  circle: 999, // Avatars, round buttons
};
```

### Shadows
```typescript
// src/constants/shadows.ts
// Style: Subtle (soft elevation, not flat, not heavy)
import { Platform } from 'react-native';

export const Shadows = {
  sm: Platform.select({
    ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2 },
    android: { elevation: 1 },
  }),
  md: Platform.select({
    ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.07, shadowRadius: 6 },
    android: { elevation: 3 },
  }),
  lg: Platform.select({
    ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.1, shadowRadius: 15 },
    android: { elevation: 6 },
  }),
};
```

### Logo
The HouseHeld logo is at `assets/images/househeld_logo.svg`. Use it on the splash screen, login screen, and profile selection screen.

---

## 2. User Flow (Exact sequence from discovery diagrams)

### Flow A: New User Registration
```
Open App
  → First Time? (no stored auth token)
    → YES → Create Account Screen
      → Enter Email/Password
      → Set Master PIN (4-6 digits)
      → Create Household Name
      → Add First Profile
        → Enter Name
        → Select Profile Image (avatar picker)
        → User Under 13? (calculate from DOB)
          → YES → COPPA Consent / Parent Approval screen
          → NO → skip
        → Profile Created ✓
      → Add More Profiles?
        → YES → loop back to profile creation
        → NO → Setup Complete → Profile Selection Grid
```

### Flow B: Returning User Login
```
Open App
  → First Time? (has stored refresh token)
    → NO → Refresh token
      → SUCCESS → Profile Selection (Netflix-style Grid)
      → FAILED → Login Screen
  → Profile Selection
    → Tap Profile
    → Device Notifications Enabled for User?
      → NO → Prompt Push Notification Opt-in
      → YES → skip
    → Enter App Home
```

### Flow C: Admin Access
```
From App Home
  → Access Household Settings? (tap settings gear)
    → NO → Continue Using App
    → YES → Enter Master PIN
      → PIN Correct?
        → YES → Household Settings (admin area)
        → NO → Retry or Cancel
```

### Key Details (from discovery doc)
- Parent creates account with email/password
- Master PIN (4-6 digits) protects admin access
- Netflix-style profile selection on app open
- Device-level push notification opt-in per user
- COPPA consent required for users under 13

### States
- New user | Returning user | Profile selection | PIN entry

---

## 3. Screen Specifications

### Screen 1: Splash / Loading
**Route:** `app/index.tsx` (initial render while checking auth)
**Purpose:** Show logo while checking for stored refresh token
**UI:**
- Centered HouseHeld logo (househeld_logo.svg)
- App background color
- Subtle loading indicator below logo
- Auto-routes: has valid token → profile selection, no token → login

### Screen 2: Login
**Route:** `app/(auth)/login.tsx`
**Purpose:** Email + password login for returning users
**UI:**
- HouseHeld logo at top
- "Welcome Back" heading
- Email input field
- Password input field (with show/hide toggle)
- "Log In" primary button (full width, primary color)
- "Don't have an account? Sign Up" link at bottom
- Form validation: email format, password required

### Screen 3: Register
**Route:** `app/(auth)/register.tsx`
**Purpose:** New account creation
**UI:**
- HouseHeld logo at top
- "Create Account" heading
- Email input field
- Password input field (with show/hide toggle, strength indicator)
- Confirm Password input field
- "Create Account" primary button
- "Already have an account? Log In" link
- Validation: email format, password min 12 chars (Benmore standard), passwords match

### Screen 4: Household Setup
**Route:** `app/(auth)/setup-household.tsx`
**Purpose:** Create household name + set master PIN
**UI:**
- Progress indicator (step 1 of 2 — household, then profiles)
- "Name Your Household" heading
- Household name input (e.g., "The Smith Family")
- "Set Master PIN" section
  - Explanation text: "This PIN protects parent-only settings"
  - PIN input (4-6 digit, numeric keypad, dots for each digit)
  - Confirm PIN input
- "Continue" button
- Validation: name required, PIN 4-6 digits, PINs match

### Screen 5: Profile Creation
**Route:** `app/(auth)/create-profile.tsx`
**Purpose:** Add household members one by one
**UI:**
- Progress indicator (step 2 of 2)
- "Add Family Member" heading
- Name input field
- Avatar picker: grid of 12-16 preset avatar options (colorful, cartoon-style placeholders — circles with initials or simple icons until real assets are available)
- Date of Birth picker (month/day/year)
- Role selector: "Parent" or "Child" toggle/segmented control
- If DOB makes user under 13: COPPA consent section appears
  - Yellow/warning styled info box
  - "Parental Consent Required" heading
  - Consent text explaining data collection
  - "I am the parent/guardian and I consent" checkbox
  - Must be checked to proceed
- "Add Member" button
- After adding: success state → "Add Another Member" button OR "Done — Start Using HouseHeld" button
- Should add at least 1 profile to proceed

### Screen 6: Profile Selection
**Route:** `app/index.tsx` (authenticated state — when refresh token exists)
**Purpose:** Netflix-style profile grid on every app open
**UI:**
- HouseHeld logo at top (smaller)
- "Who's using HouseHeld?" heading
- Grid of profile avatars (2 columns for phones)
  - Each: circular avatar image, name below, role badge (small "Parent" or "Child" tag)
  - Tap animation (scale press effect)
- "Manage Profiles" text link at bottom (navigates to admin — requires PIN)
- "Log Out" text link

### Screen 7: Push Notification Prompt
**Component:** `src/components/notifications/PushPermissionPrompt.tsx`
**Purpose:** Prompt push notification opt-in on first profile login
**UI:**
- Modal overlay with card
- Bell icon illustration
- "Stay in the Loop!" heading
- "Get notified when chores are approved, rewards are earned, and more." body text
- "Enable Notifications" primary button
- "Maybe Later" secondary text link
- Show once per profile (track in Zustand store)
- In M1 this is mock — just shows the UI, doesn't actually request OS permission

### Screen 8: Home Dashboard
**Route:** `app/(app)/index.tsx`
**Purpose:** Central hub — today's overview and quick access to everything
**Layout Reference (from Bryson):** Important features easily accessible. Chores in the middle of the screen. Rewards and notifications buttons at the top. Settings, requests, and calendar buttons at the bottom. Everything should be within easy reach.
**UI:**
- **Header area:**
  - Left: active profile avatar + "Hi, [Name]!" greeting
  - Right: notification bell icon (with red badge count from accent color), rewards/points balance display (gold coin icon + point count using secondary color)
- **Today's Overview Card** (prominent, top of scroll):
  - "Today's Tasks" heading
  - Circular progress ring or progress bar (X of Y complete)
  - "3 chores to do today" summary
  - Color: primary background with white text, or surface card with primary accents
- **Chore List (middle of screen — main content):**
  - List of today's chore cards (3-4 mock items)
  - Each card: chore name, effort dots (1-3), room tag, status indicator, assigned profile avatar
  - Cards are tappable (will navigate to chore detail in M2, for now show toast "Coming soon")
  - Status states shown: pending (grey), in progress (blue/primary), awaiting approval (yellow/secondary), completed (green/success)
- **Quick Action Buttons (bottom area, easily accessible):**
  - Row of icon buttons or a floating action area:
    - Settings gear (→ admin PIN gate)
    - Calendar view (→ placeholder "Coming in Sprint M2")
    - Request chore (→ placeholder)
  - These should feel accessible, not buried
- **Recent Activity Feed** (below chores, scrollable):
  - 3-5 recent items: "Emma completed Clean Kitchen", "Jack earned Uncommon badge", "Dad approved Dishes", etc.
  - Each with timestamp ("2 hours ago"), icon, and brief text

### Screen 9: Notification Center
**Route:** `app/(app)/notifications.tsx`
**Purpose:** All notifications past and present, grouped by time
**UI:**
- Header: "Notifications" with "Mark All Read" link
- Grouped sections: "Today", "Yesterday", "Earlier"
- Each notification card:
  - Icon (type-specific: star for level up, badge for badge earned, checkmark for chore approved, etc.)
  - Title (bold)
  - Body text (regular)
  - Timestamp (right-aligned, muted)
  - Unread indicator (blue dot on left)
  - Tap → navigate to source (mock: just mark as read)
- Empty state: illustration + "All caught up!" text
- Mock 10-15 notifications covering types: level_up, badge_earned, chore_approved, chore_rejected, reward_approved, reward_denied, chore_assigned, allowance_paid, custom_alert, daily_overview

### Screen 10: Bottom Tab Navigation
**Route:** `app/(app)/_layout.tsx`
**Purpose:** Primary navigation between main app areas
**Tabs:**
1. **Home** (house icon) — Home Dashboard
2. **My Chores** (checklist icon) — Placeholder screen "Coming in Sprint M2"
3. **Rewards** (gift/star icon) — Placeholder screen "Coming in Sprint M3"
4. **Profile** (person icon) — Placeholder screen "Coming in Sprint M3"

**Tab bar style:**
- White/surface background
- Active tab: primary color icon + label
- Inactive tab: textTertiary color icon + label
- Subtle top border or shadow

### Screen 11: Admin PIN Gate
**Route:** `app/(admin)/_layout.tsx`
**Purpose:** PIN entry modal before accessing admin/household settings
**UI:**
- Modal overlay (semi-transparent dark background)
- White card centered
- Lock icon at top
- "Enter Master PIN" heading
- PIN input: 4-6 circles that fill as digits entered
- Numeric keypad (0-9 grid + backspace)
- Validate against mock PIN "1234"
  - Correct → navigate to admin settings home
  - Wrong → shake animation + "Incorrect PIN" error + Retry
- "Cancel" button (dismisses modal, returns to app)

### Screen 12: Admin Settings Home (Placeholder)
**Route:** `app/(admin)/index.tsx`
**Purpose:** Landing page after PIN entry — lists all admin sections
**UI:**
- "Household Settings" heading with household name subtitle
- Grid/list of settings cards (these link to screens built in later sprints):
  - Manage Profiles (→ functional in M1, see below)
  - Manage Chores (→ placeholder "Sprint M2")
  - Assign Chores (→ placeholder "Sprint M2")
  - Manage Rewards (→ placeholder "Sprint M3")
  - Allowance (→ placeholder "Sprint M3")
  - Approvals (→ placeholder "Sprint M4", show pending count badge)
  - Send Notification (→ placeholder "Sprint M4")
  - Subscription (→ placeholder "Sprint M4")
- Each card: icon + title + brief description + chevron
- "Back to App" button

---

## 4. Mock Data

```typescript
// src/mocks/profiles.ts
export const mockHousehold = {
  id: 'hh-001',
  name: 'The Johnson Family',
  masterPin: '1234',
  createdAt: '2026-02-01T00:00:00Z',
};

export const mockProfiles = [
  {
    id: 'p-001',
    name: 'Mom',
    role: 'admin',
    avatarUrl: null, // Use initials fallback
    dateOfBirth: '1988-03-15',
    totalXp: 0,
    currentLevel: 1,
    pointsBalance: 0,
    isActive: true,
    coppaConsentGiven: false,
    notificationsEnabled: true,
  },
  {
    id: 'p-002',
    name: 'Dad',
    role: 'admin',
    avatarUrl: null,
    dateOfBirth: '1986-07-22',
    totalXp: 0,
    currentLevel: 1,
    pointsBalance: 0,
    isActive: true,
    coppaConsentGiven: false,
    notificationsEnabled: true,
  },
  {
    id: 'p-003',
    name: 'Emma',
    role: 'member',
    avatarUrl: null,
    dateOfBirth: '2014-05-10', // 11 years old — under 13, COPPA required
    totalXp: 450,
    currentLevel: 3,
    pointsBalance: 120,
    isActive: true,
    coppaConsentGiven: true,
    notificationsEnabled: false, // Will prompt on first login
  },
  {
    id: 'p-004',
    name: 'Jack',
    role: 'member',
    avatarUrl: null,
    dateOfBirth: '2012-11-28', // 13 years old — no COPPA needed
    totalXp: 280,
    currentLevel: 2,
    pointsBalance: 80,
    isActive: true,
    coppaConsentGiven: false,
    notificationsEnabled: true,
  },
];
```

```typescript
// src/mocks/choresPreview.ts
// Minimal chore data for Home Dashboard display (full chore mocks come in M2)
export const mockTodayChores = [
  {
    id: 'ci-001',
    name: 'Clean Kitchen',
    effortLevel: 2,
    room: 'Kitchen',
    status: 'pending',
    assignedTo: 'p-003', // Emma
    dueTime: '18:00',
    rewardPoints: 20,
  },
  {
    id: 'ci-002',
    name: 'Make Bed',
    effortLevel: 1,
    room: 'Bedroom',
    status: 'in_progress',
    assignedTo: 'p-003',
    dueTime: '09:00',
    rewardPoints: 5,
  },
  {
    id: 'ci-003',
    name: 'Take Out Trash',
    effortLevel: 1,
    room: 'General',
    status: 'awaiting_approval',
    assignedTo: 'p-004', // Jack
    dueTime: '20:00',
    rewardPoints: 10,
  },
  {
    id: 'ci-004',
    name: 'Vacuum Living Room',
    effortLevel: 3,
    room: 'Living Room',
    status: 'approved',
    assignedTo: 'p-003',
    dueTime: '17:00',
    rewardPoints: 30,
  },
];
```

```typescript
// src/mocks/notifications.ts
export const mockNotifications = [
  // Today
  {
    id: 'n-001', type: 'chore_approved', title: 'Chore Approved!',
    body: 'Vacuum Living Room was approved. +30 points!',
    isRead: false, createdAt: '2026-02-24T14:30:00Z', data: { choreInstanceId: 'ci-004' }
  },
  {
    id: 'n-002', type: 'badge_earned', title: 'Badge Unlocked: Rare!',
    body: 'You earned the Rare badge for Clean Kitchen!',
    isRead: false, createdAt: '2026-02-24T12:00:00Z', data: { choreId: 'c-001', tier: 3 }
  },
  {
    id: 'n-003', type: 'chore_assigned', title: 'New Chore Assigned',
    body: 'You have been assigned: Clean Kitchen',
    isRead: false, createdAt: '2026-02-24T08:00:00Z', data: { choreInstanceId: 'ci-001' }
  },
  // Yesterday
  {
    id: 'n-004', type: 'level_up', title: 'Level Up!',
    body: 'You reached Level 3! Keep it up!',
    isRead: true, createdAt: '2026-02-23T16:00:00Z', data: { newLevel: 3 }
  },
  {
    id: 'n-005', type: 'reward_approved', title: 'Reward Approved!',
    body: 'Movie Night has been approved. Enjoy!',
    isRead: true, createdAt: '2026-02-23T14:00:00Z', data: { redemptionId: 'r-001' }
  },
  {
    id: 'n-006', type: 'allowance_paid', title: 'Allowance Received',
    body: 'You received 50 points allowance',
    isRead: true, createdAt: '2026-02-23T09:00:00Z', data: {}
  },
  {
    id: 'n-007', type: 'chore_rejected', title: 'Chore Needs Redo',
    body: 'Dishes was rejected: "Please also dry and put away"',
    isRead: true, createdAt: '2026-02-23T08:30:00Z', data: { choreInstanceId: 'ci-005' }
  },
  // Earlier
  {
    id: 'n-008', type: 'daily_overview', title: 'Good Morning!',
    body: 'You have 4 chores scheduled today',
    isRead: true, createdAt: '2026-02-22T07:00:00Z', data: {}
  },
  {
    id: 'n-009', type: 'chore_pending', title: 'Approval Needed',
    body: 'Emma completed Make Bed — approve or reject?',
    isRead: true, createdAt: '2026-02-22T10:00:00Z', data: { choreInstanceId: 'ci-010' }
  },
  {
    id: 'n-010', type: 'reward_denied', title: 'Reward Denied',
    body: 'Extra Screen Time was denied: "Complete chores first"',
    isRead: true, createdAt: '2026-02-21T15:00:00Z', data: {}
  },
  {
    id: 'n-011', type: 'custom_alert', title: 'Family Game Night!',
    body: 'Reminder: Game night at 7pm tonight!',
    isRead: true, createdAt: '2026-02-21T12:00:00Z', data: {}
  },
  {
    id: 'n-012', type: 'chore_requested', title: 'Chore Requested',
    body: 'Jack requested to do: Wash Car',
    isRead: true, createdAt: '2026-02-20T14:00:00Z', data: {}
  },
];
```

```typescript
// src/mocks/recentActivity.ts
export const mockRecentActivity = [
  { id: 'a-001', text: 'Emma completed Clean Kitchen', icon: 'checkmark', timestamp: '2 hours ago', profileId: 'p-003' },
  { id: 'a-002', text: 'Jack earned Uncommon badge for Dishes', icon: 'badge', timestamp: '3 hours ago', profileId: 'p-004' },
  { id: 'a-003', text: 'Dad approved Make Bed', icon: 'approve', timestamp: '5 hours ago', profileId: 'p-002' },
  { id: 'a-004', text: 'Emma redeemed Movie Night', icon: 'reward', timestamp: 'Yesterday', profileId: 'p-003' },
  { id: 'a-005', text: 'Jack leveled up to Level 2!', icon: 'levelup', timestamp: 'Yesterday', profileId: 'p-004' },
];
```

---

## 5. Zustand Stores

```typescript
// src/stores/authStore.ts
// Manages: isAuthenticated, tokens (mock), loading state
// Actions: login, register, logout, checkStoredAuth

// src/stores/profileStore.ts
// Manages: profiles list, activeProfile, household info
// Actions: setActiveProfile, addProfile, updateProfile, deleteProfile

// src/stores/notificationStore.ts
// Manages: notifications list, unreadCount
// Actions: markAsRead, markAllRead, addNotification

// src/stores/tutorialStore.ts (set up now, used in M4)
// Manages: seenTutorials per profile, skippedAll flag
// Actions: markSeen, skipAll, resetAll
```

---

## 6. Component Library (Reusable components to build in M1)

These base components will be reused across all 4 sprints:

```
src/components/ui/
  Button.tsx          — Primary, secondary, outline, ghost variants. Full-width option.
  TextInput.tsx       — Styled input with label, error state, show/hide password toggle.
  Card.tsx            — Surface card with shadow, border radius, padding.
  Avatar.tsx          — Circular avatar with image or initials fallback. Size variants.
  Badge.tsx           — Small colored tag (e.g., "Parent", "Child", status labels).
  IconButton.tsx      — Circular icon button for header actions.
  ProgressRing.tsx    — Circular progress indicator (for XP, task completion).
  ProgressBar.tsx     — Horizontal progress bar.
  Modal.tsx           — Bottom sheet or centered modal with overlay.
  EmptyState.tsx      — Illustration + message + optional CTA.
  Divider.tsx         — Horizontal divider line.
  TabBar.tsx          — Segmented control for sub-tabs.
  Toast.tsx           — Temporary success/error message.
  PinInput.tsx        — PIN entry with dots + numeric keypad.
  NotificationItem.tsx — Notification card with icon, title, body, timestamp, unread dot.
  ChoreCard.tsx       — Chore list item (name, effort dots, room tag, status).
  ActivityItem.tsx    — Recent activity feed item.
  ProfileAvatar.tsx   — Profile-specific avatar with role badge overlay.
```

---

## 7. Navigation Structure

```
app/
├── _layout.tsx              # Root: font loading, auth provider, splash handling
├── index.tsx                # Router: if authed → profile selection, else → (auth)
│
├── (auth)/                  # Unauthenticated stack
│   ├── _layout.tsx          # Stack navigator
│   ├── login.tsx
│   ├── register.tsx
│   ├── setup-household.tsx
│   └── create-profile.tsx
│
├── (app)/                   # Authenticated, profile selected
│   ├── _layout.tsx          # Bottom tab navigator + header with notification bell
│   ├── index.tsx            # Home dashboard (Tab 1)
│   ├── chores/
│   │   └── index.tsx        # Placeholder for M2
│   ├── rewards/
│   │   └── index.tsx        # Placeholder for M3
│   ├── profile/
│   │   └── index.tsx        # Placeholder for M3
│   └── notifications.tsx    # Notification center (accessed via bell icon)
│
└── (admin)/                 # PIN-gated admin stack
    ├── _layout.tsx          # PIN gate modal wrapper
    ├── index.tsx            # Admin settings home
    └── profiles/
        └── index.tsx        # Manage profiles (functional in M1)
```

---

## 8. Claude Code Prompt

Use this prompt to kick off the build:

```
## Sprint M1: Auth + Profiles + Home — HouseHeld

You are building the first sprint of HouseHeld, a gamified family chore management
app built with React Native (Expo) and Expo Router.

### CRITICAL RULES:
- ALL MOCK DATA — no API calls, no backend integration
- Use the design tokens defined below for ALL styling
- Use Zustand for state management
- Use Expo Router (file-based routing)
- Install and use @expo-google-fonts/inter for typography
- Use expo-image-picker (for avatar in profile creation — camera/gallery)
- Minimum touch target: 44px
- Handle safe area insets properly
- Use the HouseHeld logo from assets/images/househeld_logo.svg (use expo-svg-transformer or convert to PNG)

### DESIGN TOKENS:
[{
  "inspiration": {
    "style": "bold",
    "urls": [
      "https://chore-champ-c5f2cccd.base44.app"
    ],
    "notes": [
      "This is an app that I used AI to create. Login as Sophia. I like how the main UI is laid out so that all of the important features are easy to access. This would be my ideal home page layout with the chores in the middle, the rewards and notifications buttons at the top, and the settings button, the requests button, and the calendar view buttons at the bottom of the screen allowing everything to be easily accessible. This page has great inspiration for card views as well. I'm not a big fan of the chore card layouts but I like the rewards card layout. I would essentially like a more polished version of this application that is fully functional but with the other features I have listed in the other documents present in their respective locations."
    ]
  },
  "colors": {
    "primary": "#2563EB",
    "primaryLight": "#6b95f1",
    "primaryDark": "#0e3b9c",
    "secondary": "#ebad25",
    "accent": "#eb2563"
  },
  "typography": {
    "fontPrimary": "Inter",
    "fontSecondary": "Inter",
    "weightHeading": 600,
    "weightBody": 400
  },
  "borderRadius": {
    "sm": "6px",
    "md": "12px",
    "lg": "16px",
    "full": "24px"
  },
  "spacing": {
    "xs": "8px",
    "sm": "12px",
    "md": "20px",
    "lg": "32px",
    "xl": "48px"
  },
  "shadows": {
    "sm": "0 1px 2px rgba(0,0,0,0.05)",
    "md": "0 4px 6px rgba(0,0,0,0.07)",
    "lg": "0 10px 15px rgba(0,0,0,0.1)"
  },
  "layout": {
    "width": "centered",
    "contentEmphasis": "balanced",
    "navigationStyle": "top"
  },
  "personality": {
    "minimalExpressive": 100,
    "corporatePlayful": 100,
    "luxuryApproachable": 100,
    "technicalHuman": 76,
    "boldSubtle": 50
  }
}]

### BRAND PERSONALITY:
Expressive, playful, approachable. This is a fun family app, not a corporate tool.
Use vibrant primary blue (#2563EB) generously. Gold/yellow (#ebad25) for rewards,
achievements, XP. Red/pink (#eb2563) for notification badges and alerts.
Soft corners (8-12px radius). Comfortable spacing. Subtle shadows for depth.

### SCREENS TO BUILD (in order):

1. **Root Layout** (app/_layout.tsx)
   - Load Inter fonts via expo-google-fonts
   - Wrap with Zustand providers
   - Splash screen while checking stored auth
   - Route: has stored token → profile selection, no token → (auth)/login

2. **Login** (app/(auth)/login.tsx)
   - Logo at top, "Welcome Back" heading
   - Email + password inputs (password has show/hide toggle)
   - "Log In" full-width primary button
   - "Don't have an account? Sign Up" link → register
   - Mock: any email + password → store mock token → profile selection

3. **Register** (app/(auth)/register.tsx)
   - Logo, "Create Account" heading
   - Email, password (12 char min, strength indicator), confirm password
   - "Create Account" button → setup-household
   - "Already have an account? Log In" link

4. **Household Setup** (app/(auth)/setup-household.tsx)
   - Step 1 of 2 progress indicator
   - Household name input (e.g., "The Smith Family")
   - Master PIN: 4-6 digit input with dot indicators + numeric keypad
   - Confirm PIN
   - "Continue" button → create-profile

5. **Profile Creation** (app/(auth)/create-profile.tsx)
   - Step 2 of 2 progress indicator
   - Name input, avatar picker (grid of 12-16 colorful circular placeholders
     with initials or simple icons), DOB picker, role toggle (Parent/Child)
   - If DOB → under 13: show COPPA consent section (yellow info box with
     consent checkbox — must be checked to proceed)
   - "Add Member" button → success → "Add Another" or "Done" buttons
   - Must add at least 1 profile

6. **Profile Selection** (shown when authenticated, before entering app)
   - Logo (smaller), "Who's using HouseHeld?" heading
   - Grid of profile avatars (2-column), name below each, small role badge
   - Tap → scale press animation → set active profile → check notification
     permission → enter app home
   - "Manage Profiles" link (→ admin PIN gate), "Log Out" link

7. **Push Notification Prompt** (modal component)
   - Bell icon, "Stay in the Loop!" heading
   - "Enable Notifications" primary button, "Maybe Later" link
   - Show once per profile on first login (track in Zustand)
   - Mock only — don't request OS permission

8. **App Tab Layout** (app/(app)/_layout.tsx)
   - Bottom tabs: Home (house icon), My Chores (checklist), Rewards (star/gift), Profile (person)
   - Active tab: primary color, inactive: textTertiary
   - Header: profile avatar + greeting left, notification bell (with accent badge count) right

9. **Home Dashboard** (app/(app)/index.tsx)
   CLIENT WANTS: "Chores in the middle, rewards/notifications buttons at top,
   settings/requests/calendar at bottom — everything easily accessible"

   - Header: profile avatar + "Hi, Emma!" left, notification bell + points
     balance (gold coin icon + "120 pts") right
   - Today's Overview card: circular progress (2 of 4 complete), "4 chores today"
   - Chore list (MAIN CONTENT, middle of screen): 3-4 mock chore cards
     Each card: name, effort dots (●●○ for medium), room tag, status badge,
     assigned avatar. Tappable (toast "Coming in Sprint M2" for now).
   - Quick action row at bottom: Settings gear, Calendar placeholder, Request placeholder
   - Recent activity feed (scrollable): 5 items with icon + text + timestamp

10. **Notification Center** (app/(app)/notifications.tsx)
    - "Notifications" header + "Mark All Read" link
    - Grouped: Today, Yesterday, Earlier
    - Each: type icon, title (bold), body, timestamp, unread blue dot
    - 12+ mock notifications covering all types
    - Tap → mark as read

11. **Admin PIN Gate** (app/(admin)/_layout.tsx)
    - Modal overlay, white card, lock icon
    - "Enter Master PIN" heading
    - PIN dots (fill as digits entered) + numeric keypad
    - Correct ("1234") → admin home. Wrong → shake + error + retry.
    - "Cancel" button dismisses

12. **Admin Settings Home** (app/(admin)/index.tsx)
    - "Household Settings" + household name
    - Grid of section cards with icons: Manage Profiles, Manage Chores (M2),
      Assign Chores (M2), Manage Rewards (M3), Allowance (M3),
      Approvals (M4), Send Notification (M4), Subscription (M4)
    - Future sprint items show as cards but navigate to placeholder screens
    - "Back to App" button

### MOCK DATA:
Create src/mocks/ directory with:
- profiles.ts (household + 4 profiles: 2 parents, 2 children — 1 under 13)
- choresPreview.ts (4 chore instances for today in different statuses)
- notifications.ts (12+ notifications covering all 14 types)
- recentActivity.ts (5 recent activity items)

### ZUSTAND STORES:
Create src/stores/ with:
- authStore.ts (isAuthenticated, mockToken, loading)
- profileStore.ts (profiles, activeProfile, household)
- notificationStore.ts (notifications, unreadCount, markAsRead, markAllRead)

### PLACEHOLDER SCREENS:
For tabs/admin sections not built yet, create simple placeholder screens:
- Centered icon + "Coming in Sprint M[X]" text
- Consistent styling with design tokens
- These will be replaced in subsequent sprints
```

---

## 9. Completion Checklist

- [ ] App launches → splash with logo → routes correctly based on auth state
- [ ] Login screen: email + password → mock login → profile selection
- [ ] Register → household setup → profile creation → profile selection
- [ ] Household setup: name + PIN (4-6 digits with dot indicators)
- [ ] Profile creation: name, avatar picker, DOB, role, COPPA consent for under-13
- [ ] Can add multiple profiles (loop), then "Done" → profile selection
- [ ] Profile selection: Netflix-style 2-column grid with avatars and names
- [ ] Tap profile → push notification prompt (first time) → home dashboard
- [ ] Home dashboard: greeting, notification bell with badge, points balance
- [ ] Home: today's overview card with progress indicator
- [ ] Home: chore cards in the middle (main content)
- [ ] Home: quick actions at bottom (settings, calendar placeholder, request placeholder)
- [ ] Home: recent activity feed scrollable
- [ ] Notification center: grouped by time, mark as read, 12+ mock items
- [ ] Bottom tabs navigate: Home, Chores (placeholder), Rewards (placeholder), Profile (placeholder)
- [ ] Settings gear → PIN gate modal → numeric keypad → validates "1234"
- [ ] PIN correct → admin settings home with section grid
- [ ] PIN wrong → shake animation + error message
- [ ] All screens use Inter font, design token colors, correct spacing
- [ ] Soft border radius (8-12px), comfortable spacing, subtle shadows throughout
- [ ] Touch targets minimum 44px
- [ ] Safe area insets handled
- [ ] Works on both iOS and Android simulators
