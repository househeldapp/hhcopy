# Sprint CR2: PIN System Rework + User Selection UI — Execution Document

**Sprint:** CR2 (Change Requests, Sprint 2 of 5)
**Duration:** ~3 days
**Scope:** Per-user PINs with master PIN override, 4-digit only, PIN recovery, auto-clear on wrong entry, PIN indicators on profile selection, profile avatar outline styling
**Data:** ALL MOCK DATA — no API calls, no backend integration
**Depends on:** Phase 1 (M1–M4) + Phase 2 (P1–P4) + Sprint CR1 complete

---

## 1. Design System Reference

**ALL design tokens from M1 carry forward exactly.** No new colors.

### Relevant Tokens for This Sprint

```
PIN dot filled            → Colors.primary (#2563EB)
PIN dot empty             → Colors.border (#E2E8F0)
PIN error shake           → Colors.error (#ef4444)
PIN success               → Colors.success (#22c55e)
Lock icon                 → Colors.textSecondary (#64748B)
Profile outline (all)     → Colors.white (#FFFFFF)
Level badge outline       → Colors.white (#FFFFFF)
PIN indicator icon        → Colors.primary (#2563EB) or Colors.textTertiary (#94A3B8)
Recovery link text        → Colors.primary (#2563EB)
```

---

## 2. What Changes From Current System

### Current PIN System (M1)
- Single master PIN (4-6 digits) created during household setup
- Master PIN only used for accessing admin settings (gear icon → PIN gate)
- Profile selection has no PIN — tap any profile to enter
- PIN stored in household mock data as `masterPin: '1234'`
- PIN gate is a single modal component at `app/(admin)/_layout.tsx`

### New PIN System (Bryson's Feedback)
- **Master PIN** still exists — created during signup, overrides everywhere
- **Per-user PINs** — each profile can optionally set their own PIN
- **Profile login requires PIN** — tapping a profile that has a PIN set shows a PIN prompt
- **Master PIN works everywhere** — can be used instead of a personal PIN at any prompt
- **4-digit only** (changed from 4-6)
- **Auto-clear** — when wrong PIN entered, pressing backspace once clears all dots
- **PIN recovery** — flow for users who forget their PIN
- **Admin settings PIN management** — setting to change the master PIN
- **Explanation during signup** — explain the PIN system when creating master PIN

---

## 3. Item Specifications

### L4: PIN System Rework

#### 3.1 Data Model Changes

**Profile type update** (`src/types/index.ts`):
```typescript
interface Profile {
  // ... existing fields
  pin: string | null;  // NEW: 4-digit PIN, null means no PIN set
  hasPinSet: boolean;  // NEW: convenience flag for UI
}
```

**Household type update:**
```typescript
interface Household {
  // ... existing fields
  masterPin: string;  // CHANGE: now always exactly 4 digits (was 4-6)
}
```

**Mock data updates** (`src/mocks/profiles.ts`):
```typescript
// Mom: has personal PIN
{ id: 'p-001', name: 'Mom', pin: '5678', hasPinSet: true, ... }
// Dad: no personal PIN (uses master PIN to login)
{ id: 'p-002', name: 'Dad', pin: null, hasPinSet: false, ... }
// Emma: has personal PIN
{ id: 'p-003', name: 'Emma', pin: '1111', hasPinSet: true, ... }
// Jack: no personal PIN
{ id: 'p-004', name: 'Jack', pin: null, hasPinSet: false, ... }

// Household master PIN stays '1234' but now 4-digit enforced
mockHousehold.masterPin = '1234';
```

#### 3.2 Profile Store Updates

```typescript
// src/stores/profileStore.ts — add these actions:
setProfilePin(profileId: string, pin: string): void;
removeProfilePin(profileId: string): void;
validateProfilePin(profileId: string, enteredPin: string): boolean;
// Returns true if:
//   - enteredPin === profile.pin (personal PIN match)
//   - enteredPin === household.masterPin (master override)
validateMasterPin(enteredPin: string): boolean;
// Returns true if enteredPin === household.masterPin
changeMasterPin(newPin: string): void;
```

