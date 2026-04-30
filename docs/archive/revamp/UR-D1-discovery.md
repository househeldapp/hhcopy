# UR-D1 — HouseHeld UI Revamp Discovery

Read-only audit of deployment, branch state, Home screen, design system, and data shape. No source files were modified.

---

## 1. Deployment & hosting

### `vercel.json` (repo root)

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "buildCommand": "cd mobile && npm install && npx expo export --platform web",
  "outputDirectory": "mobile/dist",
  "installCommand": "echo 'deferred to build step'",
  "framework": null,
  "rewrites": [
    { "source": "/(.*)", "destination": "/index.html" }
  ]
}
```

- Build runs `expo export --platform web` from `mobile/`, outputs static bundle to `mobile/dist/`.
- All routes rewrite to `/index.html` (SPA routing).
- `framework: null` — Vercel does not auto-detect; the config above is authoritative.

### `mobile/package.json` scripts (all entries)

| Script | Command |
|---|---|
| `start` | `NODE_OPTIONS='--require ./node-polyfills.js' expo start` |
| `android` | `NODE_OPTIONS='--require ./node-polyfills.js' expo start --android` |
| `ios` | `NODE_OPTIONS='--require ./node-polyfills.js' expo start --ios` |
| `web` | `NODE_OPTIONS='--require ./node-polyfills.js' expo start --web` |
| `lint` | `eslint . --ext .js,.jsx,.ts,.tsx` |
| `lint:fix` | `eslint . --ext .js,.jsx,.ts,.tsx --fix` |
| `format` | `prettier --write "**/*.{js,jsx,ts,tsx,json,md}"` |
| `format:check` | `prettier --check "**/*.{js,jsx,ts,tsx,json,md}"` |
| `type-check` | `tsc --noEmit` |
| `test` | `jest` |
| `test:watch` | `jest --watch` |
| `test:coverage` | `jest --coverage` |
| `prebuild` | `expo prebuild` |
| `build:ios` | `eas build --platform ios` |
| `build:android` | `eas build --platform android` |

- No `build:web` / `vercel` / `expo export` scripts. The only `expo export` call is inline inside `vercel.json`.
- Build:ios / build:android use EAS Build, **not** EAS Update.

### `mobile/app.json` — web config

- `platforms`: not explicitly listed (default platforms accepted).
- `web.bundler: "metro"` — metro web bundling (not webpack).
- `web.output: "static"` — SSG static export, required for the current Vercel flow.
- `runtimeVersion: "exposdk:54.0.0"` (hardcoded string, matches CLAUDE.md).
- `updates.url: https://u.expo.dev/a89563ed-3280-4c68-8a68-02bd31854b7f`.
- `extra.eas.projectId: a89563ed-3280-4c68-8a68-02bd31854b7f`.
- No `app.config.ts` / `app.config.js` (only `app.json`).

### `.vercel/` folder / `vercel-build` hook

- No `.vercel/` folder committed at repo root or inside `mobile/`.
- No `vercel-build` script.

### GitHub Actions workflows (`.github/workflows/`)

| File | Trigger | Purpose |
|---|---|---|
| `backend-checks.yml` | PR / push to `main`,`develop` on `backend/**` | Ruff, MyPy, pytest for Django backend. |
| `mobile-checks.yml` | PR / push to `main`,`develop` on `mobile/**` | ESLint, `tsc --noEmit`, Prettier check, Jest. |
| `deploy.yml` | push to `main`, `workflow_dispatch` | Deploys backend to Heroku (`git push heroku`) and mobile web to Vercel (`vercel pull` → `vercel build --prod` → `vercel deploy --prebuilt --prod`). |
| `claude.yml` | PR events, issue/PR-review comments, issues | Claude Code auto-review bot. |

