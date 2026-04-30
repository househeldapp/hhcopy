# Sprint M1: Auth + Profiles + Home — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build the first sprint of HouseHeld mobile app — auth flow, profile management, home dashboard, notification center, and admin PIN gate — all with mock data.

**Architecture:** Expo 52 with Expo Router file-based routing, Zustand for state, Inter font via expo-google-fonts, design tokens in src/constants, reusable components in src/components/ui, mock data in src/mocks.

**Tech Stack:** React Native (Expo 52), Expo Router, Zustand, TypeScript, @expo-google-fonts/inter

**Reference:** Full screen specs in `SPRINT_M1_EXECUTION.md` sections 3-4.

---

## Task 1: Upgrade to Expo 52 + Install Dependencies

**Files:**
- Modify: `mobile/package.json`
- Modify: `mobile/app.json`
- Modify: `mobile/tsconfig.json`

**Step 1: Upgrade Expo SDK**

Run from `mobile/` directory:
```bash
npx expo install expo@~52 --fix
```
This upgrades Expo and auto-fixes peer dependency versions.

**Step 2: Install new dependencies**

```bash
npx expo install zustand @expo-google-fonts/inter expo-font expo-splash-screen react-native-reanimated @expo/vector-icons expo-haptics
```

Note: `react-native-reanimated` is for press animations on profile selection. `expo-haptics` for PIN keypad feedback.

**Step 3: Update app.json**

- Remove `@sentry/react-native/expo` from plugins (not needed in M1)
- Add `react-native-reanimated/plugin` to babel if not already present

**Step 4: Verify the app starts**

```bash
npx expo start --clear
```
Press `i` for iOS simulator or `a` for Android. Verify it loads without crash.

**Step 5: Commit**

```bash
git add -A && git commit -m "chore: upgrade to Expo 52, add zustand + inter font deps"
```

---

## Task 2: Convert Logo SVG to PNG + Place in Assets

**Files:**
- Create: `mobile/assets/images/househeld-logo.png`

**Step 1: Convert the SVG**

The SVG is at project root `househeld_logo.svg` (1024x1024pt). Convert to PNG at 3 sizes for different densities:
- `househeld-logo.png` (256x256)
- `househeld-logo@2x.png` (512x512)
- `househeld-logo@3x.png` (1024x1024)

Use any tool (sips on macOS, or export from browser). The SVG is black paths on transparent background — the logo is the "HH" lettermark with a house/roof shape.

```bash
# Using sips (macOS built-in) — first convert SVG via qlmanage or use a converter
# If sips doesn't handle SVG directly, use `npx svgexport`:
cd /Users/useruser/Documents/house-held
npx svgexport househeld_logo.svg mobile/assets/images/househeld-logo.png 1024:1024
```

Alternatively, manually place the PNG. The key point: the file must exist at `mobile/assets/images/househeld-logo.png`.

**Step 2: Commit**

```bash
git add mobile/assets/images/househeld-logo*.png && git commit -m "chore: add logo PNG assets"
```

---

## Task 3: Design System Constants

**Files:**
- Rewrite: `mobile/src/constants/colors.ts`
- Rewrite: `mobile/src/constants/typography.ts`
- Rewrite: `mobile/src/constants/spacing.ts`
- Create: `mobile/src/constants/borderRadius.ts`
- Create: `mobile/src/constants/shadows.ts`
- Modify: `mobile/src/constants/index.ts`

**Step 1: Rewrite colors.ts**

Replace the entire file. Use the exact values from SPRINT_M1_EXECUTION.md Section 1. Flatten the structure — no nested objects for the core tokens (flat keys like `textPrimary`, `textSecondary`):

