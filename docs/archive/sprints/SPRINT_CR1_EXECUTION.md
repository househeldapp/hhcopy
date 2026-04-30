# Sprint CR1: Icon Banks + Navigation Cleanup — Execution Document

**Sprint:** CR1 (Change Requests, Sprint 1 of 5)
**Duration:** ~3 days
**Scope:** Emoji icon picker for chores and rewards (replacing image upload), remove Calendar bottom tab, hide tab bar on sub-pages, Add User direct navigation from profile selection
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** Phase 1 (M1–M4) + Phase 2 (P1–P4) complete

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors.

### Relevant Tokens for This Sprint

```
Emoji picker modal bg     → Colors.surface (#FFFFFF)
Emoji picker overlay      → rgba(0,0,0,0.5)
Category header text      → Colors.textSecondary (#64748B)
Emoji cell background     → Colors.surfaceSecondary (#F1F5F9)
Emoji cell selected       → Colors.primary (#2563EB) border
Selected emoji display    → Colors.surface bg with Colors.primary border
Tab bar background        → Colors.surface (#FFFFFF)
```

---

## 2. Item Specifications

### L1: Emoji Icon Banks (Chores + Rewards)

**The biggest item in this sprint.** Two separate but similarly structured emoji picker components.

**Overview:**
- Replace image upload on chore and reward creation/edit with an emoji picker
- Categorized scrollable modal with emoji grid
- Selected emoji displays on the card/detail screens instead of a photo
- Two separate data files: one for chore icons, one for reward icons
- Shared picker component with different data

#### Data Files

**Chore Icon Bank** (`src/mocks/choreIcons.ts` or `src/constants/choreIcons.ts`):

```typescript
export interface IconCategory {
  name: string;
  emojis: string[];
}

export const CHORE_ICON_CATEGORIES: IconCategory[] = [
  {
    name: 'Common Tasks',
    emojis: ['📋', '✅', '🎯', '⭐', '🏆', '💪', '🚀', '📌', '📝', '✨', '⚡', '❗', '💯', '❤️', '🙌', '🗓️', '🧠', '🔥', '👍', '🌈'],
  },
  {
    name: 'Household',
    emojis: ['🏠', '🧹', '🧽', '🧺', '🚿', '🛏️', '🍽️', '🗑️', '🧻', '💡', '🪥', '🛁', '👕', '👟', '🚽'],
  },
  {
    name: 'Self-Care',
    emojis: ['🪥', '😴', '🛁', '💊', '🧘', '💤', '⏰', '🌙', '🦷', '🧴'],
  },
  {
    name: 'School',
    emojis: ['📚', '✏️', '📖', '🎒', '📐', '🖊️', '📓', '💻', '🎨', '🔬', '🧮', '✂️', '📏', '🌐', '🧪', '🧬', '🔭', '🧲', '🔢', '➕', '🏛️', '🗿', '🗺️', '🌍', '✍️', '📕', '🗣️', '💬', '🎭', '🖼️', '🖌️', '⌨️', '🤖', '🎓', '🏫'],
  },
  {
    name: 'Sports',
    emojis: ['⚽', '🏀', '🎾', '🏐', '⛳', '🏊', '🚴', '🏃', '🤸', '🥋', '⚾', '🏈', '⛷️', '🛹', '🧘', '🏓', '🏸', '🥊', '🏒', '🎳', '🏋️', '🤾', '🚣', '⛸️', '🏂', '🤿', '🏇', '🥏'],
  },
  {
    name: 'Music',
    emojis: ['🎵', '🎸', '🎹', '🥁', '🎺', '🎻', '🎤', '🎧', '🎼', '🎶'],
  },
  {
    name: 'Food',
    emojis: ['🍎', '🥗', '🍳', '🥛', '🍞', '🧃', '🍕', '🍔', '🌮', '🍱', '💧', '🥣', '🍌', '🥕'],
  },
  {
    name: 'Animals',
    emojis: ['🐕', '🐈', '🐟', '🐢', '🐹', '🐰', '🦜', '🐠', '🦎', '🐾'],
  },
  {
    name: 'Nature',
    emojis: ['🌱', '🥦', '🌻', '🌿', '💐', '🌺', '🌸', '🌼', '🌵', '🍀', '☀️', '🌲', '🍂'],
  },
  {
    name: 'Other',
    emojis: ['💰', '🎁', '🛒', '📦', '✉️', '📫', '🔧', '🔨', '🎮', '🎲', '🩹', '⏱️', '🔦', '🧳', '🍭', '🔑', '💳', '🧾', '✈️', '🚂', '📱', '📷', '🖨️', '⚙️', '🪛'],
  },
];
```

