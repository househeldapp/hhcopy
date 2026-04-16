import { create } from 'zustand';
import { format, addDays, subDays, parseISO } from 'date-fns';
import { Chore, ChoreInstance, ChoreStatus } from '../types';
import { mockChores, mockChoreInstances } from '../mocks/chores';
import { useProfileStore } from './profileStore';
import * as choresApi from '../services/chores';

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
// Store
// ---------------------------------------------------------------------------
interface ChoreState {
  chores: Chore[];
  choreInstances: ChoreInstance[];
  activeTab: 'today' | 'upcoming' | 'completed';
  sortBy: 'status' | 'room' | 'category' | 'all';
  searchQuery: string;
  loading: boolean;

  // Actions
  loadMockData: () => void;
  loadFromApi: () => Promise<void>;
  setActiveTab: (tab: 'today' | 'upcoming' | 'completed') => void;
  setSortBy: (sort: 'status' | 'room' | 'category' | 'all') => void;
  setSearchQuery: (query: string) => void;
  completeChore: (
    instanceId: string,
    checklistCompleted: Record<string, boolean>,
    photos: string[]
  ) => Promise<void>;
  markIncomplete: (instanceId: string) => Promise<void>;
  unmarkChore: (instanceId: string) => Promise<void>;
  redoChore: (instanceId: string) => Promise<void>;
  approveChore: (instanceId: string) => Promise<void>;
  rejectChore: (instanceId: string, feedback: string) => Promise<void>;
  createChore: (chore: Chore) => Promise<Chore | null>;
  updateChore: (choreId: string, updates: Partial<Chore>) => Promise<void>;
  deleteChore: (choreId: string) => Promise<void>;
  toggleAssignment: (choreId: string, profileId: string) => Promise<void>;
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
  loading: false,

  loadMockData: () => {
    // Fallback only — use loadFromApi() in production.
    const { chores } = get();
    if (chores.length > 0) return;
    set({
      chores: mockChores as Chore[],
      choreInstances: mockChoreInstances as ChoreInstance[],
    });
  },

  loadFromApi: async () => {
    set({ loading: true });
    try {
      const [chores, choreInstances] = await Promise.all([
        choresApi.listChores(),
        choresApi.listInstances(),
      ]);
      set({ chores, choreInstances, loading: false });
    } catch {
      set({ loading: false });
    }
  },

  setActiveTab: tab => set({ activeTab: tab }),
  setSortBy: sort => set({ sortBy: sort }),
  setSearchQuery: query => set({ searchQuery: query }),

  completeChore: async (instanceId, checklistCompleted, photos) => {
    try {
      const updated = await choresApi.completeInstance(instanceId, checklistCompleted, photos);
      set(state => ({
        choreInstances: state.choreInstances.map(ci => (ci.id === instanceId ? updated : ci)),
      }));
      // Refresh the affected profile to pick up XP/points changes
      await refreshActiveProfileIfMatch(updated.assignedTo);
    } catch (err) {
      console.warn('completeChore failed', err);
    }
  },

  markIncomplete: async instanceId => {
    try {
      const updated = await choresApi.markInstanceIncomplete(instanceId);
      set(state => ({
        choreInstances: state.choreInstances.map(ci => (ci.id === instanceId ? updated : ci)),
      }));
    } catch (err) {
      console.warn('markIncomplete failed', err);
    }
  },

  unmarkChore: async instanceId => {
    return get().markIncomplete(instanceId);
  },

  redoChore: async instanceId => {
    try {
      const updated = await choresApi.redoInstance(instanceId);
      set(state => ({
        choreInstances: state.choreInstances.map(ci => (ci.id === instanceId ? updated : ci)),
      }));
    } catch (err) {
      console.warn('redoChore failed', err);
    }
  },