```typescript
export const Colors = {
  primary: '#2563EB',
  primaryLight: '#6b95f1',
  primaryDark: '#0e3b9c',
  secondary: '#ebad25',
  accent: '#eb2563',
  success: '#22c55e',
  warning: '#f59e0b',
  error: '#ef4444',
  info: '#3b82f6',
  background: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceSecondary: '#F1F5F9',
  border: '#E2E8F0',
  textPrimary: '#0F172A',
  textSecondary: '#64748B',
  textTertiary: '#94A3B8',
  white: '#FFFFFF',
  black: '#000000',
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

**Step 2: Rewrite typography.ts**

```typescript
export const Typography = {
  fontFamily: {
    regular: 'Inter_400Regular',
    medium: 'Inter_500Medium',
    semiBold: 'Inter_600SemiBold',
    bold: 'Inter_700Bold',
  },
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

**Step 3: Rewrite spacing.ts**

```typescript
export const Spacing = {
  xs: 8,
  sm: 12,
  md: 20,
  lg: 32,
  xl: 48,
};
```

**Step 4: Create borderRadius.ts**

```typescript
export const BorderRadius = {
  sm: 6,
  md: 12,
  lg: 16,
  full: 24,
  circle: 999,
};
```

**Step 5: Create shadows.ts**

```typescript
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

**Step 6: Update index.ts**

```typescript
export { Colors } from './colors';
export { Typography } from './typography';
export { Spacing } from './spacing';
export { BorderRadius } from './borderRadius';
export { Shadows } from './shadows';
```

**Step 7: Commit**

```bash
git add mobile/src/constants/ && git commit -m "feat: implement design system tokens (colors, typography, spacing, shadows)"
```

---

## Task 4: Mock Data

**Files:**
- Create: `mobile/src/mocks/profiles.ts`
- Create: `mobile/src/mocks/choresPreview.ts`
- Create: `mobile/src/mocks/notifications.ts`
- Create: `mobile/src/mocks/recentActivity.ts`
- Create: `mobile/src/mocks/index.ts`

**Step 1: Create all mock data files**

Copy the exact mock data from SPRINT_M1_EXECUTION.md Section 4. Each file exports its data arrays/objects.

`profiles.ts` — exports `mockHousehold` and `mockProfiles` (4 profiles: Mom, Dad, Emma age 11, Jack age 13)
`choresPreview.ts` — exports `mockTodayChores` (4 chores in different statuses)
`notifications.ts` — exports `mockNotifications` (12 notifications across all types)
`recentActivity.ts` — exports `mockRecentActivity` (5 items)
`index.ts` — re-exports all

**Step 2: Commit**

```bash
git add mobile/src/mocks/ && git commit -m "feat: add mock data (profiles, chores, notifications, activity)"
```

---

## Task 5: TypeScript Types

**Files:**
- Rewrite: `mobile/src/types/index.ts`

**Step 1: Define all types**

```typescript
export type Role = 'admin' | 'member';

export interface Profile {
  id: string;
  name: string;
  role: Role;
  avatarUrl: string | null;
  avatarIndex?: number;
  dateOfBirth: string;
  totalXp: number;
  currentLevel: number;
  pointsBalance: number;
  isActive: boolean;
  coppaConsentGiven: boolean;
  notificationsEnabled: boolean;
  hasSeenNotificationPrompt?: boolean;
}

export interface Household {
  id: string;
  name: string;
  masterPin: string;
  createdAt: string;
}

export type ChoreStatus = 'pending' | 'in_progress' | 'awaiting_approval' | 'approved';

export interface ChoreInstance {
  id: string;
  name: string;
  effortLevel: number;
  room: string;
  status: ChoreStatus;
  assignedTo: string;
  dueTime: string;
  rewardPoints: number;
}

export type NotificationType =
  | 'chore_approved' | 'chore_rejected' | 'chore_assigned' | 'chore_pending' | 'chore_requested'
  | 'badge_earned' | 'level_up'
  | 'reward_approved' | 'reward_denied'
  | 'allowance_paid' | 'daily_overview' | 'custom_alert';

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
  data: Record<string, unknown>;
}

