export type Role = 'admin' | 'member';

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
  | 'chore_approved'
  | 'chore_rejected'
  | 'chore_assigned'
  | 'chore_pending'
  | 'chore_requested'
  | 'badge_earned'
  | 'level_up'
  | 'reward_approved'
  | 'reward_denied'
  | 'allowance_paid'
  | 'daily_overview'
  | 'custom_alert';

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