#### 3.3 Household Setup — Master PIN (Update Existing)

**File:** `app/(auth)/setup-household.tsx`

**Changes:**
1. **4-digit only** — change PIN input from 4-6 digits to exactly 4:
   - Show exactly 4 dot indicators (not variable)
   - Numeric keypad auto-submits or enables "Continue" when 4 digits entered
   - Remove any "minimum 4, maximum 6" validation text
   - Confirm PIN also 4 digits

2. **Explanation text** — add below the PIN input:
   ```
   "This is your household's master PIN. It protects admin settings
   and can unlock any profile. Each family member can also set their
   own personal PIN in their profile settings."
   ```
   Style: `Colors.textSecondary`, `Typography.bodySmall`, max 2-3 lines

3. **Validation:** PINs match + exactly 4 digits

#### 3.4 Profile Creation — Optional PIN Setup

**File:** `app/(auth)/create-profile.tsx`

**Changes:** Add an optional PIN setup step after DOB/role selection, before "Add Member":

1. **"Set a PIN" toggle/section:**
   - Toggle or checkbox: "Protect this profile with a PIN"
   - Default: OFF
   - When ON: show 4-digit PIN input + confirm PIN input
   - When OFF: no PIN set (pin = null)

2. **Explanation text** (shown when toggle is on):
   ```
   "This PIN will be required to log into this profile.
   The household master PIN can also be used."
   ```

3. **Save:** include `pin` field in profile creation

#### 3.5 Profile Selection — PIN Prompt on Login

**File:** `app/profile-select.tsx` (or equivalent)

**Current behavior:** Tap profile → enter app immediately (or push notification prompt on first login).

**New behavior:** Tap profile → if profile has PIN set → show PIN prompt → correct PIN → enter app.

**Flow:**
```
Tap Profile
  → Profile has PIN set?
    → NO → Enter app (push prompt if first time)
    → YES → Show PIN entry modal
      → Enter 4-digit PIN
        → Match profile.pin OR household.masterPin?
          → YES → Enter app (push prompt if first time)
          → NO → Shake animation + "Incorrect PIN" + auto-clear behavior
      → "Forgot PIN?" link → PIN recovery flow
      → "Cancel" button → back to profile selection
```