export interface RecentActivity {
  id: string;
  text: string;
  icon: string;
  timestamp: string;
  profileId: string;
}
```

**Step 2: Commit**

```bash
git add mobile/src/types/ && git commit -m "feat: add TypeScript types for profiles, chores, notifications"
```

---

## Task 6: Zustand Stores

**Files:**
- Create: `mobile/src/stores/authStore.ts`
- Create: `mobile/src/stores/profileStore.ts`
- Create: `mobile/src/stores/notificationStore.ts`
- Create: `mobile/src/stores/index.ts`

**Step 1: Create authStore.ts**

```typescript
import { create } from 'zustand';

interface AuthState {
  isAuthenticated: boolean;
  mockToken: string | null;
  loading: boolean;
  login: (email: string, password: string) => void;
  register: (email: string, password: string) => void;
  logout: () => void;
  checkStoredAuth: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  isAuthenticated: false,
  mockToken: null,
  loading: true,
  login: (email, password) => {
    set({ isAuthenticated: true, mockToken: 'mock-token-123', loading: false });
  },
  register: (email, password) => {
    set({ isAuthenticated: true, mockToken: 'mock-token-456', loading: false });
  },
  logout: () => {
    set({ isAuthenticated: false, mockToken: null, loading: false });
  },
  checkStoredAuth: () => {
    // Mock: always start as not authenticated
    set({ loading: false });
  },
}));
```

**Step 2: Create profileStore.ts**

```typescript
import { create } from 'zustand';
import { Profile, Household } from '../types';
import { mockProfiles, mockHousehold } from '../mocks';

interface ProfileState {
  profiles: Profile[];
  activeProfile: Profile | null;
  household: Household | null;
  setActiveProfile: (profile: Profile) => void;
  addProfile: (profile: Profile) => void;
  setHousehold: (household: Household) => void;
  loadMockData: () => void;
}

export const useProfileStore = create<ProfileState>((set) => ({
  profiles: [],
  activeProfile: null,
  household: null,
  setActiveProfile: (profile) => set({ activeProfile: profile }),
  addProfile: (profile) => set((state) => ({ profiles: [...state.profiles, profile] })),
  setHousehold: (household) => set({ household }),
  loadMockData: () => set({ profiles: mockProfiles as Profile[], household: mockHousehold }),
}));
```

**Step 3: Create notificationStore.ts**

```typescript
import { create } from 'zustand';
import { AppNotification } from '../types';
import { mockNotifications } from '../mocks';

