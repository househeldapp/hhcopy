# AU-1 Production Reality Audit Checklist

**Target environment:** `https://househeld-web.vercel.app` (Vercel build) → `https://househeld-api-benmore-5d053c039ffc.herokuapp.com` (Heroku backend, `main` tip).

**Demo creds:** `bryson@demo.household` / `demoPassword123`. Master PIN: `1234`. Per-profile PINs: Mom `5678`, Dad `2345`, Emma `1111`. Jack + Lily have no PIN.

**Pre-flight before each session:** clear localStorage on the Vercel domain (DevTools → Application → Local Storage → Clear All) to avoid the stale-admin-token / CORS preflight issue logged as **Bug #5** in the current AU-1 fix queue. After the AU-1 backend CORS fix lands, this step is no longer needed.

**Marking key:**

| Symbol | Meaning |
|---|---|
| ☐ | Not yet tested |
| ✓ | Works as described |
| ⚠ | Partial — note the gap inline |
| ✗ | Broken — note the failure mode inline |
| N/T | Not testable in current environment (e.g., needs native build) |

Bugs already on the AU-1 fix queue (won't re-add): (1) Onboarding gate fires for households with kids, (2) PIN entry rejects correct per-profile PINs (frontend cleartext compare against empty field), (3) `seed_demo` doesn't create entitled `HouseholdSubscription`, (4) DEPLOY.md missing manual subtree-push procedure, (5) CORS_ALLOW_HEADERS missing `x-admin-token`.

---

## Foundation — M1 (Auth + Profiles + Home)

| Sprint | Item | Description | Test Steps | Expected | Status |
|---|---|---|---|---|---|
| M1 | App boot | Initial load on the Vercel build | Hard refresh `househeld-web.vercel.app` in an Incognito tab | Splash with logo, then auth screen within a few seconds (no blank/error page) | ✓ impl: `mobile/app/_layout.tsx` (Sentry init + SplashScreen + font load), `mobile/app/index.tsx` (Redirect via `nextRouteAfterAuth`) |
| M1 | Email/password register | New-account flow placeholder | Tap "Sign up" → fill email + password + confirm → tap submit | Routes forward through household setup (currently mock path) | ✓ impl: `mobile/app/(auth)/register.tsx` (form + checkEmailAvailability), `backend/apps/users/views.py` RegisterView. Routes to `/(auth)/setup-household` |
| M1 | Email/password login | Existing-account flow | Sign in with `bryson@demo.household` / `demoPassword123` | Routes to `/profile-select` (NOT onboarding — see queued bug #1) | ✓ impl: `mobile/app/(auth)/login.tsx:139` + backend LoginView. Routes via `nextRouteAfterAuth` gate (`mobile/src/utils/onboardingGate.ts:43`). Bug #1 root cause: `seed_demo` doesn't stamp `Household.onboarding_completed_at`, so the gate's "has children + not completed" branch routes to `/(onboarding)/chores`. Gate logic itself is correct |
| M1 | Profile-select grid | Netflix-style household member picker | After login, observe grid | 5 profiles visible: Mom, Dad (admin) + Emma, Jack, Lily (member). PIN-set profiles show lock icon | ✓ impl: `mobile/app/profile-select.tsx` (grid rendered from `useProfileStore.profiles`, lock icon driven by `profile.hasPinSet`) |
| M1 | Home dashboard | Default route after profile entry | Tap Mom → enter PIN `5678` → home loads | Header "Hi, Mom", today's chores section, family streak, quick-action grid | ✓ impl: `mobile/app/(app)/index.tsx` (TabHeader greeting + todayStats + WeekStrip + QuickActionCircle grid). Family streak via `useGamificationStore.familyStreak` rendered in TabHeader |
| M1 | Bottom tab navigation | 5-tab tab bar (Home / My Chores / Rewards / Profile / Admin) | Switch each tab from any profile | Each tab loads its root screen. Admin tab hidden on member profiles | ⚠ Spec drift: 5 tabs are Home / My Chores / Rewards / Profile / **Notifications**, not Admin. Admin is reached via the settings icon in TabHeader (`mobile/src/components/ui/TabHeader.tsx:24` → `router.push((isAdmin ? '/(admin)' : '/(app)/profile'))`). Tabs declared in `mobile/app/(app)/_layout.tsx:19-76` |
| M1 | Admin PIN gate | PIN modal on Admin tab tap | As member profile, tap Admin tab | Admin tab not visible. As admin profile, tap Admin → routes to `/(admin)` without re-PIN (admin owner of household is trusted within session) | ⚠ Behavioural drift: settings icon routes admins to `/(admin)`, and `mobile/app/(admin)/_layout.tsx:60-94` ALWAYS shows a master-PIN gate (not skipped for owner). Member profiles get `/(app)/profile` via the same icon. Spec says no re-PIN for the owner; code re-PINs every time |
| M1 | Admin home grid | 8-card settings index | Inside `/(admin)`, observe layout | Cards for Chores, Rewards, Allowance, Approvals, Profiles, Requests, Subscription, Notifications. All cards navigate on tap | ⚠ Spec drift: ships **10 cards** (`mobile/app/(admin)/index.tsx:28-39`): Manage Profiles, Manage Chores, Assign Chores, Requests, Manage Rewards, Points & Allowance, Approvals, Send Notification, Notification Settings, Subscription. Additive over spec |
| M1 | Notification center | Bell icon in home header | Tap bell from any profile | List of notifications grouped by Today/Yesterday/Earlier; unread dots visible on new items | ✓ impl: `mobile/app/(app)/notifications.tsx:25-47` `groupNotificationsByTime` + bell entry from TabHeader. Unread dots in NotificationItem |

## Chores — M2 + DI-1/2/3 + BF1 + δ-1

| Sprint | Item | Description | Test Steps | Expected | Status |
|---|---|---|---|---|---|
| M2 | My Chores tab (kid) | Personal assigned chores list | As Emma, tap My Chores | Today / Upcoming / Completed sub-tabs. Today shows Emma's assigned chores | ✓ impl: `mobile/app/(app)/chores/index.tsx:25-27` (SegmentedToggle options), :143-144 (profileFilter = active profile), :168-178 (3 store selectors getTodayInstances / getUpcomingInstances / getCompletedInstances) |
| M2 | Chore detail | Full info screen | Tap a chore card from My Chores | Detail shows name, icon, effort dots, points, schedule, due date, assignee. Status banner color matches state (overdue/incomplete/awaiting/approved/rejected) | ✓ impl: `mobile/app/(app)/chores/[id].tsx:70-101` `BannerConfig` + `getBannerConfig`; covers upcoming/incomplete/overdue/awaiting_approval/approved/rejected with distinct colors |
| M2 | Mark complete (simple) | Single-tap completion when no checklist/photo | As Emma, find a chore with no checklist → tap "Mark Complete" | Status changes immediately. If chore requires approval, becomes "awaiting_approval"; else "approved" | ✓ impl: `mobile/app/(app)/chores/[id].tsx:232-256` `handleMarkComplete` — when `!isComplex`, calls store action directly. Status flip handled backend-side in chores/views.py:completeInstance |
| M2 | Mark complete (complex) | Checklist + photo flow | Find a chore with checklist → tap "Mark Complete" | Modal opens: tick checklist items, capture photo, then Submit. Submit blocked until all items checked | ✓ impl: same file, `completionModalVisible` state + `isComplex = hasChecklist \|\| requiresPhoto` + `canComplete` guard (line 220-225 requires all checklist items + photo before Submit enables) |
| M2 | Admin chore creation | Form with name + icon + effort + points + schedule + assign | Admin → Chores → Add | Form opens. Suggested-chore picker pre-fills name/icon. Save creates chore + instances for next 14 days | ✓ impl: `mobile/app/(admin)/chores/create.tsx` (full form), `backend/apps/chores/views.py:95-102` calls `generate_instances_for_chore(start=today, end=today+14d)` after create |
| M2 | Calendar month view | Per-day chore dots | Tap Home quick-action Calendar | Month grid with colored dots per assignee. Tap a day → that day's chores listed | ✓ impl: `mobile/app/(app)/calendar/index.tsx:123` renders `<CalendarMonth />`; `src/components/calendar/DayDetailPanel.tsx` shows day's chores |
| M2 | Admin chart view | Forecast Gantt | Admin → Calendar → Chart toggle | Rows = users, columns = dates, chore bars span their windows | ✓ impl: `mobile/app/(app)/calendar/chart.tsx:61` renders `<ChoreChart />` from `src/components/calendar/` |
| DI-1 | "Request Chore" feature removed | Kid-facing Request Chore should NOT exist | Look at home dashboard quick actions as a kid | No "Request Chore" button. (Note: β-1's chore-request notification routes still exist for parent-initiated requests) | ✓ impl: `mobile/app/(app)/index.tsx` quick-action grid (lines 156-200) — admin gets Add chore / Approvals / Calendar / Requests; member gets Calendar / Rewards only. No Request Chore button on either path |
| δ-1 #8 | On-Request label fix | Type-filter tab on Admin Chores | Admin → Chores → second filter row | Third option labeled "On-Request" (not "One-Time") | ✓ impl: `mobile/app/(admin)/chores/index.tsx:30,62,111` — TypeTab union value `'on_request'` + filter branch + label "On-Request" all consistent |
| DI-1 | Parent-only "My Chores" scope | Admins see their own chores only | As Mom, tap My Chores | Lists only Mom's assigned chores, not the whole household | ✓ impl: `mobile/app/(app)/chores/index.tsx:144` `profileFilter = activeProfile?.id`; the 3 list selectors scope to this profile id regardless of role |
| DI-2 | Monthly day-of-month picker | 28-day grid for monthly chores | Admin chore create → schedule type "Recurring" → pattern "Monthly" | 28-day grid renders. Multi-select supported. No "1st Monday" ordinal picker for default monthly | ✓ impl: `src/components/chores/RecurrenceConfig.tsx:243-273` renders 28-day grid via `monthlyDays.includes(day)` with multi-select toggle. Friendly suffix display ("1st of every month" / "2 days a month") |
| DI-2 | Custom rule chaining | "Custom" recurrence pattern | Same form → pattern "Custom" | Can add multiple ordinal + day-of-week rules (e.g., "1st Mon" + "3rd Fri") | ✓ impl: same file, `monthlyRules` state + `addRule` (line 102) / `removeRule` (line 106) — only when pattern == "custom" |
| DI-3 | Assign-page action sheet | Tap chore dot on assign view | Admin → Chores → Assign → tap a date dot | Action sheet shows View Details / Mark Complete or Mark Incomplete depending on status | ⚠ Spec drift: action sheet behaviour exists in `src/components/calendar/DayDetailPanel.tsx:107-147` (Calendar's day-detail panel), NOT on the Assign screen. Functional equivalent (tap chore in a day → action sheet with View/Complete/MarkIncomplete) just on a different surface. `mobile/app/(admin)/chores/assign.tsx` is the on-request-chore parent-request flow, not the DI-3 tap-dot surface |
| δ-1 #12 | "Name & Description" section header | Section title on chore create + edit | Admin → Chores → Add | First section reads "Name & Description" (not "Basic Info"). Same on edit | ✓ impl: `mobile/app/(admin)/chores/create.tsx:411` + `mobile/app/(admin)/chores/edit/[id].tsx:421` both render `<Text style={styles.sectionTitle}>Name & Description</Text>` |
| BF1 | Effort decoupled from points | Selecting effort doesn't auto-set points | Admin → Chores → Add → tap "Hard" effort | Points field stays at 0. User must manually set | ✓ impl: `mobile/app/(admin)/chores/create.tsx:211` effort-row `onPress={level => setEffortLevel(level)}` only — no `setRewardPoints` call. Template selection at :201-202 DOES set both effort + points, but all templates ship `suggestedPoints: 0` so the effective behaviour is "start at 0 in all paths" |
| BF1 | Suggested chore icons populate | Default emoji per template | Admin → Chores → Add → "Start from suggestion" → pick "Brush Teeth" | Name + icon both auto-fill (🪥 or similar). Effort/points still manual | ✓ impl: `mobile/src/mocks/choreTemplates.ts` — every template object has an `icon` emoji field; `src/components/chores/SuggestionPicker.tsx:38` returns `icon: template.icon` to the form's `handleSuggestionSelect` which calls both `setName` and `setIcon` |

## Rewards — M3 + P3 + CR4 + δ-1 + γ

| Sprint | Item | Description | Test Steps | Expected | Status |
|---|---|---|---|---|---|
| M3 | Reward shop | Browse with point cost + balance | As Emma, tap Rewards tab | Cards show point cost, points-balance pill at top. Affordable rewards visually distinct from unaffordable | ✓ impl: `mobile/app/(app)/rewards/index.tsx:53` balance from `activeProfile.pointsBalance`, :80 balance pill ("X pts available"), :141-150 `canAfford` + `deficit` + `dim` flags, :200 error-color rendering on cards that aren't affordable |
| M3 | Reward redemption flow | Purchase a reward | Emma → tap a reward she can afford → Redeem | If scheduling required: date+time picker. If approval required: status goes Pending. Points deducted | ✓ impl: `mobile/app/(app)/rewards/[id].tsx:27` step state machine ('details' → 'schedule' → 'confirm' → 'done'), :62-65 routes through schedule step only when `reward.requiresScheduling`, :73-83 calls store `redeemReward` then advances. Backend `RedemptionViewSet.create` (backend/apps/rewards/views.py:78) deducts points atomically via F-expression |
| M3 | Redemption history | Past redemptions | Tap History toggle (or button) on Rewards | List of past redemptions, status badges (Approved/Denied/Fulfilled) | ✓ impl: `mobile/app/(app)/rewards/history.tsx` — calls `useRewardStore.getRedemptionsForProfile()` and renders `RedemptionCard` for each |
| M3 | Admin reward creation | Form: name, icon, point cost, limits, scheduling, approval | Admin → Rewards → Add | Form opens. Test save with each toggle combination | ✓ impl: `mobile/app/(admin)/rewards/create.tsx` — full form with name, icon (emoji picker), pointCost, limitType+limitPeriod+limitCount, requiresScheduling, requiresApproval, per-user pricing toggle. Backend `RewardViewSet.create` |
| CR4 | Reward per-user pricing | Per-assignee point cost | Admin → Rewards → Add → toggle "All Users" OFF | Select members → each gets own PointStepper. Save fails if any selected user has 0 price | ✓ impl: same file, :73 `perUserPrices: Record<string, number>` state, :144-153 save-side validation: `if (zeroPriceIds.length > 0) → alert "Set a point cost for each selected member"`. UI per-row PointStepper at :316-321 |
| CR4 | Reward assignment | Restrict reward to specific users | Same form, members selected | The reward only appears in the assigned users' shops | ✓ impl: `assignedUsers = allUsers ? [] : selectedUserIds` written through to backend; store `getSortedFilteredRewards` filters by `reward.assignedUsers.includes(activeProfileId)` on the shop side |
| CR4 | Reward reset day | Weekly/monthly limit reset configurability | Admin → Rewards → Add → limit period "Weekly" | Reset-day picker appears (Mon/Tue/.../Sun) | ✓ impl: same file, :403 weeklyResetDay picker rendered when period is weekly, :431 monthlyResetDay picker for monthly. State held on `useRewardStore` (household-wide, not per-reward) |
| δ-1 #13 | Per-user price default | Newly-selected user inherits the "All Users" point cost | Same form, set All Users price to 75 → toggle off → select Emma | Emma's price stepper shows 75 (not 0 or 50) | ✓ impl: same file, :89-95 `toggleUserSelected` initialises `perUserPrices[userId] = pointCost` on first selection (was 0 in pre-δ-1 code) |
| δ-1 #14 | "Start from suggestion" label | Suggestion button text matches chore picker | Admin → Rewards → Add → look at suggestion trigger | Button reads "Start from suggestion" (not "Suggested Rewards") | ✓ impl: `mobile/src/components/rewards/RewardSuggestionPicker.tsx:52` literal text "Start from suggestion" |
| δ-1 #15 | Reward schedule date placeholder | Date field blank by default | As Emma, redeem a reward that requires scheduling | Date picker shows "Select Date" placeholder; Continue disabled until user picks a real date | ✓ impl: `mobile/app/(app)/rewards/[id].tsx:35` `selectedDate: Date \| null = null`, :191 `placeholder="Select Date"` to CalendarDatePicker; Continue's `disabled={!scheduledDate}` keeps button locked until real selection lands |
| γ | Per-user price validation | Red border on rows with price 0 | Admin → Rewards → Add → toggle off "All Users" → select Emma → set price to 0 → tap Save | Red border around Emma's PointStepper + alert: "Set a point cost for each selected member" | ✓ impl: same create.tsx, :72 `attemptedSave` state flips on first failed save, :311-313 row wrapper gets `styles.memberPriceStepperInvalid` (red border) when `attemptedSave && perUserPrices[member.id] <= 0`, :751 style def |

## Gamification — M3 + CR3 + CR5

| Sprint | Item | Description | Test Steps | Expected | Status |
|---|---|---|---|---|---|
| M3 | Profile stats | XP/level overview | Tap Profile tab | XP bar with level number, links to Badges / Streaks / Leaderboard | ✓ impl: `mobile/app/(app)/profile/index.tsx:108-109` totalXp + levelInfo, :159 `<LevelProgress />` component. NAV_ITEMS (:22-47) include Badge Collection, Streak Tracking, Leaderboard, Tutorial Settings nav rows |
| M3 | Badge collection | 8-tier badges per chore | Profile → Badges | Per-chore tier grid; unlocked badges colored, locked ones grey with "X needed" copy | ✓ impl: `mobile/src/mocks/gamification.ts:8-17` `BADGE_TIERS` array literally has 8 entries (Common→Ultimate, thresholds 1/10/25/50/100/150/200/300). `app/(app)/profile/badges.tsx:92` iterates all 8 with `isUnlocked` flag per chore |
| M3 | Streak indicators | Per-chore flame + count | Look at any chore card with streak > 0 | Flame emoji + integer (e.g., "🔥 7"), not "7 days" | ✓ impl: `src/components/ui/TabHeader.tsx:53` `${n} 🔥` chip; `src/components/gamification/StreakCard.tsx:24` `🔥 ${n}` text. Format matches P1's "7 days" → "🔥 7" rework |
| M3 | Leaderboard | Family rankings | Profile → Leaderboard | Ranked list of all profiles. Mom + Dad appear alongside Emma/Jack/Lily (CR3 — parents on leaderboard) | ✓ impl: `mobile/src/stores/gamificationStore.ts:120-122` `getLeaderboard` returns ALL profiles in household with no role filter. `app/(app)/profile/leaderboard.tsx` renders that list ordered by metric |
| CR5 | Leaderboard period filter | This Week / This Month / All Time | Leaderboard → toggle period | Rankings update for selected window | ✓ impl: `app/(app)/profile/leaderboard.tsx:40-69` `leaderboardSort` + `leaderboardPeriod` state on gamificationStore, two SegmentedToggles bind to them |
| CR5 | Family streak | Household-wide collective streak | Home dashboard top region | "Family streak: 🔥 N" visible somewhere prominent | ✓ impl: `src/stores/gamificationStore.ts:42,74` `familyStreak: FamilyStreak` state; rendered in `TabHeader.tsx:53` warning chip on every screen the header is mounted |
| CR3 | Parents earn XP | Admin completes chore | As Mom, complete a chore assigned to her | Mom's XP increases. Auto-approved (no admin approval queue) | ✓ impl: backend `apps/chores/views.py:398-401` `Profile.update(points_balance += points, total_xp += points)` keyed by `instance.assigned_to_id` — role-agnostic, awards to whomever is assigned. Mobile auto-approve via `src/stores/choreStore.ts:119-122` chains completeInstance → approveInstance when `shouldAutoApprove = isAdmin && activeProfile.id !== instance.assignedTo` |
| CR3 | Approver XP bonus | +5 XP for reviewing kid completions | As Mom, approve Emma's pending chore | Mom gets +5 XP, Emma gets the chore's reward XP | ✗ **MISSING.** Backend `apps/chores/views.py:444-478` `approve()` awards points + XP only to `instance.assigned_to_id` (the kid). No code path increments the approver's XP. Mobile toast at `app/(admin)/approvals/index.tsx:112` reads "Chore approved! +5 XP for review" — copy claims the bonus exists but nothing awards it. The `updateXp(instance.assignedTo, ...)` call on line 111 only mirrors the kid's gain client-side. CR3 spec says +5 XP for the approver; neither client nor server implements |

## Allowance — M3 + P3 + CR4

| Sprint | Item | Description | Test Steps | Expected | Status |
|---|---|---|---|---|---|
| M3 | Allowance config | Cadence + per-user amounts + auto-payout | Admin → Allowance → Settings | Period picker (Daily/Weekly/Monthly/Yearly), day-of-week selector (weekly), per-member amount inputs, auto-payout toggle | ✓ impl: `mobile/app/(admin)/allowance/settings.tsx:166-180` state for period / dayOfWeek / monthlyDays / customRules / autoPayout / perUserAmounts; full form below with all four sections wired |
| M3 | Manual point adjustment | Admin grant/revoke with reason | Admin → Allowance → Adjust | Select member, +/- stepper, reason input. Confirm shows preview "X → Y pts" | ✓ impl: `mobile/app/(admin)/allowance/adjust.tsx:28-31` selectedProfileId + amount + reason state, :141-148 previewCard renders `{currentBalance} pts → {newBalance} pts`, :44 performAdjustment calls store `adjustPoints` |
| M3 | Allowance distribute | Payout pending payments | Admin → Allowance → Distribute | List of pending payments with Pay / Decline per row. In-flight state per row | ✓ impl: `mobile/app/(admin)/allowance/distribute.tsx:17` `inFlight: Set<string>` tracker, :28-49 handlePay + handleDecline with `inFlight.has(paymentId)` guards, :115-122 button disabled + spinner shown while in flight |
| P3 | Point-to-dollar conversion | Live $ display on every point input | Look at any point stepper | Shows "150 pts = $15.00" below the input (10:1 ratio) | ✓ impl: `mobile/src/components/ui/PointStepper.tsx:28` `dollarValue = (value / 10).toFixed(2)`, :111 renders `${dollarValue}` row below the number. Every PointStepper consumer inherits this |
| P3 | Tap-to-type point value | Direct numeric input on point fields | Tap the number display on any PointStepper | Number becomes a text input; type custom value, blur to commit | ✓ impl: same file, :38-46 `startEditPoints` and `startEditDollars` both switch to text-input mode; :48-57 `handleSubmitEdit` parses + clamps + commits on blur. Tap either the number OR the dollar value to enter edit mode |
| CR4 | Allowance + transactions combined | Single "Points & Allowance" landing screen for members | As Emma, tap Allowance from home (if present) or check Profile | Allowance schedule + point transaction history in one page | ✗ **MISSING.** No `(app)/allowance/*` or `(app)/points-allowance` route exists. Only `(admin)/allowance/*` screens are shipped (settings / distribute / adjust / history). Members can see `pointsBalance` in TabHeader's display + on the Rewards shop, but the CR4-spec'd combined "Points & Allowance" landing is unbuilt. From a kid's perspective: no way to see their allowance schedule or transaction history. |
| γ | Empty-member-list disable | Confirm disabled when household has no kids | Hypothetical: Admin → Allowance → Adjust with no member profiles | Confirm button disabled; no 400 from empty selectedProfileId | ✓ impl: `mobile/app/(admin)/allowance/adjust.tsx:160` `disabled={submitting \|\| members.length === 0 \|\| !selectedProfileId}` — covers the empty-list case directly |

## Approvals + Requests — M4 + CR5 + β-1 + γ

| Sprint | Item | Description | Test Steps | Expected | Status |
|---|---|---|---|---|---|
| M4 | Approvals queue (chores) | Two-tab interface with pending chores + pending rewards | Admin → Approvals → Chores tab | List of pending chores. Empty state if none | ✓ impl: `mobile/app/(admin)/approvals/index.tsx:20` `activeTab: 'chores' \| 'rewards'`, :238-243 toggle pills, :254 branch renders chores tab vs rewards tab. EmptyState component used when filtered list is empty |
| CR5 | Tap-row → detail popup | Approve/Reject inside a modal popup, not inline | Tap a chore row in the approvals queue | Modal opens with full info, Approve / Reject buttons | ✓ impl: same file, :32 `selectedChore` state, :269 row's `onPress={setSelectedChore(ci)}`, :339 `<PortalSafeModal>` opens with full chore info + action buttons. Same pattern at :544 for the reward popup |
| M4 | Approve chore | XP awarded, banner animation | In the popup, tap Approve | Confetti/animation, modal closes, row vanishes from queue. Kid's XP + points increase | ⚠ Partial: handler at :99-128 awaits `approveChore(instanceId)` (which calls backend `approve()` → awards points + XP to `assigned_to_id` via atomic F-update). Modal closes via `setSelectedChore(null)` and row vanishes (filtered by `awaiting_approval` status). **Missing: no confetti / Animated animation.** Spec said "Confetti/animation"; the actual UX is a `showToast('Chore approved! +5 XP for review')` + modal-dismiss + list-recompute. Functional state-flips correct, no cosmetic celebration |
| M4 | Reject chore | Feedback input + status flip | In the popup, tap Reject | Reject-mode input appears for feedback. Submit → row removed, kid sees rejection in their notifications | ✓ impl: same file, :33 `choreRejectMode`, :452 conditional render of reject-mode input section, :189 `handleChoreRejectFromPopup` calls `rejectChore(id, feedback)`. Backend `reject()` (verified earlier session) flips status + creates `chore_rejected` notification |
| γ | In-flight loading state | Buttons disable while approval mutation pending | Rapid-tap Approve | Second tap blocked. Single approval lands. Toast fires only after server confirms | ✓ impl: same file, :29 `inFlight: Set<string>`, :83-96 markInFlight + clearInFlight helpers, :103 guard `if (inFlight.has(instanceId)) return`, button disabled prop on the popup Approve / Reject Pressables |
| γ | API failure surface | Show real error message on approve failure | (Manually break network in DevTools) approve → fail | Toast / alert shows real DRF error, not the optimistic "Approved!" toast | ✓ impl: same file, :115 `apiErrorAlert(err, 'Could not approve')` in catch block; :139 same for reward approval; :209 same for chore rejection; :539 same for reward denial. extractApiErrorMessage walks `data.detail` / field errors per α-1's contract |
| M4 | Pending rewards approval | Same flow for redemptions | Approvals → Rewards tab | Same popup pattern. Approve → redemption goes Approved. Deny → with feedback + points refunded | ✓ impl: same file, :130-144 `handleApproveRedemption`, :533 `await denyRedemption(rd.id, denyFeedback)`. Backend `RedemptionViewSet.deny()` (verified earlier session) refunds via `F('points_balance') + redemption.points_spent` atomic update + creates `REWARD_DENIED` notification |
| β-1 | Chore request notification | Kid-initiated request creates parent notification | As Emma, kid-request an on-request chore | Parent notification center shows "Chore Request Received" entry within seconds | ✓ impl: backend `apps/chores/views.py:225-231` — `kid_request` action calls `notify_admins(... CHORE_REQUEST_RECEIVED ...)` after creating PENDING_REQUEST instance. β-1's `send_expo_push` fans out from notify() → DeviceToken rows for admins. The chain works end-to-end on prod via in-app notification (Notification row); push delivery is N/T on web. Note: no `dedupe_key` on this notify call, but the `unique_chore_instance_per_day` DB constraint blocks duplicate instances upstream so dedupe is implicit |

## Notifications — M4 + P1 + P4 + β-1 + δ-1

| Sprint | Item | Description | Test Steps | Expected | Status |
|---|---|---|---|---|---|
| M4 | By Time / By Type toggle | Sort notifications | Tap bell → segmented toggle at top | Switches grouping. By Time: Today / Yesterday / Earlier. By Type: collapsed group rows | ✓ impl: `mobile/app/(app)/notifications.tsx:152-153` viewMode state, :216-220 SegmentedToggle options + bind, :236 conditional render. By Time uses `groupNotificationsByTime` (:25-47); By Type uses TYPE_GROUPS sections |
| P1 | By Type groups collapsed by default | First open of By Type view | After fresh app load, switch to By Type | Group rows visible but their items hidden. Tap row to expand | ✓ impl: `src/stores/notificationStore.ts:27` `collapsedGroups: {}` (empty default). Same file `app/(app)/notifications.tsx:259` semantically inverted — `data: collapsedGroups[g.key] === true ? g.items : []` so undefined-keys evaluate false → groups COLLAPSED at first paint. Variable name is misleading (true = expanded, but field is `collapsedGroups`), behaviour is correct |
| δ-1 #23 | "By Time" toggle width fix | Label fits without ellipsis | Look at the toggle | Both options ("By Time", "By Type") fully visible (not "By Ti…") | ✓ impl: same file, :225 `fullWidth` prop on the SegmentedToggle; `src/components/ui/SegmentedToggle.tsx` (verified earlier session) adds `flex: 1` to track when fullWidth=true |
| P4 | Tap-to-navigate from notification | Deep-link to source screen | Tap a chore_approved notification | Routes to that specific chore's detail screen | ✓ impl: `mobile/app/(app)/notifications.tsx:105-144` `getNotificationRoute` switch; row `onPress` triggers markAsRead + router.push(route). Null route (custom_alert / default) is intentional fall-through that only marks-read |
| β-1 | snake_case chore_instance_id route | Chore notifications deep-link with the right param | Same as above, but specifically verify the URL the app lands on | URL contains the chore_instance_id (not the parent chore_id, not a fall-through to /chores index) | ✓ impl: same file, :107 `const choreInstanceId = data.chore_instance_id` — reads snake_case (β-1 fix from camelCase). Used in 3 case branches (chore_approved/rejected/assigned at :113, chore_request_assigned at :122). Falls through to `/(app)/chores` if absent |
| β-1 | 6 missing notification routes | New route handlers for chore_request_* + on_request_reminder + allowance_declined | Trigger each type (might need seed data manipulation) | Each lands at the correct screen per the β-1 spec | ✓ impl: same switch — case branches at :116 chore_request_received → /(admin)/requests, :118-120 chore_request_accepted+declined → /(app)/chores, :121-122 chore_request_assigned → /(app)/chores/{id}, :123-124 on_request_reminder → /(admin)/chores/{id}, :132-134 allowance_paid+declined → /(admin)/allowance. All 6 missing routes from β-1 spec present |
| M4 | Admin compose custom alert | Send notification to family | Admin → Notifications → Compose | Title + message form. Select recipients ("All" or per-profile). Send → recipients see the entry | ✓ impl: `mobile/app/(admin)/notifications/compose.tsx:16` title state, :41 `canSend = title.trim() && selectedIds.size > 0`, :48 send payload includes title+message+recipients. Backend creates rows via NotificationViewSet.perform_create |
| M4 | Notification permission prompt | First-login "Stay in the Loop" modal | Open a profile that hasn't seen the prompt | Modal appears with Enable / Maybe Later. Enable triggers real OS permission request on native (β-1) | ✓ impl: `src/components/notifications/PushPermissionPrompt.tsx:24-31` "Stay in the Loop!" copy + Enable + Maybe Later buttons. `app/profile-select.tsx:243` gates display via `shouldShowNotificationPrompt(profile)`, :375 handleEnable wires through `registerForPushNotificationsAsync()` from β-1 services/push.ts |
| β-1 | Push token registration | OS-permission grant POSTs the Expo token | Same as above, on a native build (web skips push entirely) | POST `/api/notifications/device-tokens/` returns 201. DeviceToken row in DB | N/T (infra/native): `src/services/push.ts:40` `registerForPushNotificationsAsync` short-circuits on web (Platform.OS === 'web' → returns granted:false). Backend endpoint `apps/notifications/views.py:DeviceTokenViewSet` exists and accepts upserts. Not exercisable on the Vercel web build |
| β-1 | 14-day re-prompt window | Second prompt after first dismissal | Maybe Later → wait 14 days → reopen | Prompt re-appears. Maybe Later again → never asks a 3rd time | ✓ impl: `src/services/push.ts:88-101` `shouldShowNotificationPrompt` — `count === 0` → ask, `count >= 2` → never ask, `count === 1` checks `dismissedAt + 14d` elapsed. Backend Profile fields `notification_prompt_count` + `notification_prompt_dismissed_at` from β-1 migration |
| ~~δ-1 #11~~ β-1 | Notification dedupe_key collapses retried notify() | dedupe_key collapses retried backend notify() | (Backend-only, manual repro) | Same dedupe_key on `notify()` returns existing Notification row | ✓ impl (was mis-labeled in checklist creation — this is β-1's `notifications.0005` migration work, not δ-1): `backend/apps/notifications/models.py:62-72` dedupe_key field + partial unique constraint; `services.py:27-36` notify() get_or_create gated on non-empty dedupe_key. Verified earlier session |

## PINs + Auth — M1 + CR2 + α-1

| Sprint | Item | Description | Test Steps | Expected | Status |
|---|---|---|---|---|---|
| CR2 | Per-profile PIN | Each profile can set a PIN | Tap Mom → enter `5678` | Authenticated as Mom (NOT broken — see queued bug #2 if it fails) | ☐ |
| CR2 | Master PIN override | `1234` works on any profile | Tap Emma → enter `1234` | Authenticated as Emma | ☐ |
| CR2 | Wrong PIN behavior | Single backspace clears all dots | Enter wrong PIN, then tap delete once | All 4 dots cleared (not just last digit) | ☐ |
| CR2 | Lock icon on profile-select | Visual marker for PIN-set profiles | Look at profile grid | Mom, Dad, Emma show a lock icon. Jack + Lily don't | ☐ |
| α-1 | Admin context token | Master PIN issues fresh JWT, 30-min absolute TTL | Sign in → admin mutation → admin re-auth prompt → enter `1234` | Admin action proceeds. localStorage gains an admin token | ☐ |
| α-1 | 30-min absolute TTL | Token expires; sliding renewal not implemented | Wait 30 min after PIN entry, attempt another admin POST | 403 with `code: admin_token_required` → mobile re-prompts for master PIN | ☐ (slow) |
| α-1 | Auto re-prompt on 403 | Mobile axios interceptor catches 403 admin_token_required | Force a 403 (delete admin token in DevTools, attempt admin POST) | AdminPinPrompt modal slides in. Enter PIN → request retries → succeeds | ☐ |
| α-1 | Rate limit on login | 11 failed logins in a minute returns 429 | Bad-password 11 times in a row | 11th returns 429 with retry-after | ☐ |
| α-1 | atv revocation | Changing master PIN invalidates all existing admin tokens | Admin → Settings → Change Master PIN → enter new PIN → reload | Existing admin tokens should fail. Next admin action re-prompts for PIN | ☐ |
| α-1 | DEMO_RESET locked in prod | ResetDemoView triple-gated | Try `POST /api/auth/reset-demo/` against the live API | 403 (settings.DEMO_RESET_ALLOWED hard-overrides to False in prod.py) | ☐ |

## Subscription — M4 + β-2

| Sprint | Item | Description | Test Steps | Expected | Status |
|---|---|---|---|---|---|
| M4 | Subscription status | Current plan + next billing date | Admin → Subscription | Shows plan (None / Trial / Active / Cancelled) + renewal date | ☐ |
| M4 | Plan selector | Monthly + Annual | Subscription → Subscribe | Both plans visible with prices. Yearly is "Recommended" | ☐ |
| M4 | Checkout open | Stripe redirect | Plan picker → Continue | Opens Stripe checkout in in-app browser (native) or new tab (web). Test cards: `4242 4242 4242 4242` | N/T (Stripe key unset in prod, see DEFERRED.md) |
| β-2 | 402 on lapsed mutation | Backend gate fires for non-entitled household | Force lapse via shell: set `HouseholdSubscription.status = 'canceled'` for Johnson Family → attempt admin POST `/api/chores/` | Returns 402 with `code: subscription_lapsed` | ☐ (needs shell access) |
| β-2 | Lapsed banner | Frontend banner above admin nav | After the 402 fires | `SubscriptionLapsedBanner` appears at top of admin screens with "Renew" CTA | ☐ |
| β-2 | "Activating..." loader | Post-Stripe-checkout poll | (Requires real Stripe). After redirect-back | Spinner + "Activating your subscription…" until is_entitled=true, then "Payment Confirmed!" | N/T (Stripe key unset) |
| β-2 | Activating timeout | 15s timeout shows softer state + Refresh | (Same as above, force webhook delay) | "Payment Received — still activating" + Refresh button | N/T (Stripe key unset) |
| β-2 | Read access preserved for lapsed | GET endpoints still work | Lapse household, then GET `/api/chores/` | 200 with existing chores. Only mutations gated | ☐ |
| β-2 | Composition order: 403 before 402 | Missing PIN + lapsed | Clear admin token, then attempt admin POST on lapsed household | 403 admin_token_required fires FIRST. After re-PIN, then 402 lapsed fires | ☐ |

## Forms + UX Polish — γ + δ-1 + P3 + P4

| Sprint | Item | Description | Test Steps | Expected | Status |
|---|---|---|---|---|---|
| γ | DOB ≤ today validation | `/(auth)/create-profile` rejects future DOB | Try to create profile with DOB tomorrow | Inline error: "Birthday cannot be in the future" | ☐ |
| γ | Kid partial-PIN check | 1-3 digit PIN rejected on create-profile | Create kid profile, type 2 digits in PIN field, tap Save | "PIN must be 4 digits, or leave it empty" | ☐ |
| γ | Unsaved-changes guard | Back-nav from edit screen with edits prompts confirm | Profile → edit name → tap back arrow | Discard / Keep editing dialog. Discard → leaves; Keep → stays | ☐ |
| γ | Toast: "PIN updated" | After per-profile PIN change | Profile → change PIN → confirm | Global toast appears, no blocking alert | ☐ |
| γ | Toast: "Points adjusted — X notified" | After admin adjusts points | Admin → Allowance → Adjust → confirm | Toast survives the router.back() back to allowance screen | ☐ |
| γ | Toast: "Master PIN updated" | After master PIN recovery completes | Admin layout → forgot PIN → recover with code | Toast on the inner Stack after the lock-gate dismisses | ☐ |
| δ-1 #4 | Today indicator | Week strip shows today as outlined when not selected | Tap a different day in the week strip | Today's cell shows a 1.5px primary-color ring. Selected day still gets the filled background | ☐ |
| δ-1 #16 | Flame center-aligned | Streak chip vertically centered with header icons | Look at home header | Flame chip + bell + settings all on the same horizontal centerline | ☐ |
| δ-1 #21 | Sticky header | Home header stays pinned on scroll | Scroll the home screen | TabHeader stays pinned at top. Bell + settings reachable at all scroll positions | ☐ |
| δ-1 #24 | Cancel-assignment labels | ConfirmDialog reads "Keep" / "Continue" | Admin → Requests → tap chore → Cancel a pending request | Dialog shows "Keep" (cancel) and "Continue" (confirm). Not "Cancel request" | ☐ |
| P4 | Wheel pickers app-wide | All date/time inputs use spinner pickers | Verify DOB on create-profile, chore due time, reward schedule | Spinner-style wheels on native; native `<input type=date>` on web | ☐ |
| DI-3 | Calendar date picker | Calendar-style date input | Open any date field on web | Web shows native calendar picker; native shows wheel | ☐ |

## Subscription + Observability — α-2

| Sprint | Item | Description | Test Steps | Expected | Status |
|---|---|---|---|---|---|
| α-2 | ErrorBoundary fallback | Render-time crash recoverable | Force a crash (DevTools: throw inside a render path) | Fallback screen with logo + "Something went wrong" + Reload button. Reload calls `Updates.reloadAsync()` (native) or `window.location.reload()` (web) | ☐ |
| α-2 | Sentry production events | `environment: production` events flowing | Trigger a real error (try the 500 from yesterday before the hotfix → catch in Sentry dashboard) | Sentry shows new event with `environment: production` + redacted PII fields | ☐ |
| α-2 | PII redaction | password/pin/token never reach Sentry | (Internal check) Look at any Sentry event's request body | Fields with sensitive names show `[Filtered]` | ☐ |
| α-2 | ActionSheet migration | Multi-button alerts replaced | Tap profile photo on edit-profile, or chore-photo capture button | ActionSheet (portal modal with stacked buttons) appears, NOT native Alert.alert | ☐ |
| α-2 | Lock Now button | Admin headers show lock icon → clears admin token | Admin → any screen → tap lock icon top-right | Routes to `/profile-select`. Re-entering admin requires master PIN again | ☐ |

## Misc — DI-QF + CR1 + P2

| Sprint | Item | Description | Test Steps | Expected | Status |
|---|---|---|---|---|---|
| DI-QF | Yesterday recap shows XP + points separately | Both metrics visible | Home → Yesterday's Recap section | "+X XP" AND "Y pts" both shown (not conflated as just XP) | ☐ |
| CR1 | Emoji icon picker (chores) | Categorized emoji grid | Admin → Chores → Add → tap icon field | Modal with category sections (Common, Household, etc.). Tap → fills | ☐ |
| CR1 | Emoji icon picker (rewards) | Same component reused | Admin → Rewards → Add → tap icon field | Same modal, same categories | ☐ |
| CR1 | Add User from profile-select | Quick path to create new profile | On profile grid, tap the "+" or "Add" tile | Routes to create-profile flow | ☐ |
| P2 | Checklist reorder | Up/down arrows on chore checklist items | Admin → Chores → Edit → checklist section | Arrows move items up/down within the list | ☐ |
| P3 | Reward search | Filter shop by name | Rewards tab → search input | Type to filter the reward grid | ☐ |
| P3 | Allowance next-payment display | Prominent next-payment date | As Emma, look at Allowance/Points area | "Next payment: Friday, May 16" or similar visible in header band | ☐ |

---

## How to walk this

1. **Pre-flight** (every session start): clear localStorage on `househeld-web.vercel.app` to avoid the CORS preflight issue (queued bug #5). Once that fix ships, remove this step.
2. **Login** as `bryson@demo.household` / `demoPassword123`. You'll land on the onboarding screen instead of profile-select (queued bug #1) — no need to log that as a new finding; just navigate manually to where you need to test.
3. **Work top to bottom** by section. Each row marks one observable behaviour.
4. **For ✗ or ⚠** rows: add an inline note in the Status cell with what you saw — e.g. `✗ button not visible`, `⚠ works but toast missing`. The cell is markdown; multi-line notes are fine.
5. **For N/T** rows: native-only features won't be testable on web. Mark them and move on; we'll cover them when the iOS dev-build is ready.
6. **Commit interim progress** anytime — edit this file on the branch and push.
7. When done, sum the ✗ + ⚠ items into the **AU-1 Fix Sweep** scope.

## Pre-known bugs in the AU-1 fix queue (don't re-add)

1. **Login lands on onboarding instead of profile-select.** Frontend gate thinks the household has no kids despite 5 profiles existing (3 members) per the prod shell check.
2. **Per-profile PIN entry rejects correct cleartexts.** Frontend `validateProfilePin` compares `profile.pin === pin` against an empty client-side `pin` field — backend never sends cleartext. Needs a `POST /api/profiles/{id}/verify-pin/` round-trip.
3. **`seed_demo` doesn't create `HouseholdSubscription(status='active')`** — fresh seed leaves the household lapsed, which makes the β-2 entitlement gate fire on every admin POST. Workaround: manual shell flip to ACTIVE.
4. **DEPLOY.md missing manual subtree-push procedure + buildpack-set caveat** — deploy 1 + 2 both tripped on `heroku/python` not being attached at app creation and the monorepo subdir not auto-detecting.
5. **CORS_ALLOW_HEADERS missing `x-admin-token` (+ `x-demo-reset-token`)** — preflight rejects the header the axios interceptor auto-attaches. Browser silently aborts the POST after a successful OPTIONS. Causes "login looks broken" symptom.
