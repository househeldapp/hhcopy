# Sprint M1: Auth + Profiles + Home — Design

**Date:** 2026-02-24
**Sprint:** M1 (Phase 1, Sprint 1 of 4)
**Scope:** Splash, auth flow, household setup, profile creation/selection, home dashboard, notification center, admin PIN gate

## Decisions

- **Expo 52** — upgrade from SDK 51
- **Logo as PNG** — convert existing SVG to PNG, no SVG transformer needed
- **Route groups:** `(auth)`, `(app)`, `(admin)` — restructure from current `(tabs)`
- **All mock data** — no API calls, stores populated from `src/mocks/`
- **Zustand** for state management (auth, profiles, notifications)
- **Inter font** via `@expo-google-fonts/inter`

## Architecture

### Route Structure
```
app/
├── _layout.tsx              # Root: font loading, auth check, splash
├── index.tsx                # Router: authed → profile-select, else → (auth)
├── profile-select.tsx       # Netflix-style profile grid
│
├── (auth)/                  # Unauthenticated stack
│   ├── _layout.tsx
│   ├── login.tsx
│   ├── register.tsx
│   ├── setup-household.tsx
│   └── create-profile.tsx
│
├── (app)/                   # Authenticated + profile selected
│   ├── _layout.tsx          # Bottom tabs + header
│   ├── index.tsx            # Home dashboard
│   ├── chores/index.tsx     # Placeholder M2
│   ├── rewards/index.tsx    # Placeholder M3
│   ├── profile/index.tsx    # Placeholder M3
│   └── notifications.tsx    # Notification center
│
└── (admin)/                 # PIN-gated admin
    ├── _layout.tsx          # PIN gate modal
    ├── index.tsx            # Admin settings home
    └── placeholder.tsx      # Generic placeholder for future sections
```

### State Management (Zustand)
- **authStore:** isAuthenticated, mockToken, loading, login/register/logout/checkAuth
- **profileStore:** profiles[], activeProfile, household, add/update/delete/setActive
- **notificationStore:** notifications[], unreadCount, markAsRead/markAllRead

### Design System (`src/constants/`)
- colors.ts, typography.ts, spacing.ts, borderRadius.ts, shadows.ts
- All from SPRINT_M1_EXECUTION.md Section 1

### Reusable Components (`src/components/ui/`)
Button, TextInput, Card, Avatar, Badge, IconButton, ProgressRing, Modal, EmptyState, PinInput, NotificationItem, ChoreCard, ActivityItem, ProfileAvatar, Toast

### Mock Data (`src/mocks/`)
- profiles.ts — household + 4 profiles (2 parents, 2 children, 1 under 13)
- choresPreview.ts — 4 chore instances in different statuses
- notifications.ts — 12+ notifications covering all types
- recentActivity.ts — 5 recent activity items

## Data Flow

```
App opens → authStore.checkStoredAuth()
  → not authenticated → (auth)/login
    → login/register → setup-household → create-profile → profile-select
  → authenticated → profile-select
    → tap profile → setActiveProfile → notification prompt (once per profile) → (app)/home

Admin access:
  settings gear → (admin)/_layout PIN gate → correct PIN → admin home
```

## Screens (12 total)

1. Splash/Loading — logo + activity indicator while checking auth
2. Login — email + password, mock accepts any valid input
3. Register — email + password (12 char min, strength indicator) + confirm
4. Household Setup — name + master PIN (4-6 digits with dot indicators)
5. Profile Creation — name, avatar picker, DOB, role, COPPA consent for under-13
6. Profile Selection — Netflix-style 2-col grid, tap animation
7. Push Notification Prompt — modal, mock only, shown once per profile
8. Home Dashboard — greeting, overview card, chore list, quick actions, activity feed
9. Notification Center — grouped by time, mark as read, 12+ items
10. Tab Layout — Home, My Chores (placeholder), Rewards (placeholder), Profile (placeholder)
11. Admin PIN Gate — modal with numeric keypad, validates "1234"
12. Admin Settings Home — grid of section cards, most link to placeholders

## Source Reference

Full specifications in `SPRINT_M1_EXECUTION.md`.
