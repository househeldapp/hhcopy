export type Role = 'admin' | 'member';

export type CoppaVerificationMethod =
  | 'none'
  | 'stripe_charge'
  | 'knowledge_based'
  | 'govt_id'
  | 'signed_form';

/** Effort-weighted progress through the open, household-local XP period. */
export interface PeriodProgress {
  numerator: number;
  denominator: number;
  /** First day (Monday) of the open period, household-local, "YYYY-MM-DD". */
  periodStart: string;
}

export interface Profile {
  id: string;
  name: string;
  role: Role;
  avatarUrl: string | null;
  avatarIndex?: number;
  avatarColor?: string;
  dateOfBirth: string;
  totalXp: number;
  currentLevel: number;
  pointsBalance: number;
  // Smoke #4: points earned in the current UTC day, computed server-side
  // from the same PointTransaction ledger that moves pointsBalance — the
  // "+X today" figure can no longer drift from the balance.
  earnedToday: number;
  // XP engine: effort-weighted completion for the currently open period,
  // household-local. XP now settles ONCE a week, so this is the value that
  // lets the in-period indicator move live between settlements.
  //
  // Raw numerator/denominator, not a fraction — the UI renders "3 of 7" as
  // well as a bar, and a rounded ratio can't be reversed into counts.
  // `denominator: 0` is legitimate (nothing assigned) and means a full award
  // at close, so callers must not divide blindly.
  //
  // OPTIONAL on purpose: a profile rehydrated from AsyncStorage that was
  // persisted before this field shipped has no value for it, and so does a
  // setup-time stub built locally. Typing it required made TypeScript pass
  // while the profile screen crashed on real persisted state. Callers must
  // handle undefined.
  periodProgress?: PeriodProgress;
  isActive: boolean;
  coppaConsentGiven: boolean;
  coppaConsentDate?: string | null;
  coppaVerificationMethod?: CoppaVerificationMethod;
  consentThirdPartyDisclosure?: boolean;
  notificationsEnabled: boolean;
  hasSeenNotificationPrompt?: boolean;
  notificationPromptCount?: number;
  notificationPromptDismissedAt?: string | null;
  pin: string | null;
  hasPinSet: boolean;
}

export interface Household {
  id: string;
  name: string;
  masterPin: string;
  createdAt: string;
  onboardingCompletedAt: string | null; // ISO datetime; null = onboarding not yet finished
  // UR #3: IANA zone + whether a parent pinned it manually (auto-capture
  // skips when true), and the household-local hour (0-23) for the Daily
  // Check-In. Server is the source of truth; see auth.updateHouseholdSettings.
  timezone: string;
  timezoneManuallySet: boolean;
  dailyCheckinHour: number;
}

export type ChoreStatus =
  | 'upcoming'
  | 'incomplete'
  | 'awaiting_approval'
  | 'approved'
  | 'rejected'
  | 'pending_request';

export interface ChoreInstancePreview {
  id: string;
  name: string;
  icon?: string | null;
  effortLevel: number;
  room: string;
  status: ChoreStatus;
  assignedTo: string;
  dueTime: string;
  rewardPoints: number;
  currentStreak?: number;
}

export type NotificationType =
  | 'chore_approved'
  | 'chore_rejected'
  | 'chore_assigned'
  | 'chore_pending'
  | 'badge_earned'
  | 'level_up'
  | 'reward_pending_approval'
  | 'reward_approved'
  | 'reward_denied'
  | 'allowance_paid'
  | 'allowance_declined'
  | 'points_adjusted'
  | 'daily_overview'
  // Phase-2 time-based types (#370) + trial handling. The backend added
  // these in June 2026; the union lagged behind and unmapped rows crashed
  // the notifications screen via NotificationItem's icon lookup.
  | 'chore_overdue'
  | 'reward_due'
  | 'trial_ending'
  | 'custom_alert'
  | 'chore_request_received'
  | 'chore_request_accepted'
  | 'chore_request_declined'
  | 'chore_request_assigned'
  | 'on_request_reminder';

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

export type ScheduleType = 'recurring' | 'on_request';
export type RecurrencePattern = 'daily' | 'weekly' | 'monthly' | 'custom';
export type ReminderInterval = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'never';

export interface ChecklistItem {
  id: string;
  description: string;
  order: number;
}

export interface MonthlyRule {
  ordinal: number; // 1=1st, 2=2nd, 3=3rd, 4=4th, -1=Last
  dayOfWeek: number; // 0=Sun, 1=Mon, ..., 6=Sat
}

export interface ChoreAssignment {
  profileId: string;
  rotationOrder: number;
  timesAssigned: number;
  lastAssigned: string | null;
}

export type ChoreStatusSummary =
  | { state: 'upcoming'; daysToDue: number }
  | { state: 'assigned'; assigneeNames: string[] }
  | { state: 'needs_assignment'; daysOverdue: number };