**Reward Icon Bank** (`src/mocks/rewardIcons.ts` or `src/constants/rewardIcons.ts`):

```typescript
export const REWARD_ICON_CATEGORIES: IconCategory[] = [
  {
    name: 'Gifts & Prizes',
    emojis: ['🎁', '🏆', '🥇', '🥈', '🥉', '🎖️', '🏅', '👑', '💎', '🎀'],
  },
  {
    name: 'Entertainment',
    emojis: ['🎮', '🎯', '🎪', '🎨', '🎬', '🎤', '🎧', '📱', '💻', '🕹️', '📺', '📹', '🎞️', '📖'],
  },
  {
    name: 'Treats & Food',
    emojis: ['🍦', '🍰', '🍪', '🍩', '🍫', '🍬', '🍭', '🧁', '🍿', '🥤', '🍽️', '🍔', '🍕', '☕', '🛒'],
  },
  {
    name: 'Activities',
    emojis: ['🎢', '🎡', '🎠', '🛴', '🛹', '⛸️', '⛷️', '🏖️', '⛺', '🎭', '🏞️', '👥', '✂️', '🎵', '🌃'],
  },
  {
    name: 'Shopping',
    emojis: ['🛍️', '💳', '👕', '👟', '🎒', '🧸', '🎈', '🎊', '🎉', '💝', '🏪', '📲', '📦', '⛽'],
  },
  {
    name: 'Special Privileges',
    emojis: ['⭐', '🌟', '✨', '💫', '🔑', '🎫', '🎟️', '💰', '💸', '🌙', '🚪', '✅', '🏠'],
  },
  {
    name: 'Sports & Games',
    emojis: ['⚽', '🏀', '🎾', '🎳', '🎲', '♟️', '🃏', '🀄', '🎱', '🏸'],
  },
  {
    name: 'Experiences',
    emojis: ['🚗', '✈️', '🚢', '🎥', '📚', '🎼', '🎹', '🎸', '👟', '🎢'],
  },
];
```

#### Emoji Picker Component

**File:** `src/components/ui/EmojiPicker.tsx`

**Props:**
```typescript
interface EmojiPickerProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (emoji: string) => void;
  categories: IconCategory[];
  title: string; // "Choose an Icon" or "Choose a Reward Icon"
  selectedEmoji?: string;
}
```