  approveChore: async instanceId => {
    const activeProfile = useProfileStore.getState().activeProfile;
    try {
      const updated = await choresApi.approveInstance(instanceId, activeProfile?.id);
      set(state => ({
        choreInstances: state.choreInstances.map(ci => (ci.id === instanceId ? updated : ci)),
      }));
      await refreshActiveProfileIfMatch(updated.assignedTo);
    } catch (err) {
      console.warn('approveChore failed', err);
    }
  },

  rejectChore: async (instanceId, feedback) => {
    try {
      const updated = await choresApi.rejectInstance(instanceId, feedback);
      set(state => ({
        choreInstances: state.choreInstances.map(ci => (ci.id === instanceId ? updated : ci)),
      }));
    } catch (err) {
      console.warn('rejectChore failed', err);
    }
  },

  createChore: async chore => {
    try {
      const created = await choresApi.createChore(chore);
      let newInstances: ChoreInstance[] = [];
      // On-request chores with a date generate instances server-side
      if (created.scheduleType === 'on_request' && created.oneTimeDate && created.assignments.length > 0) {
        try {
          newInstances = await choresApi.generateOnRequestInstances(created.id, created.oneTimeDate);
        } catch (err) {
          console.warn('generateOnRequestInstances failed', err);
        }
      }
      set(state => ({
        chores: [...state.chores, created],
        choreInstances: [...state.choreInstances, ...newInstances],
      }));
      return created;
    } catch (err) {
      console.warn('createChore failed', err);
      return null;
    }
  },

  updateChore: async (choreId, updates) => {
    try {
      const updated = await choresApi.updateChore(choreId, updates);
      set(state => ({
        chores: state.chores.map(c => (c.id === choreId ? updated : c)),
      }));
      // For on-request chores with date changes, regenerate pending instances
      if (
        updated.scheduleType === 'on_request' &&
        updated.oneTimeDate &&
        updated.assignments.length > 0
      ) {
        const existing = get().choreInstances.filter(
          ci => ci.choreId !== choreId || ci.status !== 'incomplete'
        );
        try {
          const newInstances = await choresApi.generateOnRequestInstances(
            choreId,
            updated.oneTimeDate
          );
          set({ choreInstances: [...existing, ...newInstances] });
        } catch {
          // ignore
        }
      }
    } catch (err) {
      console.warn('updateChore failed', err);
    }
  },

  deleteChore: async choreId => {
    try {
      await choresApi.deleteChore(choreId);
      set(state => ({
        chores: state.chores.filter(c => c.id !== choreId),
        choreInstances: state.choreInstances.filter(ci => ci.choreId !== choreId),
      }));
    } catch (err) {
      console.warn('deleteChore failed', err);
    }
  },

  toggleAssignment: async (choreId, profileId) => {
    const chore = get().chores.find(c => c.id === choreId);
    if (!chore) return;
    const exists = chore.assignments.some(a => a.profileId === profileId);
    const newAssignments = exists
      ? chore.assignments.filter(a => a.profileId !== profileId)
      : [
          ...chore.assignments,
          {
            profileId,
            rotationOrder: chore.assignments.length,
            timesAssigned: 0,
            lastAssigned: null,
          },
        ];
    await get().updateChore(choreId, { assignments: newAssignments });
  },

  // Purely local — checklist state doesn't hit backend until complete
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

// Helper: refresh the active profile from /auth/me/ after an XP/points event.
// Avoids import cycles by lazy-requiring authStore.
async function refreshActiveProfileIfMatch(assigneeId: string): Promise<void> {
  const activeProfile = useProfileStore.getState().activeProfile;
  if (!activeProfile) return;
  if (activeProfile.id !== assigneeId) return;
  try {
    const { useAuthStore } = await import('./authStore');
    await useAuthStore.getState().checkStoredAuth();
    // Re-sync activeProfile from the updated profiles list
    const updated = useProfileStore.getState().profiles.find(p => p.id === assigneeId);
    if (updated) useProfileStore.getState().setActiveProfile(updated);
  } catch {
    // best-effort
  }
}