- Deploy workflow runs **only on push to `main`** — `develop` does not deploy.
- Heroku remote is `househeld-api.git` (force-pushes from `develop`'s SHA mapped to heroku `main`).
- Vercel deploy uses `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `VERCEL_TOKEN` secrets.

### EAS Updates pipe

- **No `eas update` command anywhere** in `package.json` scripts or any workflow file.
- `eas.json` defines `build` profiles only (`development`, `preview` with `channel: "preview"`, `production`). No `update` block.
- Conclusion: **EAS Update is manual today** — Bryson's dev-build device receives updates only when a developer runs `eas update --channel preview` from a local terminal. Not automated via CI. Combined with CLAUDE.md note that `runtimeVersion: "exposdk:54.0.0"` must match the installed dev-build, this is operationally fragile.

### Production URL

- README says "Infrastructure: DigitalOcean App Platform (hosting)" but `deploy.yml` actually pushes to **Heroku** (`househeld-api.git`). README is stale.
- No explicit production web URL in `README.md`, `mobile/package.json`, `vercel.json`, or `docs/DEPLOYMENT.md` (`DEPLOYMENT.md` is effectively empty / 1 line).
- Vercel project ID is injected via CI secret, not checked in.

### Two delivery channels confirmed

1. **Expo Web via Vercel** — auto on push to `main` via `deploy.yml` → static export served at Vercel.
2. **EAS Updates for native dev-builds (Bryson)** — `channel: preview`, `runtimeVersion: exposdk:54.0.0`, triggered **manually**, no CI coverage.

---

## 2. Git state & branch positioning

- **Current branch:** `develop`
- **Working tree:** 29 untracked items (SPRINT_*.md docs, root-level PDFs, `docs/plans/`, `docs/superpowers/`, `backend/static/.gitkeep`, `househeld_logo.svg`, `iossimulator.png`). Zero tracked modifications.
- **Last 5 commits on `develop`:**
  ```
  63b120e Merge origin/main into develop
  adc3c22 fix: resolve CI lint errors and configure ruff ignores for DRF patterns (#52)
  cb73015 feat: in-app feedback button → Benmore QA webhook
  e4d0255 fix(deploy): track backend/static/ source files — gitignore was excluding the whole source dir, not just /staticfiles build output. Landing page was 500ing on prod with 'Missing staticfiles manifest entry for landing/logo.png'
  5496e0f feat(compliance): web-compatible VPC flow via Stripe Checkout + session log
  ```
- **Ahead/behind:**
  - `develop` vs `origin/main`: **4 ahead, 0 behind**.
  - `origin/richards-branch` vs `origin/main`: **0 ahead, 8 behind**.
  - `origin/richards-branch` vs `origin/develop`: **0 ahead, 12 behind**.

- **Local branches** (active feature pipeline):
  - `develop` (current), `main`, `dependabot/uv/backend/django-5.2.12`
  - `feature/bf1-bryson-feedback`, `feature/cr1-icon-banks-navigation-cleanup`, `feature/cr2-pin-system-rework`, `feature/cr3-chore-system-parents`, `feature/cr4-rewards-allowance-calendar`, `feature/cr5-approval-gamification`
  - `feature/di3-tap-actions-calendar-picker`
  - `feature/m3-rewards-gamification-allowance`, `feature/sprint-m2-chores-calendar`
  - `feature/p1-quick-wins-dashboard-polish`, `feature/p2-chore-system-updates`, `feature/p3-points-rewards-allowance-polish`, `feature/p4-calendar-navigation-notifications`
  - `fix/bump-django-5.2.12`, `fix/ci-cleanup`, `fix/django-bump-gitleaks-ci`, `fix/npm-audit-undici`, `fix/on-request-chore-instances`, `fix/rename-onetime-to-onrequest`, `fix/sentry-backend-hardening`
  - `patch/cr3-audit-fixes`

- **Remote branches:** `origin/develop`, `origin/main`, `origin/richards-branch`.

- **Richards' branch (exact name: `origin/richards-branch`):**
  - Last commit: `eebb304a5cba9e581876bef19f6aae1e733b834f`, **2026-04-17 07:57:45 -0500**, subject: `feat: subscriptions backend + deploy scaffold + session polish`.
  - Sits behind both `main` (−8) and `develop` (−12). Zero commits ahead of either. It is a stale snapshot from mid-April; **no revamp work has happened on it yet.**

- **Stashes:**
  - `stash@{0}` WIP on `dependabot/uv/backend/django-5.2.12`
  - `stash@{1}` WIP on `develop`: `51b828f fix(post-m2): group chores by user, add streaks, fix StatusBar`
  - `stash@{2}` WIP on `develop`: `045c921 chore: add Argon2 password hashing and enforce 12-char minimum`

---

## 3. Home screen code map

### Exact path

`mobile/app/(app)/index.tsx` — Expo Router uses an `(app)` route group (not `(tabs)`). The grouped tabs layout is at `mobile/app/(app)/_layout.tsx`.

### Direct imports (one level deep)

| Import | Path | Role |
|---|---|---|
| React + hooks | `react` | React runtime. |
| `View, Text, ScrollView, Pressable, StyleSheet, StatusBar` | `react-native` | RN primitives + StatusBar API. |
| `useRouter, Href` | `expo-router` | Navigation. |
| `Ionicons` | `@expo/vector-icons` | Icon set for quick actions / indicators. |
| `format, subDays` | `date-fns` | "Yesterday" date math + `yyyy-MM-dd`. |
| `Colors, Typography, Spacing, BorderRadius` | `../../src/constants` | Design tokens. |
| `Card, ProgressRing` | `../../src/components/ui` | Overview card + circular progress. |
| `Avatar` | `../../src/components/ui/Avatar` | User avatar (initials fallback). |
| `ChoreCard` | `../../src/components/home/ChoreCard` | Per-chore row with status + effort dots. |
| `useProfileStore, useChoreStore, useGamificationStore, useRewardStore, useAllowanceStore` | `../../src/stores` | All data. |
| `ChoreInstancePreview, Profile` | `../../src/types` | Typescript types. |

### Store selectors used

- **`useProfileStore`**: `activeProfile`, `profiles`.
- **`useChoreStore`**: `load`, `choreInstances`, `getTodayInstances`, `getInstancesForDate`.
- **`useGamificationStore`**: `getStreaksForProfile`, `familyStreak`, `load` (as `loadGamificationData`).
- **`useRewardStore`**: `redemptions`.
- **`useAllowanceStore`**: `pendingPayments`, `load` (as `loadAllowanceData`).
- **`useNotificationStore`**: *not consumed by Home itself*, but consumed by the tab header (`_layout.tsx`) for the bell unread-dot.

### Current visual structure (top to bottom)

1. **Header** (from `(app)/_layout.tsx`, not `index.tsx`): avatar + "Hi, {name}!" + swap-horizontal icon (left) → pressable to `/profile-select`; bell icon with unread badge (right) → pressable to `/(app)/notifications`.
2. **Points row** (right-aligned): cash icon + `{pointsBalance} pts` + `(${pointsBalance/10})` dollar equivalent.
3. **Quick actions row** (2 equal Cards, side-by-side): **Settings** (+ pending-count badge if admin) and **Calendar**.
4. **Full-width "Approvals" button** (admin only), with pending count badge.
5. **Today's overview card** (primary-blue filled): `ProgressRing` (numerator/denominator) + "Today's Tasks" title + family streak badge + "X of Y complete" + caption.
6. **"Today's Chores" section** grouped per family member — collapsible header (`Pressable` with `chevron-forward`/`chevron-down`) showing avatar, name, `X/Y done`; body renders a `ChoreCard` per chore or an italic "No chores due today" empty state.
7. **"Yesterday's Recap"** collapsible card — family-streak status line (continues / broken-by), completed count, points, XP, active-streak count, motivation message, then per-chore rows with checkmark/cross icons.

### Tab-bar hide mechanism (CR2 carry-over)

`mobile/app/(app)/_layout.tsx` declares every nested (non-tab) sub-route as a `Tabs.Screen` with `options={{ href: null, tabBarStyle: { display: 'none' } }}`. This list currently covers: `calendar/index`, `notifications`, `chores/[id]`, `chores/daily-overview`, `chores/request`, `calendar/chart`, `rewards/[id]`, `rewards/history`, `profile/badges`, `profile/streaks`, `profile/leaderboard`, `profile/tutorials`. The mechanism is alive and must be preserved when adding new sub-routes under the redesigned Home (e.g., the new "Add chore" flow, if it goes to a sub-route).

---

## 4. Design system audit

### Tokens live in `mobile/src/constants/`

Files: `colors.ts`, `typography.ts`, `spacing.ts`, `borderRadius.ts`, `shadows.ts`, `choreIcons.ts`, `rewardIcons.ts`, `rewardTemplates.ts`, barrel at `index.ts`.

### `Colors` (verbatim, `colors.ts`)

```
primary: '#2563EB'          primaryLight: '#6b95f1'     primaryDark: '#0e3b9c'
secondary: '#ebad25'        accent: '#eb2563'
success: '#22c55e'          warning: '#f59e0b'          error: '#ef4444'   info: '#3b82f6'
background: '#F8FAFC'       surface: '#FFFFFF'          surfaceSecondary: '#F1F5F9'
border: '#E2E8F0'
textPrimary: '#0F172A'      textSecondary: '#64748B'    textTertiary: '#94A3B8'
white: '#FFFFFF'            black: '#000000'
whiteHigh/Med/Low, glassBg*, glassBorder*, glassOverlay                   — transparency helpers
badgeCommon/Uncommon/Rare/Epic/Elite/Legendary/Mythic/Ultimate            — rarity palette
successLight/errorLight/warningLight/infoLight                            — semantic bg tints
```

### `Typography` (verbatim, `typography.ts`)

```
fontFamily: { regular:'Inter_400Regular', medium:'Inter_500Medium',
              semiBold:'Inter_600SemiBold', bold:'Inter_700Bold' }
h1        28/36 Bold            h2       24/32 SemiBold
h3        20/28 SemiBold        h4       18/24 SemiBold
bodyLarge 16/24 Regular         body     14/20 Regular
bodySmall 12/16 Regular         caption  11/14 Medium
button    16/20 SemiBold        buttonSmall 14/18 Medium
```

Loaded via `@expo-google-fonts/inter` (dependency confirmed in `package.json`).

### `Spacing`

```
xs: 8, sm: 12, md: 20, lg: 32, xl: 48
```

### `BorderRadius`

```
sm: 6, md: 12, lg: 16, full: 24, circle: 999
```

### Styling approach

RN `StyleSheet` exclusively. No NativeWind / Unistyles / Restyle. Representative snippet (`app/(app)/index.tsx`):

```tsx
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  overviewCard: { backgroundColor: Colors.primary, borderRadius: BorderRadius.lg },
  overviewTitle: { ...Typography.h3, color: Colors.white },
});
```

Typography is spread as style object (`{...Typography.h3}`) — there is **no `<Typography>` or `<Text>` wrapper component**; raw `<Text>` tags + inline token spreads are used everywhere.

### UI primitives in `mobile/src/components/ui/`

Confirmed exports from `ui/index.ts`: `Button`, `TextInput`, `Card`, `Avatar`, `Badge`, `IconButton`, `ProgressRing`, `Modal`, `EmptyState`, `PinInput`, `Toast`, `PointStepper`, `DateWheelPicker`, `CalendarDatePicker`, `EmojiPicker`.

**Gap for the revamp:** no `Chip`, no `ProgressBar` (only `ProgressRing`), no `DateStrip` / `WeekStrip`, no `EmojiIcon`, no `<Text>` / `<Typography>` wrapper, no dedicated circular quick-action button primitive. `Avatar` is limited (`xs | sm | md | lg`; no `xl` or custom dimension prop).

### Icon system

- `Ionicons` from `@expo/vector-icons` is the primary icon source used across the Home screen + tabs.
- Per CR1, emoji icon bank exists: `mobile/src/constants/choreIcons.ts` exports `CHORE_ICON_CATEGORIES: IconCategory[]` with named groups (`Common Tasks`, `Household`, …) and `emojis: string[]`. Used for chore icons (rendered as raw `<Text>` emoji in `ChoreCard`).
- Also present: `rewardIcons.ts`, `rewardTemplates.ts`.
- No Lucide.

### Typography component

None. Raw `<Text>` tags are styled inline with `{...Typography.h3}` spreads.

### Design-system doc / Storybook

None. No `.storybook/`, no `design-system/` folder, no component gallery screen.

---

## 5. Data shape verification

Filled by reading the actual stores. "Flag" column is set when the shape is insufficient for the target design.

| Design element | Data needed | Already exposed? | Store · selector / field | Flag |
|---|---|---|---|---|
| "Hi, {name}" + avatar | display name + avatar | **Y** | `useProfileStore` → `activeProfile.name`, `activeProfile.avatarUrl`, `activeProfile.avatarColor` | — |
| Date ("Saturday, April 19") | today, formatted | **Y** (derived) | Computed inline with `date-fns#format(new Date(), '…')`; not stored | — |
| Streak count (🔥 4) | current streak for active profile | **Partial** | `useGamificationStore` → `familyStreak.currentStreak` (whole-family) and `getStreaksForProfile(profileId)` returning `ChoreStreak[]` (per-chore). **There is no "user's overall daily streak" aggregate selector** — only per-chore streaks and a family streak. The current Home shows `familyStreak.currentStreak` as the top-right badge, which matches Richard's design if "family streak" is the intent. If the design means per-user streak, that selector does not exist. | **FLAG** — clarify: family vs per-user streak semantic. |
| Notification dot | unread > 0 | **Y** | `useNotificationStore` → `unreadCount` (consumed in `_layout.tsx` header) | — |
| "2/6 chores today" | completed-today / total-today for active profile | **Y** (derived) | `useChoreStore.getTodayInstances(profileId?)` — accepts optional `profileId` filter. Home currently passes no arg (all users). For the per-user pill shown in the mock, call `getTodayInstances(activeProfile.id)` and filter `status === 'approved'`. | — |
| "+15 pts · $0.75" | points + allowance earned today (active profile) | **Partial** | `activeProfile.pointsBalance` is the **total** balance, not *today's earnings*. To compute today's earned points, sum `rewardPoints` on today's instances where `status === 'approved'`. **No "pointsEarnedToday" selector exists.** For the "$0.75" literal: it is shown today as `pointsBalance / 10` (see `index.tsx:140`) — NOT a real allowance lookup. If the new pill means "today's allowance in $", this requires either the points→$ conversion constant surfaced properly or a new allowance-today selector. | **FLAG** — no today-earnings selector; the current $-equivalent is a hard-coded ratio. |
| Approvals quick-action badge (3) | pending approvals count (parent view) | **Y** (composed) | Home composes it inline from three stores: `choreInstances.filter(status==='awaiting_approval').length` + `redemptions.filter(status==='pending').length` + `allowanceStore.pendingPayments.length`. **There is no dedicated `useApprovalStore` and no single `pendingApprovalCount` selector** — it's a 3-way sum on-screen. | **FLAG** — consider a lifted/aggregated selector (or a memoized hook) before the redesign duplicates the logic in a new quick-action component. |
| Week-strip dates | today ±3 / start-of-week anchored | **N** (derivable) | `date-fns` is available. No existing `DateStrip` component, no selector exposes "days with chores this week" status. | **FLAG** — need a new `WeekStrip` primitive + possibly a `getDaysWithChoresForRange` selector if dots/markers on the strip are wanted. |
| Per-member today groups | family members w/ today's chores nested | **Y** (derived on-screen) | Home builds `choresByProfile` via `useMemo` over `getTodayInstances()`. Iterates `profiles` from `useProfileStore`. No store-level selector for grouped-by-profile shape. | — (but consider lifting to a selector for testability) |
| Per-member "N of M done, +X pts" | per-member today aggregate | **Partial** | "N of M done" is derived inline (`userCompleted / userChores.length`). "+X pts" **is not currently rendered** per member; would need a sum of `rewardPoints` where `status === 'approved'` for that member today. | **FLAG** — per-member "+X pts today" not currently computed. |
| Chore row: icon, title, time, location, points | chore fields | **Y** | `ChoreInstance` fields: `icon` (emoji string), `choreName`, `dueTime` (string `"HH:mm"`), `room` (string), `rewardPoints` (number), plus `effortLevel`, `currentStreak`, `status`. Current `ChoreCard` shows: icon + name + 3 effort dots + `Badge{room}` + streak + status badge + avatar. It does **not** show `dueTime` as `"7:30 AM · Bathroom"` subtitle — that composition is new presentation over existing data. | — (presentation change only) |