interface NotificationState {
  notifications: AppNotification[];
  unreadCount: number;
  markAsRead: (id: string) => void;
  markAllRead: () => void;
  loadMockData: () => void;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  markAsRead: (id) => set((state) => {
    const notifications = state.notifications.map((n) =>
      n.id === id ? { ...n, isRead: true } : n
    );
    return { notifications, unreadCount: notifications.filter((n) => !n.isRead).length };
  }),
  markAllRead: () => set((state) => ({
    notifications: state.notifications.map((n) => ({ ...n, isRead: true })),
    unreadCount: 0,
  })),
  loadMockData: () => {
    const notifications = mockNotifications as AppNotification[];
    set({ notifications, unreadCount: notifications.filter((n) => !n.isRead).length });
  },
}));
```

**Step 4: Create index.ts**

```typescript
export { useAuthStore } from './authStore';
export { useProfileStore } from './profileStore';
export { useNotificationStore } from './notificationStore';
```

**Step 5: Commit**

```bash
git add mobile/src/stores/ && git commit -m "feat: add Zustand stores (auth, profile, notification)"
```

---

## Task 7: Reusable UI Components (Core Set)

**Files:**
- Create: `mobile/src/components/ui/Button.tsx`
- Create: `mobile/src/components/ui/TextInput.tsx`
- Create: `mobile/src/components/ui/Card.tsx`
- Create: `mobile/src/components/ui/Avatar.tsx`
- Create: `mobile/src/components/ui/Badge.tsx`
- Create: `mobile/src/components/ui/IconButton.tsx`
- Create: `mobile/src/components/ui/ProgressRing.tsx`
- Create: `mobile/src/components/ui/Modal.tsx`
- Create: `mobile/src/components/ui/EmptyState.tsx`
- Create: `mobile/src/components/ui/PinInput.tsx`
- Create: `mobile/src/components/ui/Toast.tsx`
- Create: `mobile/src/components/ui/index.ts`

Build these components using the design tokens from `src/constants/`. Each should:
- Accept typed props
- Use Colors, Typography, Spacing, BorderRadius, Shadows from constants
- Minimum 44px touch targets
- Handle safe area where relevant

### Key component specs:

**Button** — variants: primary (filled blue), secondary (outlined), ghost (text only). Props: title, onPress, variant, fullWidth, disabled, loading.

**TextInput** — label, error message, secure text toggle (show/hide password). Uses `TextInput` from react-native.

**Card** — surface background, border radius md (12), shadow md, padding md (20).

**Avatar** — circular, size variants (sm: 40, md: 56, lg: 80). Shows image or initials fallback with colored background.

**Badge** — small pill tag. Variants for "Parent", "Child", status labels. Uses BorderRadius.full (24).

**IconButton** — circular pressable with icon. Min 44px.

**ProgressRing** — SVG-based circular progress. Props: progress (0-1), size, strokeWidth, color.

**Modal** — centered card on dark overlay. Props: visible, onClose, children.

**PinInput** — 4-6 dot indicators + numeric keypad grid (1-9, 0, backspace). Returns string of digits.

**Toast** — absolute positioned at bottom, auto-dismiss after 3s. Success/error variants.

**Step 1: Implement all components**

Follow the design token values exactly. Reference `SPRINT_M1_EXECUTION.md` Section 6 for the component list.

**Step 2: Create index.ts barrel export**

**Step 3: Commit**

```bash
git add mobile/src/components/ui/ && git commit -m "feat: add reusable UI component library"
```

---

## Task 8: Domain Components

**Files:**
- Create: `mobile/src/components/notifications/NotificationItem.tsx`
- Create: `mobile/src/components/notifications/PushPermissionPrompt.tsx`
- Create: `mobile/src/components/home/ChoreCard.tsx`
- Create: `mobile/src/components/home/ActivityItem.tsx`
- Create: `mobile/src/components/profile/ProfileAvatar.tsx`

**NotificationItem** — icon (type-specific), title (bold), body, timestamp (muted, right), unread blue dot (left). Tap calls onPress.

**PushPermissionPrompt** — Modal with bell icon, "Stay in the Loop!" heading, "Enable Notifications" button, "Maybe Later" link. Props: visible, onEnable, onDismiss.

**ChoreCard** — Card with chore name, effort dots (filled/empty circles for 1-3), room tag (Badge), status badge (colored by status), assigned avatar (small Avatar). Tappable.

**ActivityItem** — icon + text + timestamp in a row. Light styling.

**ProfileAvatar** — Avatar + name below + role badge overlay. Props: profile, size, onPress. Animated press scale.

**Step 1: Implement all domain components**

**Step 2: Commit**

```bash
git add mobile/src/components/ && git commit -m "feat: add domain components (notifications, chores, profile)"
```

---

## Task 9: Root Layout + Routing Shell

**Files:**
- Rewrite: `mobile/app/_layout.tsx`
- Rewrite: `mobile/app/index.tsx`
- Delete: `mobile/app/(tabs)/` (entire directory)
- Create: `mobile/app/(auth)/_layout.tsx`
- Create: `mobile/app/(app)/_layout.tsx`
- Create: `mobile/app/(admin)/_layout.tsx`

**Step 1: Rewrite app/_layout.tsx**

Root layout responsibilities:
- Load Inter fonts using `useFonts` from `@expo-google-fonts/inter`
- Show splash screen via `expo-splash-screen` while fonts load
- Call `authStore.checkStoredAuth()` on mount
- Render `<Stack>` with `screenOptions={{ headerShown: false }}`
- Screens: index, (auth), (app), (admin), profile-select

**Step 2: Rewrite app/index.tsx**

Router/splash screen:
- If `authStore.loading` → show splash (centered logo + ActivityIndicator)
- If `authStore.isAuthenticated` → `<Redirect href="/profile-select" />`
- Else → `<Redirect href="/(auth)/login" />`

**Step 3: Delete old (tabs) directory**

```bash
rm -rf mobile/app/\(tabs\)/
```

**Step 4: Create (auth)/_layout.tsx**

Simple `<Stack>` with `headerShown: false`, screens: login, register, setup-household, create-profile.

**Step 5: Create (app)/_layout.tsx**

Bottom tab navigator using `@react-navigation/bottom-tabs` or Expo Router Tabs:
- Tabs: Home (index), My Chores (chores/index), Rewards (rewards/index), Profile (profile/index)
- Icons from `@expo/vector-icons/Ionicons`: home, checkmark-done, gift, person
- Active color: Colors.primary, inactive: Colors.textTertiary
- Tab bar: white background, subtle top border
- Custom header with profile avatar + greeting (left), notification bell with badge (right)

**Step 6: Create (admin)/_layout.tsx**

PIN gate wrapper — renders PIN input screen. On correct PIN ("1234"), renders children (admin stack). On cancel, navigates back.

**Step 7: Commit**

```bash
git add mobile/app/ && git commit -m "feat: implement root layout, routing shell, tab navigator"
```

---

## Task 10: Auth Screens — Login + Register

**Files:**
- Rewrite: `mobile/app/(auth)/login.tsx`
- Rewrite: `mobile/app/(auth)/register.tsx`

**Login screen:**
- SafeAreaView with background color
- Logo image at top (househeld-logo.png), centered
- "Welcome Back" heading (Typography.h1)
- Email TextInput (keyboard type: email-address)
- Password TextInput (secureTextEntry + show/hide toggle)
- Validation: email format (simple regex), password not empty
- "Log In" Button (primary, fullWidth)
- On press: `authStore.login()` → `router.replace('/profile-select')` (if first time) or load mock profiles
- "Don't have an account? Sign Up" pressable text → `router.push('/(auth)/register')`

**Register screen:**
- Logo, "Create Account" heading
- Email input
- Password input with strength indicator (visual bar: red < 12 chars, yellow 12-16, green 16+)
- Confirm password input
- Validation: email format, password >= 12 chars, passwords match
- "Create Account" Button → `authStore.register()` → `router.push('/(auth)/setup-household')`
- "Already have an account? Log In" → `router.push('/(auth)/login')`

**Step 1: Implement both screens**

**Step 2: Verify navigation works**

Start app → login screen shows → tap "Sign Up" → register screen → tap "Log In" → back to login.

**Step 3: Commit**

```bash
git add mobile/app/\(auth\)/ && git commit -m "feat: implement login and register screens"
```

---

## Task 11: Auth Screens — Household Setup + Profile Creation

**Files:**
- Create: `mobile/app/(auth)/setup-household.tsx`
- Create: `mobile/app/(auth)/create-profile.tsx`

**Household Setup:**
- Progress indicator: "Step 1 of 2" with progress bar (50%)
- "Name Your Household" heading
- Household name TextInput (placeholder: "The Smith Family")
- "Set Master PIN" section with explanatory text
- PinInput component (4-6 digits, dot indicators + numeric keypad)
- "Confirm PIN" — second PinInput
- Validation: name required, PIN 4-6 digits, PINs match
- "Continue" Button → save to profileStore.setHousehold() → `router.push('/(auth)/create-profile')`

**Profile Creation:**
- Progress indicator: "Step 2 of 2" (100%)
- "Add Family Member" heading
- Name TextInput
- Avatar picker: 4x4 grid of colorful circles (16 options). Each circle has a unique background color + initials based on selected index. Tap to select (border highlight).
- Date of Birth: use a date picker (or 3 dropdowns: month, day, year for simplicity)
- Role toggle: segmented control — "Parent" | "Child"
- COPPA section (conditional): if DOB makes user under 13
  - Yellow info box (Colors.warning background with low opacity)
  - "Parental Consent Required" heading
  - Consent text
  - Checkbox: "I am the parent/guardian and I consent"
  - Must be checked to proceed
- "Add Member" button → add to profileStore → success state
- Success state: checkmark animation, "Profile Added!" text
- "Add Another Member" button (loops back) OR "Done — Start Using HouseHeld" button
- "Done" → `router.replace('/profile-select')`
- Must have at least 1 profile to show "Done"

**Step 1: Implement both screens**

**Step 2: Test the flow**

Register → household setup (enter name + PIN) → continue → create profile → add member → done → profile selection.

**Step 3: Commit**

```bash
git add mobile/app/\(auth\)/ && git commit -m "feat: implement household setup and profile creation screens"
```

---

## Task 12: Profile Selection Screen

**Files:**
- Create: `mobile/app/profile-select.tsx`

**UI:**
- SafeAreaView, background color
- Logo (smaller, ~80px) centered at top
- "Who's using HouseHeld?" heading (Typography.h2), centered
- 2-column grid of ProfileAvatar components
  - Each: Avatar (lg size) + name below + role Badge
  - Tap: Animated.spring scale effect (press down to 0.95, release to 1.0)
  - On tap: `profileStore.setActiveProfile(profile)`
  - If `!profile.hasSeenNotificationPrompt` → show PushPermissionPrompt modal
  - After prompt (or if already seen) → `router.replace('/(app)')`
- On mount: `profileStore.loadMockData()` and `notificationStore.loadMockData()` to populate stores
- "Manage Profiles" text link at bottom → `router.push('/(admin)')` (triggers PIN gate)
- "Log Out" text link → `authStore.logout()` → `router.replace('/(auth)/login')`

**Step 1: Implement screen**

**Step 2: Test**

Login → profile selection shows 4 mock profiles → tap one → notification prompt (first time) → home.

**Step 3: Commit**

```bash
git add mobile/app/profile-select.tsx && git commit -m "feat: implement Netflix-style profile selection screen"
```

---

## Task 13: Home Dashboard

**Files:**
- Create: `mobile/app/(app)/index.tsx`

**Layout (from spec — "chores in the middle, everything easily accessible"):**

```
┌─────────────────────────────────────┐
│ [Avatar] Hi, Emma!    🔔(3) 🪙120pts│  ← Header
├─────────────────────────────────────┤
│ ┌─────────────────────────────────┐ │
│ │ Today's Tasks                   │ │  ← Overview Card
│ │ ████████░░ 2 of 4 complete      │ │
│ │ 4 chores to do today            │ │
│ └─────────────────────────────────┘ │
│                                     │
│ ┌─ Clean Kitchen ──── ●●○ ───────┐ │  ← Chore Cards
│ │ Kitchen  │ Pending   │ [Emma]  │ │     (main content)
│ └─────────────────────────────────┘ │
│ ┌─ Make Bed ────────── ●○○ ──────┐ │
│ │ Bedroom  │ In Progress │ [Emma]│ │
│ └─────────────────────────────────┘ │
│ ┌─ Take Out Trash ──── ●○○ ──────┐ │
│ │ General  │ Awaiting   │ [Jack] │ │
│ └─────────────────────────────────┘ │
│ ┌─ Vacuum Living Room  ●●● ─────┐ │
│ │ Living Room │ Approved │ [Emma]│ │
│ └─────────────────────────────────┘ │
│                                     │
│ ⚙️ Settings  📅 Calendar  📝 Request│  ← Quick Actions
│                                     │
│ Recent Activity                     │  ← Activity Feed
│ ✓ Emma completed Clean Kitchen 2h  │
│ 🏅 Jack earned Uncommon badge  3h  │
│ ✓ Dad approved Make Bed        5h  │
└─────────────────────────────────────┘
```

**Implementation details:**
- ScrollView with SafeAreaView
- Header: read `activeProfile` from profileStore. Left: Avatar (sm) + "Hi, {name}!" Right: IconButton (bell) with badge count from notificationStore + points display (gold coin + "{points} pts")
- Bell → `router.push('/(app)/notifications')`
- Today's Overview: Card with ProgressRing (completed/total) + summary text. Use primary background for emphasis.
- Chore list: map `mockTodayChores` → ChoreCard components. Each tappable → Toast "Coming in Sprint M2".
- Quick actions row: 3 IconButtons — Settings (gear → `router.push('/(admin)')`), Calendar (calendar → Toast "Coming in Sprint M2"), Request (document → Toast "Coming in Sprint M2")
- Recent activity: map mockRecentActivity → ActivityItem components

**Step 1: Implement the screen**

**Step 2: Test**

Navigate to home → verify all sections render with mock data, bell shows badge count, tapping chore shows toast.

**Step 3: Commit**

```bash
git add mobile/app/\(app\)/index.tsx && git commit -m "feat: implement home dashboard with chores, overview, quick actions"
```

---

## Task 14: Notification Center

**Files:**
- Create: `mobile/app/(app)/notifications.tsx`

**UI:**
- Header: "Notifications" title + "Mark All Read" pressable text (right)
- Group notifications by time: "Today", "Yesterday", "Earlier"
  - Compare `createdAt` to current date
- Each notification: NotificationItem component
  - Tap → `notificationStore.markAsRead(id)`
  - Unread items have blue dot on left
- "Mark All Read" → `notificationStore.markAllRead()`
- Empty state (when all read and filtered): EmptyState with "All caught up!" message

**Step 1: Implement screen**

**Step 2: Test**

Home → tap bell → notifications screen → 12+ items grouped → tap to mark read → "Mark All Read" clears all.

**Step 3: Commit**

```bash
git add mobile/app/\(app\)/notifications.tsx && git commit -m "feat: implement notification center with grouping and mark-as-read"
```

---

## Task 15: Placeholder Tab Screens

**Files:**
- Create: `mobile/app/(app)/chores/index.tsx`
- Create: `mobile/app/(app)/rewards/index.tsx`
- Create: `mobile/app/(app)/profile/index.tsx`

Each placeholder:
- SafeAreaView, centered content
- Ionicon icon (large, textTertiary color)
- "Coming in Sprint M[X]" text (Typography.h3, textSecondary)
- Consistent design token styling

Chores → "Coming in Sprint M2" (checklist icon)
Rewards → "Coming in Sprint M3" (gift icon)
Profile → "Coming in Sprint M3" (person icon)

**Step 1: Create all three**

**Step 2: Commit**

```bash
git add mobile/app/\(app\)/ && git commit -m "feat: add placeholder screens for chores, rewards, profile tabs"
```

---

## Task 16: Admin PIN Gate + Settings Home

**Files:**
- Rewrite: `mobile/app/(admin)/_layout.tsx`
- Rewrite: `mobile/app/(admin)/index.tsx`
- Create: `mobile/app/(admin)/placeholder.tsx`

**Admin PIN Gate (_layout.tsx):**
- State: `isUnlocked` (boolean), `pin` (string), `error` (string)
- If not unlocked: render PIN entry UI
  - Modal-style overlay (dark semi-transparent background)
  - White Card, centered
  - Lock icon (Ionicons lock-closed) at top
  - "Enter Master PIN" heading
  - PIN dots: 4-6 circles, filled as digits entered
  - Numeric keypad: 3x4 grid (1-9, empty, 0, backspace)
  - Each key 60x60, min 44px touch target
  - Validate against `profileStore.household?.masterPin` (default "1234")
  - Correct → set isUnlocked true → render `<Stack>` children
  - Wrong → shake animation (Animated translateX) + "Incorrect PIN" error + clear PIN
  - Haptic feedback on key press (expo-haptics)
  - "Cancel" button → `router.back()`
- If unlocked: render `<Stack>` with admin screens

**Admin Settings Home (index.tsx):**
- "Household Settings" heading + household name subtitle
- Grid of admin section cards (2 columns):
  - Manage Profiles — Ionicons people, "Sprint M1" (navigates to placeholder for now)
  - Manage Chores — Ionicons list, "Sprint M2"
  - Assign Chores — Ionicons person-add, "Sprint M2"
  - Manage Rewards — Ionicons gift, "Sprint M3"
  - Allowance — Ionicons wallet, "Sprint M3"
  - Approvals — Ionicons checkmark-circle, "Sprint M4"
  - Send Notification — Ionicons notifications, "Sprint M4"
  - Subscription — Ionicons card, "Sprint M4"
- Each card: icon + title + sprint label + chevron
- Future sprint cards navigate to `/(admin)/placeholder?title=Manage+Chores&sprint=M2`
- "Back to App" Button → `router.replace('/(app)')`

**Placeholder screen (placeholder.tsx):**
- Read `title` and `sprint` from route params
- Centered: icon + "Coming in Sprint {sprint}" text
- Back button

**Step 1: Implement all three files**

**Step 2: Test the full admin flow**

Home → settings gear → PIN gate → enter "1234" → admin home → tap card → placeholder. Try wrong PIN → shake + error.

**Step 3: Commit**

```bash
git add mobile/app/\(admin\)/ && git commit -m "feat: implement admin PIN gate with keypad and settings home"
```

---

## Task 17: Polish + Integration Testing

**Files:**
- Various files for fixes

**Step 1: Test the complete flows end-to-end**

Flow A (new user):
1. App opens → splash → login screen
2. Tap "Sign Up" → register
3. Fill email + password (12+ chars) + confirm → "Create Account"
4. Household setup: name + PIN (e.g. "5678") + confirm → "Continue"
5. Create profile: name + avatar + DOB + role → "Add Member" → success
6. "Add Another" or "Done" → profile selection
7. Tap profile → notification prompt → "Enable" or "Maybe Later" → home

Flow B (returning user):
1. App opens → login
2. Email + password → "Log In" → profile selection (mock data loads)
3. Tap Emma → home dashboard with mock chores

Flow C (admin):
1. Home → settings gear → PIN gate
2. Enter "1234" → admin settings home
3. Tap section → placeholder

**Step 2: Fix any issues found**

- Navigation bugs
- Layout issues (safe area, keyboard avoidance)
- Missing touch targets (< 44px)
- Font loading issues

**Step 3: Verify the completion checklist**

Run through every item in SPRINT_M1_EXECUTION.md Section 9.

**Step 4: Final commit**

```bash
git add -A && git commit -m "fix: polish and integration fixes for Sprint M1"
```

---

## Task Summary

| # | Task | Estimated Scope |
|---|------|----------------|
| 1 | Upgrade Expo 52 + deps | Package management |
| 2 | Logo SVG → PNG | Asset conversion |
| 3 | Design system constants | 6 files |
| 4 | Mock data | 5 files |
| 5 | TypeScript types | 1 file |
| 6 | Zustand stores | 4 files |
| 7 | UI component library | 12 files |
| 8 | Domain components | 5 files |
| 9 | Root layout + routing | 6 files |
| 10 | Login + Register | 2 screens |
| 11 | Household Setup + Profile Creation | 2 screens |
| 12 | Profile Selection | 1 screen |
| 13 | Home Dashboard | 1 screen |
| 14 | Notification Center | 1 screen |
| 15 | Placeholder tabs | 3 screens |
| 16 | Admin PIN Gate + Settings | 3 files |
| 17 | Polish + Integration | Testing |

**Total: ~50+ files, 12 screens, 17 components**
