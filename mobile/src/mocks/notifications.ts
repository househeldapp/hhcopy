export const mockNotifications = [
  {
    id: 'n-001', type: 'chore_approved' as const, title: 'Chore Approved!',
    body: 'Vacuum Living Room was approved. +30 points!',
    isRead: false, createdAt: '2026-02-24T14:30:00Z', data: { choreInstanceId: 'ci-004' },
  },
  {
    id: 'n-002', type: 'badge_earned' as const, title: 'Badge Unlocked: Rare!',
    body: 'You earned the Rare badge for Clean Kitchen!',
    isRead: false, createdAt: '2026-02-24T12:00:00Z', data: { choreId: 'c-001', tier: 3 },
  },
  {
    id: 'n-003', type: 'chore_assigned' as const, title: 'New Chore Assigned',
    body: 'You have been assigned: Clean Kitchen',
    isRead: false, createdAt: '2026-02-24T08:00:00Z', data: { choreInstanceId: 'ci-001' },
  },
  {
    id: 'n-004', type: 'level_up' as const, title: 'Level Up!',
    body: 'You reached Level 3! Keep it up!',
    isRead: true, createdAt: '2026-02-23T16:00:00Z', data: { newLevel: 3 },
  },
  {
    id: 'n-005', type: 'reward_approved' as const, title: 'Reward Approved!',
    body: 'Movie Night has been approved. Enjoy!',
    isRead: true, createdAt: '2026-02-23T14:00:00Z', data: { redemptionId: 'r-001' },
  },
  {
    id: 'n-006', type: 'allowance_paid' as const, title: 'Allowance Received',
    body: 'You received 50 points allowance',
    isRead: true, createdAt: '2026-02-23T09:00:00Z', data: {},
  },
  {
    id: 'n-007', type: 'chore_rejected' as const, title: 'Chore Needs Redo',
    body: 'Dishes was rejected: "Please also dry and put away"',
    isRead: true, createdAt: '2026-02-23T08:30:00Z', data: { choreInstanceId: 'ci-005' },
  },
  {
    id: 'n-008', type: 'daily_overview' as const, title: 'Good Morning!',
    body: 'You have 4 chores scheduled today',
    isRead: true, createdAt: '2026-02-22T07:00:00Z', data: {},
  },
  {
    id: 'n-009', type: 'chore_pending' as const, title: 'Approval Needed',
    body: 'Emma completed Make Bed — approve or reject?',
    isRead: true, createdAt: '2026-02-22T10:00:00Z', data: { choreInstanceId: 'ci-010' },
  },
  {
    id: 'n-010', type: 'reward_denied' as const, title: 'Reward Denied',
    body: 'Extra Screen Time was denied: "Complete chores first"',
    isRead: true, createdAt: '2026-02-21T15:00:00Z', data: {},
  },
  {
    id: 'n-011', type: 'custom_alert' as const, title: 'Family Game Night!',
    body: 'Reminder: Game night at 7pm tonight!',
    isRead: true, createdAt: '2026-02-21T12:00:00Z', data: {},
  },
  {
    id: 'n-012', type: 'chore_requested' as const, title: 'Chore Requested',
    body: 'Jack requested to do: Wash Car',
    isRead: true, createdAt: '2026-02-20T14:00:00Z', data: {},
  },
];