**PIN Entry Modal UI:**
- Modal overlay (semi-transparent dark background)
- White card centered
- Profile avatar + name at top (so user knows which profile they're entering)
- "Enter PIN" heading
- 4 dot indicators (filled as digits entered)
- Numeric keypad (0-9 grid + backspace)
- **Auto-clear behavior:** when wrong PIN is entered AND user taps backspace → clear ALL dots immediately (not just the last digit)
- "Forgot PIN?" text link below keypad → PIN recovery
- "Cancel" text link → dismiss modal

#### 3.6 Admin Settings — PIN Gate (Update Existing)

**File:** `app/(admin)/_layout.tsx`

**Changes:**
1. **4-digit only** — update the existing PIN gate to accept exactly 4 digits
2. **Accept both master PIN and active profile's PIN:**
   - If active profile is admin AND has a personal PIN → either personal or master works
   - If active profile has no PIN → only master PIN works
   - Actually, per Bryson: "the master pin can be used to override any pin location or to access admin settings." So the admin PIN gate ALWAYS accepts master PIN.
3. **Auto-clear on wrong entry:** same behavior as profile login
4. **Title:** keep "Enter Master PIN" (or change to "Enter PIN" since personal also works)

#### 3.7 Admin PIN Management

**File:** `app/(admin)/settings/pin.tsx` (new screen) or add to existing admin settings

**Purpose:** Change the household master PIN.

**UI:**
- "Master PIN Settings" header with back button
- **Current PIN verification:**
  - "Enter current master PIN" — 4 dots + keypad
  - Must enter correct current PIN to proceed
- **New PIN entry:**
  - "Enter new master PIN" — 4 dots + keypad
  - "Confirm new master PIN" — 4 dots + keypad
  - PINs must match
- **"Save"** button → update `household.masterPin` in store → success toast "Master PIN updated"

**Entry point:** Add "Master PIN Settings" or "Change Master PIN" row to admin settings home or household settings section.

#### 3.8 Profile Settings — Personal PIN Management

**File:** Profile settings screen (child settings or admin manage profiles)

**Add a "PIN Settings" section to the profile settings:**

**If PIN is set:**
- "PIN Protection: ON" with a green checkmark
- "Change PIN" button → enter current PIN → new PIN → confirm → save
- "Remove PIN" button → enter current PIN → confirm removal → pin = null

**If PIN is not set:**
- "PIN Protection: OFF"
- "Set a PIN" button → enter new PIN → confirm → save

**For admin editing another profile (manage profiles):**
- Admin can set/change/remove PINs for any profile using the master PIN instead of the profile's current PIN

#### 3.9 PIN Recovery Flow

**File:** New component or screen for PIN recovery

**Bryson said:** "a pin recovery process in case a user forgets"

**For mock data phase, keep this simple:**

**Option A (recommended for mock):** Master PIN override IS the recovery.
- "Forgot PIN?" on the profile login prompt
- Tap → "Enter the household master PIN to unlock this profile"
- Enter master PIN → success → enters the app AND shows a prompt: "Would you like to set a new PIN?" → Yes: set new PIN flow / No: continue without PIN

**Option B (more complex):** Separate recovery flow with email verification. Too complex for mock phase.

**Go with Option A.** The master PIN IS the recovery mechanism. If they forget both their personal PIN and the master PIN, they need to contact support (future feature, not mock phase).

#### 3.10 PinInput Component Update

**File:** `src/components/ui/PinInput.tsx` (or wherever the PIN input exists)

**Changes:**
1. **Fixed 4 dots** — always show exactly 4 dots, not variable
2. **Auto-clear on wrong entry:**
   - Track a `wrongAttempt` state
   - When PIN validation fails → set `wrongAttempt = true` + shake animation
   - On next backspace press when `wrongAttempt === true` → clear ALL digits (not just last) + reset `wrongAttempt`
   - Normal backspace (no wrong attempt) → delete last digit only
3. **Shake animation on wrong PIN** (keep existing behavior)
4. **Error text:** "Incorrect PIN" below dots (Colors.error)

---

### M3: User Selection UI Changes

**File:** `app/profile-select.tsx`, `ProfileAvatar.tsx` or equivalent

#### 3.11 PIN Protection Indicator

**On the profile selection grid,** profiles that have a PIN set should show a visual indicator.

**UI:**
- Small lock icon (🔒 or padlock Ionicon) overlaid on the bottom-right of the profile avatar
- Size: ~16-18px
- Background: small circle (Colors.surface) behind the icon for contrast
- Icon color: Colors.primary (blue)
- Only shown on profiles where `hasPinSet === true`
- Profiles without PIN: no lock icon

#### 3.12 White Outline on All Profile Avatars

**Current state:** Bryson noted "the dad profile has a weird white outline around the profile photo. I want all profiles to have the same white outline."

**Change:** Apply a consistent white border/outline to ALL profile avatars on the selection screen.

**Style:**
```typescript
{
  borderWidth: 3,
  borderColor: Colors.white,
  // with a subtle shadow behind the border for visibility on light backgrounds:
  shadowColor: '#000',
  shadowOffset: { width: 0, height: 1 },
  shadowOpacity: 0.1,
  shadowRadius: 2,
}
```

Apply to: every avatar on the profile selection grid, regardless of whether it has a photo or uses initials.

#### 3.13 White Outline on Level Indicator Badge

**Current state:** Level badges (e.g., "Lv 3") appear overlaid on the avatar. Bryson wants a white outline on them too.

**Change:** Add white border to the level indicator badge:

```typescript
{
  borderWidth: 2,
  borderColor: Colors.white,
}
```

Apply to the level badge that overlays on the profile avatar in the selection grid.

---

## 4. Claude Code Prompt

```
Change Requests, Sprint CR2: PIN System Rework + User Selection UI

Context: HouseHeld family chore app. Phase 1 + Phase 2 + CR1 complete.
ALL MOCK DATA. Use ONLY existing design tokens from src/constants/ — no new
hex values. SafeAreaView from 'react-native-safe-area-context'. StatusBar
barStyle="dark-content" on all light screens.

Apply these changes:

--- LARGE ITEM: PIN SYSTEM REWORK ---

L4. Complete PIN system rework. This is multi-part:

PART A — Data model:
- Add 'pin: string | null' and 'hasPinSet: boolean' to Profile type
- Change master PIN to 4-digit only (was 4-6)
- Update mock profiles:
  - Mom (p-001): pin '5678', hasPinSet true
  - Dad (p-002): pin null, hasPinSet false
  - Emma (p-003): pin '1111', hasPinSet true
  - Jack (p-004): pin null, hasPinSet false
- Household masterPin stays '1234' (already 4 digits)

PART B — Profile store:
- Add actions: setProfilePin, removeProfilePin, validateProfilePin,
  validateMasterPin, changeMasterPin
- validateProfilePin(profileId, pin): returns true if pin matches
  profile.pin OR household.masterPin (master override)
- validateMasterPin(pin): returns true if pin matches household.masterPin

PART C — PinInput component (update existing):
- Fixed 4 dots always (not variable 4-6)
- Auto-clear on wrong entry: when PIN fails validation → shake + error →
  on NEXT backspace press → clear ALL digits at once (not just last)
- Shake animation on wrong PIN (keep existing)
- Error text "Incorrect PIN" below dots (Colors.error)

PART D — Household setup (app/(auth)/setup-household.tsx):
- PIN input: exactly 4 digits (change from 4-6)
- Show exactly 4 dot indicators
- Add explanation text below PIN input: "This is your household's master
  PIN. It protects admin settings and can unlock any profile. Each family
  member can also set their own personal PIN in their profile settings."
- Style: Colors.textSecondary, Typography.bodySmall
- Confirm PIN also 4 digits

PART E — Profile creation (app/(auth)/create-profile.tsx):
- Add optional PIN section after DOB/role, before "Add Member":
  - Toggle: "Protect this profile with a PIN" (default OFF)
  - When ON: show 4-digit PIN input + confirm PIN input
  - Explanation: "This PIN will be required to log into this profile.
    The household master PIN can also be used."
  - When OFF: pin = null
- Save includes pin field

PART F — Profile selection PIN prompt:
- Tapping a profile with hasPinSet === true → show PIN entry modal
- Modal: profile avatar + name at top, "Enter PIN" heading, 4 dots +
  keypad, "Forgot PIN?" link, "Cancel" link
- Validate: match profile.pin OR household.masterPin
- Correct → enter app (push prompt if first login)
- Wrong → shake + error + auto-clear on backspace
- "Forgot PIN?" → show "Enter the household master PIN" prompt →
  enter master PIN → on success: enter app + show "Would you like to
  set a new PIN?" alert (Yes → PIN setup / No → continue, clear old PIN)
- Profiles WITHOUT PIN: tap → enter directly (existing behavior)

PART G — Admin PIN gate (app/(admin)/_layout.tsx):
- Update to 4-digit only
- Accept BOTH master PIN and active profile's personal PIN (if admin)
- Auto-clear on wrong entry (same as profile login)
- Keep existing UI pattern (modal overlay, white card, lock icon)

PART H — Master PIN management:
- Add "Change Master PIN" option to admin settings
  (either as a row in admin home, or in a settings sub-screen)
- Flow: enter current master PIN → enter new PIN (4 digits) →
  confirm new PIN → save → toast "Master PIN updated"

PART I — Profile PIN settings:
- In profile settings (child settings or manage profiles edit):
  - If PIN set: show "PIN Protection: ON ✓", "Change PIN" button,
    "Remove PIN" button
  - If no PIN: show "PIN Protection: OFF", "Set a PIN" button
  - Change PIN: enter current PIN (or master PIN) → new PIN → confirm → save
  - Remove PIN: enter current PIN (or master PIN) → confirm removal →
    pin = null
- For admin editing another user's profile: master PIN works instead
  of that user's current PIN

--- MEDIUM ITEM: USER SELECTION UI ---

M3. Profile selection visual updates:

a) PIN indicator: profiles with hasPinSet === true show a small lock
   icon (Ionicons lock-closed, ~16px) bottom-right of avatar.
   Background: small white circle for contrast. Icon color: Colors.primary.
   Profiles without PIN: no lock icon.

b) White outline on ALL profile avatars: consistent white border on
   every avatar in the profile selection grid.
   Style: borderWidth 3, borderColor Colors.white, subtle shadow
   behind for visibility on light backgrounds.

c) White outline on level badge: the "Lv X" badge overlaid on avatars
   gets borderWidth 2, borderColor Colors.white.

--- VERIFICATION ---

After all changes:
- TypeScript: 0 errors
- No new hardcoded hex colors
- 4-digit PIN enforced everywhere (setup, creation, login, admin gate)
- Profile with PIN: tap → PIN prompt → correct PIN → enter app
- Profile without PIN: tap → enter app directly
- Master PIN overrides personal PIN everywhere
- Wrong PIN: shake + error + auto-clear on next backspace
- "Forgot PIN?" → master PIN recovery → enter app
- Admin PIN gate: accepts master PIN and personal PIN
- Change master PIN flow works
- Profile PIN settings: set/change/remove works
- Lock icon on profiles with PINs
- White outline on all avatars + level badges
- All CR1 + P1-P4 changes still work
```

---

## 5. Sprint CR2 Completion Checklist

### Data Model
- [ ] Profile type has `pin: string | null` field
- [ ] Profile type has `hasPinSet: boolean` field
- [ ] Mock Mom (p-001): pin '5678', hasPinSet true
- [ ] Mock Dad (p-002): pin null, hasPinSet false
- [ ] Mock Emma (p-003): pin '1111', hasPinSet true
- [ ] Mock Jack (p-004): pin null, hasPinSet false
- [ ] Household masterPin is '1234' (4 digits)

### Profile Store
- [ ] setProfilePin action exists and works
- [ ] removeProfilePin action exists and works
- [ ] validateProfilePin: returns true for matching personal PIN
- [ ] validateProfilePin: returns true for master PIN (override)
- [ ] validateProfilePin: returns false for wrong PIN
- [ ] validateMasterPin: returns true for correct master PIN
- [ ] changeMasterPin action exists and updates household

### PinInput Component
- [ ] Always shows exactly 4 dot indicators (not variable)
- [ ] Dots fill as digits are entered
- [ ] Wrong PIN → shake animation plays
- [ ] Wrong PIN → "Incorrect PIN" error text shows (Colors.error)
- [ ] After wrong PIN → pressing backspace → ALL dots clear at once
- [ ] Normal backspace (no wrong attempt) → only last digit clears

### Household Setup
- [ ] PIN input enforces exactly 4 digits (not 4-6)
- [ ] Exactly 4 dot indicators shown
- [ ] Explanation text visible below PIN input (master PIN explanation)
- [ ] Confirm PIN also 4 digits
- [ ] Cannot proceed with fewer or more than 4 digits

### Profile Creation
- [ ] "Protect this profile with a PIN" toggle/checkbox exists
- [ ] Default state: OFF (no PIN)
- [ ] Toggle ON → shows 4-digit PIN input + confirm input
- [ ] Explanation text about personal vs master PIN
- [ ] Toggle OFF → pin saved as null
- [ ] Profile created with correct pin value

### Profile Selection — PIN Login
- [ ] Profile WITH PIN (Mom, Emma): tap → PIN modal appears
- [ ] PIN modal shows: profile avatar + name, "Enter PIN" heading, 4 dots, keypad
- [ ] Enter correct personal PIN → enters app
- [ ] Enter master PIN ('1234') → also enters app (override)
- [ ] Enter wrong PIN → shake + error + auto-clear on backspace
- [ ] "Forgot PIN?" link visible
- [ ] "Cancel" link → returns to profile selection
- [ ] Profile WITHOUT PIN (Dad, Jack): tap → enters app directly (no modal)
- [ ] Push notification prompt still works after PIN entry (first login)

### Forgot PIN / Recovery
- [ ] "Forgot PIN?" → shows master PIN entry prompt
- [ ] Enter correct master PIN → enters app
- [ ] After master PIN recovery: prompt "Would you like to set a new PIN?"
- [ ] "Yes" → PIN setup flow
- [ ] "No" → continue (old PIN cleared or kept)
- [ ] Enter wrong master PIN in recovery → error

### Admin PIN Gate
- [ ] Admin PIN gate shows 4-digit input (not 4-6)
- [ ] Master PIN ('1234') works → enters admin
- [ ] Active profile's personal PIN works (if profile is admin)
- [ ] Wrong PIN → shake + error + auto-clear on backspace
- [ ] Cancel → returns to app

### Master PIN Management
- [ ] "Change Master PIN" option accessible from admin settings
- [ ] Flow: enter current PIN → new PIN (4 digits) → confirm → save
- [ ] Success toast on save
- [ ] New PIN works on subsequent admin access
- [ ] Old PIN no longer works after change

### Profile PIN Settings
- [ ] PIN set: shows "ON" indicator + Change PIN + Remove PIN options
- [ ] PIN not set: shows "OFF" + Set a PIN option
- [ ] Set PIN: enter new PIN → confirm → saves → hasPinSet = true
- [ ] Change PIN: enter current PIN (or master) → new PIN → confirm → saves
- [ ] Remove PIN: enter current PIN (or master) → confirm → pin = null, hasPinSet = false
- [ ] Admin editing other profile: master PIN works instead of that user's PIN

### M3: User Selection UI

**PIN Indicator:**
- [ ] Mom's avatar: lock icon visible (hasPinSet true)
- [ ] Dad's avatar: NO lock icon (hasPinSet false)
- [ ] Emma's avatar: lock icon visible (hasPinSet true)
- [ ] Jack's avatar: NO lock icon (hasPinSet false)
- [ ] Lock icon: small (~16px), bottom-right of avatar, white background circle, Colors.primary icon

**White Outlines:**
- [ ] ALL profile avatars in selection grid: white border (borderWidth 3, Colors.white)
- [ ] Subtle shadow behind border for visibility
- [ ] Consistent across all profiles (photo avatars and initial avatars)
- [ ] Level badge ("Lv X"): white border (borderWidth 2, Colors.white)

### Cross-Cutting
- [ ] TypeScript: 0 errors
- [ ] No new hardcoded hex values
- [ ] SafeAreaView from 'react-native-safe-area-context' on new/touched screens
- [ ] StatusBar barStyle="dark-content" on new/touched screens
- [ ] CR1 changes still work (emoji pickers, 4 tabs, tab bar hiding, add user direct nav)
- [ ] P1-P4 changes still work
- [ ] Works on both iOS and Android simulators