**UI:**
- **Modal** (full-screen or bottom sheet, scrollable)
- **Header:** Title text (h2), close X button top-right
- **Search bar** (optional but nice): filter emojis by... actually emojis can't be searched by text easily. Skip search — just scrollable categories.
- **Scrollable content:** categories stacked vertically
  - Category name as section header (bold, `Colors.textSecondary`, `Typography.h4`)
  - Grid of emojis below each header (6 per row, matching Bryson's screenshots)
  - Each emoji in a cell:
    - Size: ~48x48px tappable area
    - Background: `Colors.surfaceSecondary` rounded square (`BorderRadius.md`)
    - Emoji text: ~28-32px font size, centered
    - Selected state: `Colors.primary` border (2px)
  - Tapping an emoji: calls `onSelect(emoji)`, closes modal

**Layout:**
```
┌──────────────────────────────────────┐
│          Choose an Icon          [X] │
│──────────────────────────────────────│
│ Common Tasks                         │
│ [📋] [✅] [🎯] [⭐] [🏆] [💪]     │
│ [🚀] [📌] [📝] [✨] [⚡] [❗]     │
│ [💯] [❤️] [🙌] [🗓️] [🧠] [🔥]    │
│ [👍] [🌈]                           │
│                                      │
│ Household                            │
│ [🏠] [🧹] [🧽] [🧺] [🚿] [🛏️]   │
│ ...                                  │
└──────────────────────────────────────┘
```

#### Integration: Chore Creation/Edit

**Files:** `app/(admin)/chores/create.tsx`, `app/(admin)/chores/edit/[id].tsx`

**Current state:** There may be an image picker for chore photos/icons. Replace with emoji picker.

**Changes:**
1. Add `icon` field to chore data model (type: `string | null`, stores the emoji character)
2. On creation/edit screen, add an "Icon" section:
   - Shows currently selected emoji (large, ~48px) in a rounded container
   - If no emoji selected: show a placeholder icon with "Choose Icon" text
   - Tapping opens the `EmojiPicker` modal with `CHORE_ICON_CATEGORIES`
   - After selection: emoji displays in the field
   - "Remove" button appears when an emoji is selected (sets to null)
3. Remove image upload for chore icon (keep photo proof for completion — that's different)
4. Update mock chore data: add `icon` field to existing mock chores with appropriate emojis
5. **ChoreCard component:** display the emoji icon instead of a generic icon
   - If `chore.icon` exists: show emoji (24-28px) on the left of the card
   - If no icon: show a default generic icon (existing behavior)
6. **Chore detail screen:** show emoji prominently at the top
7. **Calendar:** show emoji in day detail if available

#### Integration: Reward Creation/Edit

**Files:** `app/(admin)/rewards/create.tsx`, `app/(admin)/rewards/edit/[id].tsx`

**Same pattern as chores:**
1. Add `icon` field to reward data model
2. On creation/edit: "Icon" section with emoji picker using `REWARD_ICON_CATEGORIES`
3. Remove image upload for reward icon
4. Update mock reward data with appropriate emojis
5. **RewardCard component:** display emoji instead of generic gift icon
6. **Reward detail/redemption screens:** show emoji

#### What NOT to remove
- **Chore completion photo proof** — this stays as camera-only (from P1). It's separate from the chore icon.
- **Profile avatar image upload** — stays as-is. Profiles use photos, not emojis.

---

### S1: Add User Direct Navigation

**Files:** Profile selection screen (`app/profile-select.tsx` or equivalent)

**Current behavior:** Tapping "Add User" on profile selection → enters PIN → goes to admin settings home → user navigates to manage profiles.

**New behavior:** Tapping "Add User" on profile selection → enters PIN (if required) → goes **directly** to the add profile/create profile screen. When done creating the profile, navigate back to profile selection (not admin home).

**Changes:**
1. Find the "Add User" button on the profile selection grid
2. Change its navigation target from admin home to the profile creation screen
3. After profile creation completes ("Done" or "Save"), navigate back to profile selection
4. PIN gate: if a PIN is required to access admin functions, show the PIN prompt first, then go to create profile. If the profile selection screen doesn't require a PIN for "Add User", skip it.

**This matches the Netflix model:** on Netflix, tapping "Add Profile" takes you straight to the profile creation form, not the account settings page.

---

### S2: Remove Calendar Tab

**Files:** Bottom tab layout (`app/(app)/_layout.tsx`)

**Current state:** 5 bottom tabs — Home, My Chores, Calendar, Rewards, Profile (or similar)

**New state:** 4 bottom tabs — Home, My Chores, Rewards, Profile

**Changes:**
1. Remove the Calendar tab from the bottom tab navigator
2. Calendar is still accessible via:
   - Home dashboard calendar shortcut button (already exists)
   - Any other in-app navigation links to calendar
3. Calendar screens still exist — just not a tab. They become stack screens accessed from Home or Chores.
4. Verify that Home → Calendar shortcut still works after tab removal
5. Update any tab-related code that assumes 5 tabs

**Important:** The calendar route files stay in place. Only the tab bar entry is removed. Calendar becomes a pushed screen, not a tab.

---

### S3: Home Page Link Scopes (Hide Tab Bar)

**Files:** Bottom tab layout (`app/(app)/_layout.tsx`), navigation configuration

**Bryson's feedback:** "When selecting a link on the home page, it should hide the bottom tab bar so that users can't navigate away from the given page without first going back home."

**Changes:**

When navigating FROM the home page to a sub-screen (calendar, chore detail, request chores, etc.), the bottom tab bar should be hidden. The user must press "Back" to return to home before they can switch tabs.

**Implementation approach:**

The standard Expo Router / React Navigation pattern for this:
- Keep the tab bar on the main tab screens (Home, Chores, Rewards, Profile)
- When pushing a new screen from a tab (e.g., Home → Calendar), use `router.push()` which pushes onto the stack and can hide the tab bar

**Option A (per-screen):** On screens that should hide the tab bar, use:
```typescript
// In the Stack.Screen options within the tab
<Stack.Screen
  name="calendar/index"
  options={{
    tabBarStyle: { display: 'none' },
    // or use the Tabs screenOptions to conditionally hide
  }}
/>
```

**Option B (navigation structure change):** Move sub-screens outside the tab navigator into a root stack:
```
Root Stack
├── (tabs)           ← Tab navigator (4 tabs)
│   ├── Home
│   ├── Chores
│   ├── Rewards
│   └── Profile
├── calendar/        ← Stack screen (no tabs visible)
├── chores/[id]      ← Stack screen (no tabs visible)
├── admin/           ← Stack screen (no tabs visible)
└── ...
```

**Option B is the cleaner approach** — sub-screens pushed from Home live outside the tab navigator, so tabs naturally disappear. But it's a bigger refactor.

**Recommendation:** Use Option A for the mock phase — it's less invasive. Add `tabBarStyle: { display: 'none' }` to specific pushed screens. This achieves Bryson's goal without restructuring navigation.

**Screens that should hide tab bar when accessed from Home:**
- Calendar (month view, chart view)
- Chore detail
- Request chores
- Admin settings (already hidden since it's in a separate stack)
- Notification center (if pushed from bell icon)
- Any other screen pushed from Home quick actions

**Screens that should SHOW tab bar:**
- Home (main tab)
- My Chores (main tab)
- Rewards (main tab)
- Profile (main tab)

---

## 3. Claude Code Prompt

```
Change Requests, Sprint CR1: Icon Banks + Navigation Cleanup

Context: HouseHeld family chore app. Phase 1 + Phase 2 design iteration complete.
ALL MOCK DATA. Use ONLY existing design tokens from src/constants/ — no new
hex values. SafeAreaView from 'react-native-safe-area-context'. StatusBar
barStyle="dark-content" on all light screens.

Apply these 4 changes:

--- LARGE ITEM ---

L1. Emoji icon banks for chores AND rewards.

Step 1 — Create data files:

Create src/constants/choreIcons.ts with CHORE_ICON_CATEGORIES array.
10 categories with these EXACT emojis (copy precisely):

Common Tasks: 📋 ✅ 🎯 ⭐ 🏆 💪 🚀 📌 📝 ✨ ⚡ ❗ 💯 ❤️ 🙌 🗓️ 🧠 🔥 👍 🌈
Household: 🏠 🧹 🧽 🧺 🚿 🛏️ 🍽️ 🗑️ 🧻 💡 🪥 🛁 👕 👟 🚽
Self-Care: 🪥 😴 🛁 💊 🧘 💤 ⏰ 🌙 🦷 🧴
School: 📚 ✏️ 📖 🎒 📐 🖊️ 📓 💻 🎨 🔬 🧮 ✂️ 📏 🌐 🧪 🧬 🔭 🧲 🔢 ➕ 🏛️ 🗿 🗺️ 🌍 ✍️ 📕 🗣️ 💬 🎭 🖼️ 🖌️ ⌨️ 🤖 🎓 🏫
Sports: ⚽ 🏀 🎾 🏐 ⛳ 🏊 🚴 🏃 🤸 🥋 ⚾ 🏈 ⛷️ 🛹 🧘 🏓 🏸 🥊 🏒 🎳 🏋️ 🤾 🚣 ⛸️ 🏂 🤿 🏇 🥏
Music: 🎵 🎸 🎹 🥁 🎺 🎻 🎤 🎧 🎼 🎶
Food: 🍎 🥗 🍳 🥛 🍞 🧃 🍕 🍔 🌮 🍱 💧 🥣 🍌 🥕
Animals: 🐕 🐈 🐟 🐢 🐹 🐰 🦜 🐠 🦎 🐾
Nature: 🌱 🥦 🌻 🌿 💐 🌺 🌸 🌼 🌵 🍀 ☀️ 🌲 🍂
Other: 💰 🎁 🛒 📦 ✉️ 📫 🔧 🔨 🎮 🎲 🩹 ⏱️ 🔦 🧳 🍭 🔑 💳 🧾 ✈️ 🚂 📱 📷 🖨️ ⚙️ 🪛

Create src/constants/rewardIcons.ts with REWARD_ICON_CATEGORIES array.
8 categories:

Gifts & Prizes: 🎁 🏆 🥇 🥈 🥉 🎖️ 🏅 👑 💎 🎀
Entertainment: 🎮 🎯 🎪 🎨 🎬 🎤 🎧 📱 💻 🕹️ 📺 📹 🎞️ 📖
Treats & Food: 🍦 🍰 🍪 🍩 🍫 🍬 🍭 🧁 🍿 🥤 🍽️ 🍔 🍕 ☕ 🛒
Activities: 🎢 🎡 🎠 🛴 🛹 ⛸️ ⛷️ 🏖️ ⛺ 🎭 🏞️ 👥 ✂️ 🎵 🌃
Shopping: 🛍️ 💳 👕 👟 🎒 🧸 🎈 🎊 🎉 💝 🏪 📲 📦 ⛽
Special Privileges: ⭐ 🌟 ✨ 💫 🔑 🎫 🎟️ 💰 💸 🌙 🚪 ✅ 🏠
Sports & Games: ⚽ 🏀 🎾 🎳 🎲 ♟️ 🃏 🀄 🎱 🏸
Experiences: 🚗 ✈️ 🚢 🎥 📚 🎼 🎹 🎸 👟 🎢

Both files export IconCategory interface: { name: string; emojis: string[] }

Step 2 — Create reusable EmojiPicker component:

File: src/components/ui/EmojiPicker.tsx
Props: visible, onClose, onSelect(emoji: string), categories (IconCategory[]),
title (string), selectedEmoji (string | undefined)

UI:
- Modal overlay (semi-transparent dark background)
- White card (Colors.surface), rounded top corners, ~80% screen height
- Header: title text (Typography.h3) + close X button (top-right)
- Scrollable content: categories stacked vertically
- Category header: bold text (Typography.h4, Colors.textSecondary)
- Emoji grid: 6 per row, using FlatList with numColumns={6} or
  flexWrap grid
- Each emoji cell: ~48x48px, Colors.surfaceSecondary background,
  BorderRadius.md, emoji centered at ~28px font size
- Selected emoji: Colors.primary border (2px) on its cell
- Tap emoji → onSelect(emoji) → modal closes

Step 3 — Add icon field to data models:

Add 'icon: string | null' to Chore type and Reward type.
Default: null.
Update mock chores: assign appropriate emojis to existing mock chores:
- Clean Kitchen → 🍽️
- Make Bed → 🛏️
- Take Out Trash → 🗑️
- Vacuum Living Room → 🧹
- Do Dishes → 🍽️
- Brush Teeth → 🪥
- Do Homework → 📚

Update mock rewards: assign emojis to existing mock rewards:
- Movie Night → 🎬
- Extra Screen Time → 📱
- Ice Cream Trip → 🍦
- New Book → 📖
- Choose Dinner → 🍕

Step 4 — Wire into chore creation/edit:

On chore create/edit screens, add "Icon" section (position it near the
top, after the name field):
- Display: large emoji (48px) in rounded container OR placeholder
  "Choose Icon" with + icon if no emoji selected
- Tap → opens EmojiPicker with CHORE_ICON_CATEGORIES,
  title "Choose an Icon"
- After selection: emoji shows in the field
- Small "Remove" text button when emoji is selected
- Save includes icon field

Do NOT remove photo proof for chore completion — that's separate
(camera capture for proving chore is done). The icon is for identifying
the chore type.

Step 5 — Wire into reward creation/edit:

Same pattern as chores but with REWARD_ICON_CATEGORIES,
title "Choose a Reward Icon".
Remove any image upload UI for rewards (rewards don't need photos).
Save includes icon field.

Step 6 — Display emojis on cards and screens:

ChoreCard (both home and chores list versions):
- If chore.icon exists: show emoji (24px) on the left side of the card
  before the chore name
- If no icon: show default icon (existing behavior)

RewardCard:
- If reward.icon exists: show emoji (24px) replacing generic gift icon
- If no icon: show generic gift icon (existing behavior)

Chore detail screen: show emoji large (48px) next to the chore name
in the header area.

Reward detail screen: same pattern.

Calendar day detail: show emoji next to chore names if available.

--- SMALL ITEMS ---

S1. Add User direct navigation — On profile selection screen, the
    "Add User" card/button currently navigates to admin settings.
    Change it to navigate DIRECTLY to the profile creation screen
    (create-profile or equivalent). After profile creation completes,
    navigate back to profile selection (not admin home).

    If PIN is required: show PIN prompt → on success → go to create
    profile (not admin home). On PIN cancel → stay on profile select.

S2. Remove Calendar tab — In the bottom tab navigator
    (app/(app)/_layout.tsx), remove the Calendar tab entirely.
    Keep only 4 tabs: Home, My Chores, Rewards, Profile.

    Calendar screens still exist — they become stack screens pushed
    from Home (calendar shortcut button) or other navigation links.
    Do NOT delete calendar route files. Only remove the tab entry.

    Verify: Home → Calendar shortcut still works after tab removal.

S3. Home page link scopes (hide tab bar) — When navigating from
    Home to a sub-screen, hide the bottom tab bar. User must press
    Back to return to Home before switching tabs.

    Screens that should HIDE tab bar when pushed from Home:
    - Calendar (month, chart)
    - Chore detail
    - Request chores
    - Notification center (if pushed from bell)
    - Any screen navigated from Home quick actions

    Screens that SHOW tab bar (main tab screens only):
    - Home, My Chores, Rewards, Profile

    Implementation: Use tabBarStyle: { display: 'none' } on pushed
    screens, OR move sub-screens outside the tab navigator into a
    root stack (cleaner but more refactoring). Choose whichever is
    simpler and more reliable in the current codebase.

--- VERIFICATION ---

After all changes:
- TypeScript: 0 errors
- No new hardcoded hex colors
- Emoji picker modal: scrollable, categorized, 6-per-row grid
- Chore creation: icon selector present, opens picker, saves emoji
- Chore edit: icon pre-populated, editable
- ChoreCard: shows emoji on left
- Reward creation: icon selector present, opens picker, saves emoji
- RewardCard: shows emoji replacing generic icon
- Profile select: "Add User" goes directly to create profile
- Bottom tabs: 4 only (no Calendar tab)
- Calendar still accessible from Home shortcut
- Tab bar hidden on sub-screens pushed from Home
- Tab bar visible on main tab screens
- Photo proof for chore completion still works (camera only)
- Profile avatar image upload still works
- All P1-P4 changes still work
```

---

## 4. Sprint CR1 Completion Checklist

### L1: Emoji Icon Banks

**Data Files:**
- [ ] `choreIcons.ts` exists with 10 categories
- [ ] Common Tasks category has ~20 emojis
- [ ] Household category has ~15 emojis
- [ ] Self-Care, School, Sports, Music, Food, Animals, Nature, Other all present
- [ ] `rewardIcons.ts` exists with 8 categories
- [ ] Gifts & Prizes, Entertainment, Treats & Food, Activities, Shopping, Special Privileges, Sports & Games, Experiences all present
- [ ] Both files export `IconCategory[]` type

**Emoji Picker Component:**
- [ ] `EmojiPicker.tsx` exists as reusable component
- [ ] Modal overlay with semi-transparent background
- [ ] Title text in header + close X button
- [ ] Categories displayed with section headers
- [ ] Emoji grid: 6 per row
- [ ] Each cell: ~48px, surfaceSecondary background, rounded
- [ ] Selected emoji: primary color border
- [ ] Tapping emoji calls onSelect and closes modal
- [ ] Scrollable when content exceeds screen height

**Chore Integration:**
- [ ] Chore type has `icon: string | null` field
- [ ] Chore creation: "Icon" section with emoji display + "Choose Icon" tap
- [ ] Tapping opens EmojiPicker with chore categories, title "Choose an Icon"
- [ ] Selected emoji displays in the field
- [ ] "Remove" option when emoji selected
- [ ] Save includes icon field
- [ ] Chore edit: icon pre-populated from chore data
- [ ] Mock chores have emoji icons assigned (Clean Kitchen → 🍽️, etc.)

**Reward Integration:**
- [ ] Reward type has `icon: string | null` field
- [ ] Reward creation: "Icon" section with emoji picker
- [ ] Uses reward-specific categories, title "Choose a Reward Icon"
- [ ] Image upload for rewards removed (replaced by emoji)
- [ ] Mock rewards have emoji icons assigned (Movie Night → 🎬, etc.)

**Display:**
- [ ] ChoreCard (home): shows emoji (24px) on left when icon exists
- [ ] ChoreCard (chores list): shows emoji on left when icon exists
- [ ] No icon → default icon (existing behavior preserved)
- [ ] RewardCard: shows emoji replacing generic gift icon
- [ ] Chore detail screen: emoji displayed prominently
- [ ] Reward detail screen: emoji displayed
- [ ] Calendar day detail: emoji next to chore names

**Preserved Features:**
- [ ] Chore completion photo proof still works (camera only, separate from icon)
- [ ] Profile avatar image upload still works (not replaced by emoji)

### S1: Add User Direct Navigation

- [ ] Profile selection "Add User" button tapped → navigates to create profile screen (NOT admin home)
- [ ] PIN prompt shown if required before create profile
- [ ] After creating profile → navigates back to profile selection
- [ ] Does NOT land on admin settings home at any point in this flow

### S2: Remove Calendar Tab

- [ ] Bottom tab bar has exactly 4 tabs: Home, My Chores, Rewards, Profile
- [ ] No "Calendar" tab in the tab bar
- [ ] Calendar route files still exist (not deleted)
- [ ] Home → calendar shortcut button → opens calendar screen
- [ ] Calendar screen renders correctly when accessed from Home
- [ ] Chart view still accessible from calendar screen (admin only)

### S3: Hide Tab Bar on Sub-Screens

- [ ] Home → tap Calendar shortcut → tab bar HIDDEN
- [ ] Home → tap chore card → chore detail → tab bar HIDDEN
- [ ] Home → tap notification bell → notification center → tab bar HIDDEN
- [ ] Press Back from any sub-screen → returns to Home → tab bar VISIBLE
- [ ] Main tab screens (Home, Chores, Rewards, Profile) → tab bar VISIBLE
- [ ] My Chores tab → tab bar VISIBLE
- [ ] Rewards tab → tab bar VISIBLE
- [ ] Profile tab → tab bar VISIBLE
- [ ] Admin screens → tab bar behavior unchanged (already separate stack)

### Cross-Cutting

- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values
- [ ] SafeAreaView from 'react-native-safe-area-context' on new/touched screens
- [ ] StatusBar barStyle="dark-content" on new/touched screens
- [ ] All P1-P4 changes still work (spot check: chore states, PointStepper, search bar, wheel pickers, notification navigation)
- [ ] Works on both iOS and Android simulators