`ChoreInstance` full shape (`src/types/index.ts:193`): `id, choreId, choreName, choreDescription, icon?, effortLevel, rewardPoints, requiresPhoto, requiresApproval, assignedTo, dueDate, dueTime, status, room, category, checklist, checklistCompleted, photos, rejectionFeedback, xpAwarded, completedAt, approvedAt, currentStreak, perInstanceRewardPoints, requestedBy`.

`ChoreInstancePreview` (the lighter shape Home passes to `ChoreCard`): `id, name, icon?, effortLevel, room, status, assignedTo, dueTime, rewardPoints, currentStreak?`.

---

## 6. Asset & icon inventory

### Avatars

- `Profile.avatarUrl: string | null` (remote URL when set — backend uses Cloudinary per README) with `avatarColor` fallback for the initials variant.
- No local avatar PNGs in `mobile/assets/images/`.
- `Avatar` component (`src/components/ui/Avatar.tsx`) renders either `<Image source={{uri: imageUrl}}>` or a colored initials circle (`hsl(hash,55%,50%)`), sized via `xs|sm|md|lg` → `26|40|56|80` px.

### Chore icons

- Emoji bank introduced in CR1: `mobile/src/constants/choreIcons.ts` → `CHORE_ICON_CATEGORIES: IconCategory[]`.
- Sample entries (first category `"Common Tasks"`): `📋`, `✅`, `🎯`, `⭐`, `🏆`, `💪`, `🚀`, `📌`, `📝`, `✨`, …
- Additional categories include `Household` (`🏠`, `🧹`, `🧽`, `🧺`, `🚿`, `🛏️`, …) and others (not enumerated here).
- Rendered as raw `<Text>` with `fontSize: 20` in `ChoreCard` — no `<EmojiIcon>` wrapper.