export interface Chore {
  id: string;
  name: string;
  icon: string | null;
  description: string;
  effortLevel: 1 | 2 | 3;
  rewardPoints: number;
  defaultRequestPoints: number;
  requiresPhoto: boolean;
  requiresApproval: boolean;
  scheduleType: ScheduleType;
  recurrencePattern: RecurrencePattern | null;
  recurrenceDays: number[];
  monthlyDays: number[]; // 1-28 for simplified monthly (multi-select)
  monthlyRules: MonthlyRule[]; // for custom pattern
  recurrenceInterval: number;
  // δ-3 #11: earliest date the chore can generate an instance. yyyy-MM-dd.
  // Backfilled to created_at::date for pre-existing chores.
  startDate: string | null;
  // δ-3 #11: when true, generator skips this chore. On-request chores
  // ship with this set to true by default in the create flow.
  neverRecur: boolean;
  completeByTime: string;
  oneTimeDate?: string | null; // yyyy-MM-dd, only used when scheduleType === 'on_request'
  reminderInterval: ReminderInterval; // on-request cadence; default 'weekly'
  room: string;
  category: string;
  isActive: boolean;
  checklist: ChecklistItem[];
  assignments: ChoreAssignment[];
  createdAt: string;
  // Chore-level 3-state status (Bryson #1). Null for on_request chores
  // which use the per-instance countdown rendering instead.
  statusSummary: ChoreStatusSummary | null;
}

// Tutorial & Subscription types (M4)
export type TutorialId =
  | 'chore_creation'
  | 'reward_shop'
  | 'badge_collection'
  | 'allowance_view'
  | 'leaderboard'
  | 'notification_center'
  | 'profile_stats';

export type SubscriptionStatus = 'none' | 'trial' | 'active' | 'cancelled' | 'expired';
export type BillingCycle = 'monthly' | 'yearly';
// 'info' = an account event (trial started, cancel scheduled), not a payment.
export type TransactionStatus = 'paid' | 'refunded' | 'failed' | 'pending' | 'info';

export interface SubscriptionPlan {
  id: string;
  name: string;
  monthlyPrice: number;
  yearlyPrice: number;
  maxMembers: number;
  maxChoresPerWeek: number;
  features: string[];
  isRecommended: boolean;
}

export interface Subscription {
  id: string;
  planId: string;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  startedAt: string;
  renewsAt: string | null;
  trialEndsAt: string | null;
  cancelledAt: string | null;
  // Cancel is scheduled for period/trial end (Stripe cancel_at_period_end).
  // Status stays trial/active until the webhook flips it — this flag is what
  // lets the UI show "cancels on {date}" instead of "Renews {date}".
  cancelAtPeriodEnd: boolean;
  // ★ Whether a real Stripe subscription backs this row. When false EVERY
  // billing action (cancel, resume, plan change, the hosted management page)
  // raises server-side, so the UI must render explanatory text rather than an
  // actionable control. The seeded demo household is the false case, and a
  // reviewer tapping its priced "Switch to Annual" button — which rendered
  // because a null plan FK defaulted the interval to monthly — is the third
  // 3.1.1 rejection. See docs/sweeps/APPLE_311_THIRD_REJECTION_RECON.md §2.
  isBillingManaged: boolean;
  // ★ 'apple' = Apple owns billing; our cancel/switch/resume endpoints raise.
  provider: 'stripe' | 'apple';
  // A plan change that is scheduled but not yet effective — the annual→monthly
  // downgrade parks here until the renewal date. `billingCycle` still
  // describes what the household is on TODAY, so the current-plan marker
  // stays on annual while this is set.
  pendingPlanName: string | null;
  pendingPlanEffectiveAt: string | null;
}

export interface Transaction {
  id: string;
  description: string;
  amount: number;
  status: TransactionStatus;
  date: string;
}

export interface TutorialContent {
  id: TutorialId;
  title: string;
  body: string;
  icon: string;
  screenLabel: string;
}

export interface ChoreInstance {
  id: string;
  choreId: string;
  choreName: string;
  choreDescription: string;
  icon?: string | null;
  effortLevel: 1 | 2 | 3;
  rewardPoints: number;
  requiresPhoto: boolean;
  requiresApproval: boolean;
  assignedTo: string;
  dueDate: string;
  dueTime: string;
  status: ChoreStatus;
  room: string;
  category: string;
  checklist: ChecklistItem[];
  checklistCompleted: Record<string, boolean>;
  photos: string[];
  rejectionFeedback: string;
  xpAwarded: number;
  completedAt: string | null;
  approvedAt: string | null;
  currentStreak: number;
  perInstanceRewardPoints: number | null;
  requestedBy: string | null;
}
