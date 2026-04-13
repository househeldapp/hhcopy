import { create } from 'zustand';
import { format, addDays, subDays, parseISO } from 'date-fns';
import { Chore, ChoreInstance, ChoreStatus, AppNotification } from '../types';
import { mockChores, mockChoreInstances } from '../mocks/chores';
import { useNotificationStore } from './notificationStore';
import { useProfileStore } from './profileStore';

// ---------------------------------------------------------------------------
// Display status helper (computes "overdue" from stored "incomplete")
// ---------------------------------------------------------------------------
export type DisplayStatus = ChoreStatus | 'overdue';

export function getDisplayStatus(instance: ChoreInstance): DisplayStatus {
  if (instance.status !== 'incomplete') return instance.status;
  const now = new Date();
  const dueDateTime = parseISO(`${instance.dueDate}T${instance.dueTime || '23:59'}:00`);
  if (now > dueDateTime) return 'overdue';
  return 'incomplete';
}

// ---------------------------------------------------------------------------
// Instance generation
// ---------------------------------------------------------------------------
// On-request chores produce one instance per assignee on the chosen date.
// Recurring chores still rely on the seeded mock data.
function generateOnRequestInstances(chore: Chore): ChoreInstance[] {
  if (chore.scheduleType !== 'on_request') return [];
  if (!chore.oneTimeDate) return [];
  if (chore.assignments.length === 0) return [];

  const dueTime = chore.completeByTime || '17:00';
  return chore.assignments.map(assignment => ({
    id: `ci-${chore.id}-${assignment.profileId}-${Date.now()}`,
    choreId: chore.id,
    choreName: chore.name,
    choreDescription: chore.description,
    icon: chore.icon ?? null,
    effortLevel: chore.effortLevel,
    rewardPoints: chore.rewardPoints,
    requiresPhoto: chore.requiresPhoto,
    requiresApproval: chore.requiresApproval,
    assignedTo: assignment.profileId,
    dueDate: chore.oneTimeDate as string,
    dueTime,
    status: 'incomplete',
    room: chore.room,
    category: chore.category,
    checklist: chore.checklist,
    checklistCompleted: {},
    photos: [],
    rejectionFeedback: '',
    xpAwarded: 0,
    completedAt: null,
    approvedAt: null,
    currentStreak: 0,
  }));
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------
interface ChoreState {
  chores: Chore[];
  choreInstances: ChoreInstance[];
  activeTab: 'today' | 'upcoming' | 'completed';
  sortBy: 'status' | 'room' | 'category' | 'all';
  searchQuery: string;

  // Actions
  loadMockData: () => void;
  setActiveTab: (tab: 'today' | 'upcoming' | 'completed') => void;
  setSortBy: (sort: 'status' | 'room' | 'category' | 'all') => void;
  setSearchQuery: (query: string) => void;
  completeChore: (
    instanceId: string,
    checklistCompleted: Record<string, boolean>,
    photos: string[]
  ) => void;
  markIncomplete: (instanceId: string) => void;
  unmarkChore: (instanceId: string) => void;
  redoChore: (instanceId: string) => void;
  approveChore: (instanceId: string) => void;
  rejectChore: (instanceId: string, feedback: string) => void;
  createChore: (chore: Chore) => void;
  updateChore: (choreId: string, updates: Partial<Chore>) => void;
  deleteChore: (choreId: string) => void;
  toggleAssignment: (choreId: string, profileId: string) => void;
  toggleChecklistItem: (instanceId: string, checklistItemId: string) => void;
  addPhoto: (instanceId: string, photoUri: string) => void;
  removePhoto: (instanceId: string, photoIndex: number) => void;

  // Computed selectors
  getTodayInstances: (profileId?: string) => ChoreInstance[];
  getUpcomingInstances: (profileId?: string) => ChoreInstance[];
  getCompletedInstances: (profileId?: string) => ChoreInstance[];
  getInstancesForDate: (date: string) => ChoreInstance[];
  getInstancesForProfile: (profileId: string) => ChoreInstance[];
  getInstancesForDateRange: (start: string, end: string) => ChoreInstance[];
}

export const useChoreStore = create<ChoreState>((set, get) => ({
  chores: [],
  choreInstances: [],
  activeTab: 'today',
  sortBy: 'status',
  searchQuery: '',

  loadMockData: () => {
    // Idempotent: only seed if store is empty. Otherwise calls from screens
    // that mount after a chore is created would clobber freshly generated
    // instances (e.g. on-request chore instances for assignees).
    const { chores } = get();
    if (chores.length > 0) return;
    set({
      chores: mockChores as Chore[],
      choreInstances: mockChoreInstances as ChoreInstance[],
    });
  },

  setActiveTab: tab => set({ activeTab: tab }),

  setSortBy: sort => set({ sortBy: sort }),

  setSearchQuery: query => set({ searchQuery: query }),

  completeChore: (instanceId, checklistCompleted, photos) => {
    const instance = get().choreInstances.find(ci => ci.id === instanceId);
    const activeProfile = useProfileStore.getState().activeProfile;
    const isAdmin = activeProfile?.role === 'admin';
    set(state => ({
      choreInstances: state.choreInstances.map(ci => {
        if (ci.id !== instanceId) return ci;
        // Admin completing a chore auto-approves (skip awaiting_approval)
        const skipApproval = isAdmin || !ci.requiresApproval;
        const newStatus: ChoreStatus = skipApproval ? 'approved' : 'awaiting_approval';
        const xpAwarded = skipApproval ? ci.rewardPoints : 0;
        return {
          ...ci,
          status: newStatus,
          checklistCompleted,
          photos,
          completedAt: new Date().toISOString(),
          xpAwarded,
          approvedAt: skipApproval ? new Date().toISOString() : null,
        };
      }),
    }));

    // Award XP immediately if admin auto-approved
    if (isAdmin && instance) {
      // XP goes to the assignee (the child), not the admin
      useProfileStore.getState().updateXp(instance.assignedTo, instance.rewardPoints);

      const isCompletingForOther = activeProfile?.id !== instance.assignedTo;
      if (isCompletingForOther) {
        // +5 XP reviewer bonus to the admin
        useProfileStore.getState().updateXp(activeProfile!.id, 5);
      }

      const profiles = useProfileStore.getState().profiles;
      const assigneeName = profiles.find(p => p.id === instance.assignedTo)?.name ?? 'Someone';
      const adminName = activeProfile?.name ?? 'Parent';

      const { addNotification } = useNotificationStore.getState();
      if (isCompletingForOther) {
        const notification: AppNotification = {
          id: `n-auto-${instanceId}-${Date.now()}`,
          type: 'chore_approved',
          title: 'Chore Completed!',
          body: `${adminName} completed ${instance.choreName} for ${assigneeName}. +${instance.rewardPoints} XP to ${assigneeName}`,
          isRead: false,
          createdAt: new Date().toISOString(),
          data: { choreInstanceId: instanceId },
        };
        addNotification(notification);
      } else {
        const notification: AppNotification = {
          id: `n-auto-${instanceId}-${Date.now()}`,
          type: 'chore_approved',
          title: 'Chore Complete!',
          body: `You completed ${instance.choreName}! +${instance.rewardPoints} XP`,
          isRead: false,
          createdAt: new Date().toISOString(),
          data: { choreInstanceId: instanceId },
        };
        addNotification(notification);
      }
    }

    // Auto-notify admins when chore goes to awaiting_approval
    if (instance?.requiresApproval) {
      const profiles = useProfileStore.getState().profiles;
      const assigneeName = profiles.find(p => p.id === instance.assignedTo)?.name ?? 'Someone';
      const admins = profiles.filter(p => p.role === 'admin');
      const { addNotification } = useNotificationStore.getState();
      for (const admin of admins) {
        const notification: AppNotification = {
          id: `n-pending-${instanceId}-${admin.id}`,
          type: 'chore_pending',
          title: 'Approval Needed',
          body: `${assigneeName} completed ${instance.choreName} — approve or reject?`,
          isRead: false,
          createdAt: new Date().toISOString(),
          data: { choreInstanceId: instanceId, adminId: admin.id },
        };
        addNotification(notification);
      }
    }
  },

  markIncomplete: instanceId =>
    set(state => ({
      choreInstances: state.choreInstances.map(ci =>
        ci.id === instanceId
          ? {
              ...ci,
              status: 'incomplete' as const,
              completedAt: null,
              approvedAt: null,
              xpAwarded: 0,
              checklistCompleted: {},
              photos: [],
              rejectionFeedback: '',
            }
          : ci
      ),
    })),

  unmarkChore: instanceId =>
    set(state => ({
      choreInstances: state.choreInstances.map(ci =>
        ci.id === instanceId ? { ...ci, status: 'incomplete' as const } : ci
      ),
    })),

  redoChore: instanceId =>
    set(state => ({
      choreInstances: state.choreInstances.map(ci =>
        ci.id === instanceId ? { ...ci, status: 'incomplete' as const, rejectionFeedback: '' } : ci
      ),
    })),

  approveChore: instanceId => {
    set(state => ({
      choreInstances: state.choreInstances.map(ci =>
        ci.id === instanceId
          ? {
              ...ci,
              status: 'approved' as const,
              approvedAt: new Date().toISOString(),
              xpAwarded: ci.rewardPoints,
            }
          : ci
      ),
    }));
    // Award +5 XP to the approving parent
    const activeProfile = useProfileStore.getState().activeProfile;
    if (activeProfile) {
      useProfileStore.getState().updateXp(activeProfile.id, 5);
    }
  },

  rejectChore: (instanceId, feedback) => {
    set(state => ({
      choreInstances: state.choreInstances.map(ci =>
        ci.id === instanceId
          ? { ...ci, status: 'rejected' as const, rejectionFeedback: feedback }
          : ci
      ),
    }));
    // Award +5 XP to the rejecting parent
    const activeProfile = useProfileStore.getState().activeProfile;
    if (activeProfile) {
      useProfileStore.getState().updateXp(activeProfile.id, 5);
    }
  },

  createChore: chore =>
    set(state => {
      const newInstances = generateOnRequestInstances(chore);
      return {
        chores: [...state.chores, chore],
        choreInstances: [...state.choreInstances, ...newInstances],
      };
    }),

  updateChore: (choreId, updates) =>
    set(state => {
      const updatedChores = state.chores.map(c => (c.id === choreId ? { ...c, ...updates } : c));
      const updated = updatedChores.find(c => c.id === choreId);
      if (!updated || updated.scheduleType !== 'on_request') {
        return { chores: updatedChores };
      }
      // For on-request chores, regenerate the pending (incomplete) instance set
      // so assignee/date/time changes propagate. Completed/approved/rejected/
      // awaiting_approval instances are preserved.
      const remainingInstances = state.choreInstances.filter(
        ci => ci.choreId !== choreId || ci.status !== 'incomplete'
      );
      const regenerated = generateOnRequestInstances(updated);
      return {
        chores: updatedChores,
        choreInstances: [...remainingInstances, ...regenerated],
      };
    }),

  deleteChore: choreId =>
    set(state => ({
      chores: state.chores.filter(c => c.id !== choreId),
    })),

  toggleAssignment: (choreId, profileId) =>
    set(state => ({
      chores: state.chores.map(c => {
        if (c.id !== choreId) return c;
        const exists = c.assignments.some(a => a.profileId === profileId);
        if (exists) {
          return {
            ...c,
            assignments: c.assignments.filter(a => a.profileId !== profileId),
          };
        }
        return {
          ...c,
          assignments: [
            ...c.assignments,
            {
              profileId,
              rotationOrder: c.assignments.length,
              timesAssigned: 0,
              lastAssigned: null,
            },
          ],
        };
      }),
    })),

  toggleChecklistItem: (instanceId, checklistItemId) =>
    set(state => ({
      choreInstances: state.choreInstances.map(ci => {
        if (ci.id !== instanceId) return ci;
        const current = ci.checklistCompleted[checklistItemId] ?? false;
        return {
          ...ci,
          checklistCompleted: {
            ...ci.checklistCompleted,
            [checklistItemId]: !current,
          },
        };
      }),
    })),

  addPhoto: (instanceId, photoUri) =>
    set(state => ({
      choreInstances: state.choreInstances.map(ci =>
        ci.id === instanceId ? { ...ci, photos: [...ci.photos, photoUri] } : ci
      ),
    })),

  removePhoto: (instanceId, photoIndex) =>
    set(state => ({
      choreInstances: state.choreInstances.map(ci =>
        ci.id === instanceId ? { ...ci, photos: ci.photos.filter((_, i) => i !== photoIndex) } : ci
      ),
    })),

  // Computed selectors
  getTodayInstances: (profileId?: string) => {
    const { choreInstances } = get();
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    return choreInstances.filter(ci => {
      if (ci.dueDate !== todayStr) return false;
      if (profileId && ci.assignedTo !== profileId) return false;
      return true;
    });
  },

  getUpcomingInstances: (profileId?: string) => {
    const { choreInstances } = get();
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const weekFromNow = format(addDays(new Date(), 7), 'yyyy-MM-dd');
    return choreInstances.filter(ci => {
      if (ci.dueDate <= todayStr || ci.dueDate > weekFromNow) return false;
      if (profileId && ci.assignedTo !== profileId) return false;
      return true;
    });
  },

  getCompletedInstances: (profileId?: string) => {
    const { choreInstances } = get();
    const sevenDaysAgo = format(subDays(new Date(), 7), 'yyyy-MM-dd');
    return choreInstances.filter(ci => {
      if (ci.status !== 'approved' && ci.status !== 'awaiting_approval') return false;
      if (ci.dueDate < sevenDaysAgo) return false;
      if (profileId && ci.assignedTo !== profileId) return false;
      return true;
    });
  },

  getInstancesForDate: (date: string) => {
    const { choreInstances } = get();
    return choreInstances.filter(ci => ci.dueDate === date);
  },

  getInstancesForProfile: (profileId: string) => {
    const { choreInstances } = get();
    return choreInstances.filter(ci => ci.assignedTo === profileId);
  },

  getInstancesForDateRange: (start: string, end: string) => {
    const { choreInstances } = get();
    return choreInstances.filter(ci => ci.dueDate >= start && ci.dueDate <= end);
  },
}));