### Brand logo / household mark

- In `mobile/assets/images/`: `adaptive-icon.png`, `favicon.png`, `househeld-logo-white.png`, `househeld-logo.png`, `icon.png`, `notification-icon.png`, `splash.png`.
- Root `househeld_logo.svg` (**untracked** — not in git) is the SVG mark.

### Soft / rounded illustrations matching the new mood

- None. No illustration library (no `assets/illustrations/`, no Lottie, no SVG component set). The new visual mood will need new art or a licensed set.

---

## 7. Risks & open questions

1. **EAS Update pipeline is manual.** No CI automation for `eas update --channel preview`. If the UI revamp lands on `develop`, Bryson's device won't see it until a developer runs `eas update` locally. Worth deciding whether a simple CI job should publish to `preview` on every merge to `develop`. Separately, `runtimeVersion: "exposdk:54.0.0"` is a hardcoded string — if any dependency bump forces a new dev build, the string must be kicked manually.

2. **No single approvals selector.** The Approvals badge count is assembled on-screen from three different stores (`choreStore.choreInstances`, `rewardStore.redemptions`, `allowanceStore.pendingPayments`). The new quick-action grid will duplicate this logic in the redesigned Home. Recommended to lift into a selector (e.g., `useTotalPendingApprovals()`) before UR-1 — one place to test, one place to subscribe.

3. **Points-earned-today vs points-balance is conflated.** Today's Home shows `pointsBalance` (total) and a hard-coded `/10` dollar equivalent. Richard's design shows "+15 pts · $0.75" which reads as *earned today*. No selector exposes today's earnings. Either (a) compute by summing approved-today `rewardPoints` client-side, or (b) add a store selector — but do NOT silently repurpose `pointsBalance` as "today's points". Flag this to Leo before implementing.

4. **"Streak" is ambiguous.** Three streak concepts coexist: per-chore `currentStreak`, per-profile `ChoreStreak[]` (via `getStreaksForProfile`), and family-wide `familyStreak.currentStreak`. The 🔥-with-number badge in the mock needs a spec from Richard/Leo: *whose* streak is this?

5. **Vercel web ≠ native parity.** Metro static web export means anything that relies on `Pressable`'s haptic integration, `expo-haptics`, `react-native-reanimated` worklets, gesture-handler drag, or `react-native-screens` stack animations may degrade or no-op on web. The redesign's collapsible groups + horizontal date strip should be sanity-checked on web during UR-1 rather than after.

6. **SafeArea / Header ownership is in the layout, not the screen.** "Hi, {name}" greeting, bell, and swap-profile chevron all live in `(app)/_layout.tsx`'s `headerTitle` / `headerRight`. The new design puts the greeting + streak + bell + settings gear inside the Home hero itself. That either means ripping the header out of the tabs layout for Home only (`headerShown: false`) or restructuring. Decide early — this cascades into SafeArea handling at the top of the Home screen.

7. **`richards-branch` is stale.** It is 8 commits behind `main`, 12 behind `develop`, and contains the mid-April subscription scaffold — **no revamp code**. The revamp should branch off fresh from `develop`, not from `richards-branch`.

8. **Two stashes reference prior Home work (`group chores by user, add streaks, fix StatusBar`).** Those changes are already merged into `develop` (`choresByProfile` grouping + family streak live on screen today). The stash is likely obsolete; worth Leo confirming before a cleanup.

9. **Tab bar hiding uses a per-route whitelist.** Every new sub-route created for the revamp (e.g., `/home/add-chore`, `/home/day-detail/[date]`) must be registered in `(app)/_layout.tsx` with `href: null` + `tabBarStyle: { display: 'none' }` or the tab bar leaks into nested screens. Easy to forget.

---

## 8. Recommended sprint breakdown (draft — for Leo's review, not a decision)

### UR-1 — Home screen revamp

- Add missing primitives: `Chip`, `WeekStrip` (horizontal 7-day picker), `QuickActionCircle` (circular icon button with optional count badge), `ProgressBar`, `EmojiIcon` wrapper, `<Text>` / typography wrapper. Land in `src/components/ui/`.
- Lift today's aggregates into selectors: `useTodayStats(profileId)` → `{ completed, total, pointsEarnedToday }`; `useTotalPendingApprovals()` → combined pending count across chores/rewards/allowance.
- Decide streak semantic (family vs per-profile) with Richard/Leo and wire the hero-row 🔥 badge to the chosen source.
- Move greeting / bell / settings out of `(app)/_layout.tsx` header for the Home tab only (`headerShown: false` on `index`), reconstruct inside the screen with SafeArea.
- Rebuild Home composition top-to-bottom per Richard's mock: hero row → daily summary pill → 4-button quick-action grid → week strip → grouped-by-member collapsible "Today's chores".
- Parity pass on Vercel web (no gesture / haptic regressions), and on a current native dev build.

### UR-2 — My Chores (second most valuable)

Rationale: the new Home is read-heavy; the next screen users reach from Home quick-actions is "My Chores" via the tab bar, and its current list shape will visually clash with the redesigned Home. Rewards and Profile are more self-contained and can follow once the component library exists.

- Port the new primitives (`Chip`, `WeekStrip`, `EmojiIcon`, typography wrapper).
- Rebuild the list using the same per-member-or-per-day grouping language introduced in UR-1.
- Extend `getTodayInstances` into `getInstancesForDateRange` UI usage — week / month filters.
- Audit filter/sort controls; replace the current tab-triad (`today | upcoming | completed`) with the new visual style.
- Confirm tap-actions (CR3 / DI3 flow) still resolve to the existing `/chores/[id]` screen.
