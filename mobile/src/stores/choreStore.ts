import { create } from 'zustand';
import { format, addDays, subDays, parseISO } from 'date-fns';
import { captureException } from '../services/telemetry';
import { Chore, ChoreInstance, ChoreStatus } from '../types';
import { useProfileStore } from './profileStore';
import { useAuthStore } from './authStore';
import { refreshProfilesFromServer } from './profileRefresh';
import * as choresApi from '../services/chores';

const SYNC_TAGS = { area: 'background-sync', store: 'choreStore' } as const;

// QA-6 Issue 6: statuses that keep an instance "active" — these surface in
// the Today tab even when overdue (dueDate < today), so an accepted/active
// chore can't fall through the Today/Upcoming date gap and vanish.
const ACTIVE_TODAY_STATUSES: ChoreStatus[] = ['incomplete', 'upcoming', 'awaiting_approval'];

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

export interface OverdueGroup {
  choreId: string;
  choreName: string;
  instances: ChoreInstance[];
}

/**
 * QA-9 #6+#7 (Option A — display-only). Collapse overdue instances of the same
 * recurring chore into one group keyed by choreId, so the kid's list shows one
 * expandable row per chore instead of a wall of duplicate rows. Purely a
 * display grouping — each instance stays a distinct row when expanded, and
 * completion/approval/points are unchanged. Group order follows first
 * appearance; each group's instances are sorted oldest-miss-first.
 */
export function groupOverdueByChore(instances: ChoreInstance[]): OverdueGroup[] {
  const map = new Map<string, OverdueGroup>();
  for (const inst of instances) {
    const existing = map.get(inst.choreId);
    if (existing) {
      existing.instances.push(inst);
    } else {
      map.set(inst.choreId, {
        choreId: inst.choreId,
        choreName: inst.choreName,
        instances: [inst],
      });
    }
  }
  return Array.from(map.values()).map(group => ({
    ...group,
    instances: group.instances
      .slice()
      .sort((a, b) =>
        `${a.dueDate}T${a.dueTime ?? ''}`.localeCompare(`${b.dueDate}T${b.dueTime ?? ''}`)
      ),
  }));
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------
interface ChoreState {
  chores: Chore[];
  choreInstances: ChoreInstance[];
  activeTab: 'today' | 'upcoming' | 'completed';
  sortBy: 'status' | 'room' | 'category';
  searchQuery: string;
  loading: boolean;
  // True after the first successful load — lets screens tell "never
  // fetched" from "loaded, genuinely empty" (D3, recon Class 4).
  loaded: boolean;
  // Set when a load fails; screens render an error state instead of a
  // cheerful empty one. Cleared on load start and on success.
  error: string | null;
  lastInstanceGeneration: number;

  // Actions
  load: () => Promise<void>;
  loadFromApi: () => Promise<void>;
  setActiveTab: (tab: 'today' | 'upcoming' | 'completed') => void;
  setSortBy: (sort: 'status' | 'room' | 'category') => void;
  setSearchQuery: (query: string) => void;
  completeChore: (
    instanceId: string,
    checklistCompleted: Record<string, boolean>,
    photos: string[],
    options?: { autoApprove?: boolean }
  ) => Promise<void>;
  // PR-CATCHUP: admin bulk completion of an overdue group. Returns the
  // routing counts + point totals so the caller can phrase the success toast.
  bulkCompleteOverdue: (instanceIds: string[]) => Promise<{
    credited: number;
    queued: number;
    creditedPoints: number;
    pendingPoints: number;
  }>;
  // CATCHUP-BATCH Part 2: kid "mark all done". Catch-up revision (Bryson
  // #2): the server splits on requires_approval — approval-required chores
  // queue for parent approval, no-approval chores auto-catch-up with direct
  // credit. Server still rejects proof-required chores. Returns the routing
  // counts + credited point total so the caller can phrase the toast.
  bulkSubmitOverdue: (instanceIds: string[]) => Promise<{
    queued: number;
    credited: number;
    creditedPoints: number;
  }>;
  // CATCHUP-BATCH Part 3: parent "Approve all N" over awaiting siblings.
  // Partial-failure tolerant: `failed` rows stayed un-approved server-side.
  bulkApproveChores: (instanceIds: string[]) => Promise<{
    approved: number;
    failed: number;
    points: number;
    approverXpGranted: boolean;
  }>;
  markIncomplete: (instanceId: string) => Promise<void>;
  unmarkChore: (instanceId: string) => Promise<void>;
  redoChore: (instanceId: string) => Promise<void>;
  approveChore: (instanceId: string) => Promise<void>;
  rejectChore: (instanceId: string, feedback: string) => Promise<void>;
  cancelInstance: (instanceId: string) => Promise<void>;
  selfCancelInstance: (instanceId: string, profileId: string) => Promise<void>;
  listRequestAssignments: (choreId: string) => Promise<ChoreInstance[]>;
  createRequestAssignment: (params: {
    choreId: string;
    assigneeIds: string[];
    dueDate: string;
    dueTime?: string;
    rewardPoints?: number | null;
  }) => Promise<ChoreInstance[]>;
  kidRequestChore: (choreId: string, profileId: string) => Promise<ChoreInstance>;
  acceptKidRequest: (instanceId: string, rewardPoints?: number | null) => Promise<void>;
  declineKidRequest: (instanceId: string, feedback?: string) => Promise<void>;
  createChore: (chore: Chore) => Promise<Chore>;
  updateChore: (choreId: string, updates: Partial<Chore>) => Promise<void>;
  deleteChore: (choreId: string) => Promise<void>;
  generateInstancesIfNeeded: () => Promise<void>;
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
  loaded: false,
  error: null,
  lastInstanceGeneration: 0,

  load: async () => {
    if (useAuthStore.getState().isAuthenticated) {
      await get().loadFromApi();
    }
  },

  loadFromApi: async () => {
    set({ loading: true, error: null });
    try {
      const [chores, choreInstances] = await Promise.all([
        choresApi.listChores(),
        choresApi.listInstances(),
      ]);
      set({ chores, choreInstances, loading: false, loaded: true });
    } catch (err) {
      captureException(err, { level: 'warning', tags: SYNC_TAGS });
      set({ loading: false, error: "Couldn't load your chores." });
    }
  },

  setActiveTab: tab => set({ activeTab: tab }),
  setSortBy: sort => set({ sortBy: sort }),
  setSearchQuery: query => set({ searchQuery: query }),

  completeChore: async (instanceId, checklistCompleted, photos, options) => {
    try {
      let updated = await choresApi.completeInstance(instanceId, checklistCompleted, photos);
      if (options?.autoApprove && updated.status === 'awaiting_approval') {
        const approverId = useProfileStore.getState().activeProfile?.id;
        updated = await choresApi.approveInstance(instanceId, approverId);
      }
      set(state => ({
        choreInstances: state.choreInstances.map(ci => (ci.id === instanceId ? updated : ci)),
      }));
      // Phase 3 hotfix 11 (Bug 1): no refreshProfilesFromServer here — when
      // a kid completes their own chore, the helper's checkStoredAuth() call
      // raced the local instance update and reverted status back to
      // 'incomplete' on the first tap. The API response above is the source
      // of truth. approveChore still refreshes (admin path), so XP updates
      // on actual approval continue to land.
    } catch (err) {
      console.warn('completeChore failed', err);
      throw err;
    }
  },

  bulkCompleteOverdue: async instanceIds => {
    // One atomic server call; the response carries every updated instance,
    // so the store refresh is a single map (memo-friendly: only the touched
    // instance objects change identity).
    const result = await choresApi.bulkCompleteInstances(instanceIds);
    const byId = new Map(result.instances.map(i => [i.id, i]));
    set(state => ({
      choreInstances: state.choreInstances.map(ci => byId.get(ci.id) ?? ci),
    }));
    // PR-FIX-7: point totals for the toast — credited points are the server's
    // xpAwarded; pending value is the per-instance override, else chore default.
    const creditedInstances = result.instances.filter(i => i.status === 'approved');
    const queuedInstances = result.instances.filter(i => i.status === 'awaiting_approval');
    const creditedPoints = creditedInstances.reduce((sum, i) => sum + (i.xpAwarded || 0), 0);
    const pendingPoints = queuedInstances.reduce(
      (sum, i) => sum + (i.perInstanceRewardPoints ?? i.rewardPoints ?? 0),
      0
    );
    // PR-FIX-7 symmetric refresh: the confirm dialog promises "credited right
    // away", so the visible balance must move — mirror approveChore. Runs
    // AFTER the instance map above so the response instances stay the source
    // of truth for chore state (hotfix-11 ordering). One household-wide
    // refetch covers every credited assignee, active or not (Cluster B) —
    // skipped entirely when the batch credited nothing.
    if (creditedInstances.length > 0) {
      await refreshProfilesFromServer();
    }
    return { credited: result.credited, queued: result.queued, creditedPoints, pendingPoints };
  },

  bulkSubmitOverdue: async instanceIds => {
    // Kid batch: the response instances are the source of truth for chore
    // state (completeChore's hotfix-11 rule). Catch-up revision (Bryson #2):
    // no-approval chores now direct-credit on this path.
    const result = await choresApi.bulkSubmitInstances(instanceIds);
    const byId = new Map(result.instances.map(i => [i.id, i]));
    set(state => ({
      choreInstances: state.choreInstances.map(ci => byId.get(ci.id) ?? ci),
    }));
    // xpAwarded carries the effective POINTS figure (UR #6 gotcha).
    const creditedPoints = result.instances
      .filter(i => i.status === 'approved')
      .reduce((sum, i) => sum + (i.xpAwarded || 0), 0);
    // Symmetric refresh: when the batch credited anything, the kid's balance
    // moved — mirror bulkCompleteOverdue so the visible balance updates.
    if (result.credited > 0) {
      await refreshProfilesFromServer();
    }
    return { queued: result.queued, credited: result.credited, creditedPoints };
  },

  bulkApproveChores: async instanceIds => {
    const activeProfile = useProfileStore.getState().activeProfile;
    const result = await choresApi.bulkApproveInstances(instanceIds, activeProfile?.id);
    const byId = new Map(result.approved.map(i => [i.id, i]));
    set(state => ({
      choreInstances: state.choreInstances.map(ci => byId.get(ci.id) ?? ci),
    }));
    // Symmetric refresh (Cluster B): batch approval credits assignees +
    // approver bonus — one household-wide refetch covers them all.
    if (result.approved.length > 0) {
      await refreshProfilesFromServer();
    }
    const points = result.approved.reduce((sum, i) => sum + (i.xpAwarded || 0), 0);
    return {
      approved: result.approved.length,
      failed: result.failed.length,
      points,
      approverXpGranted: result.approverXpGranted,
    };
  },

  markIncomplete: async instanceId => {
    try {
      const updated = await choresApi.markInstanceIncomplete(instanceId);
      set(state => ({
        choreInstances: state.choreInstances.map(ci => (ci.id === instanceId ? updated : ci)),
      }));
    } catch (err) {
      console.warn('markIncomplete failed', err);
      throw err;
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
      throw err;
    }
  },

  approveChore: async instanceId => {
    const activeProfile = useProfileStore.getState().activeProfile;
    try {
      const updated = await choresApi.approveInstance(instanceId, activeProfile?.id);
      set(state => ({
        choreInstances: state.choreInstances.map(ci => (ci.id === instanceId ? updated : ci)),
      }));
      // Approval credits the ASSIGNEE while the approver is active — refresh
      // must run regardless of who is active (Cluster B). Re-pointing the
      // active profile also freshens the approver's +5 XP bonus.
      await refreshProfilesFromServer();
    } catch (err) {
      console.warn('approveChore failed', err);
      throw err;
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
      throw err;
    }
  },

  cancelInstance: async instanceId => {
    try {
      await choresApi.cancelInstance(instanceId);
      set(state => ({
        choreInstances: state.choreInstances.filter(ci => ci.id !== instanceId),
      }));
    } catch (err) {
      console.warn('cancelInstance failed', err);
      throw err;
    }
  },

  selfCancelInstance: async (instanceId, profileId) => {
    try {
      await choresApi.selfCancelInstance(instanceId, profileId);
      set(state => ({
        choreInstances: state.choreInstances.filter(ci => ci.id !== instanceId),
      }));
    } catch (err) {
      console.warn('selfCancelInstance failed', err);
      throw err;
    }
  },

  listRequestAssignments: async choreId => {
    try {
      const items = await choresApi.listRequestAssignments(choreId);
      set(state => {
        const keep = state.choreInstances.filter(
          ci => ci.choreId !== choreId || !items.find(x => x.id === ci.id)
        );
        return { choreInstances: [...keep, ...items] };
      });
      return items;
    } catch (err) {
      console.warn('listRequestAssignments failed', err);
      return [];
    }
  },

  createRequestAssignment: async params => {
    try {
      const created = await choresApi.createRequestAssignment(params);
      set(state => ({ choreInstances: [...state.choreInstances, ...created] }));
      if (params.rewardPoints != null) {
        set(state => ({
          chores: state.chores.map(c =>
            c.id === params.choreId ? { ...c, defaultRequestPoints: params.rewardPoints! } : c
          ),
        }));
      }
      return created;
    } catch (err) {
      console.warn('createRequestAssignment failed', err);
      throw err;
    }
  },

  kidRequestChore: async (choreId, profileId) => {
    try {
      const created = await choresApi.kidRequestChore(choreId, profileId);
      set(state => ({ choreInstances: [...state.choreInstances, created] }));
      return created;
    } catch (err) {
      console.warn('kidRequestChore failed', err);
      throw err;
    }
  },

  acceptKidRequest: async (instanceId, rewardPoints) => {
    try {
      const updated = await choresApi.acceptKidRequest(instanceId, rewardPoints);
      set(state => ({
        choreInstances: state.choreInstances.map(ci => (ci.id === instanceId ? updated : ci)),
      }));
    } catch (err) {
      console.warn('acceptKidRequest failed', err);
      throw err;
    }
  },

  declineKidRequest: async (instanceId, feedback) => {
    try {
      await choresApi.declineKidRequest(instanceId, feedback);
      set(state => ({
        choreInstances: state.choreInstances.filter(ci => ci.id !== instanceId),
      }));
    } catch (err) {
      console.warn('declineKidRequest failed', err);
      throw err;
    }
  },

  createChore: async chore => {
    try {
      const created = await choresApi.createChore(chore);
      set(state => ({
        chores: [...state.chores, created],
      }));
      // Perf #3: resolve NOW — the optimistic push above already makes the
      // UI correct, so the caller's toast/nav must not wait for the full
      // refetch (two page_size=500 GETs) + self-heal. Both run un-awaited
      // as background reconciliation: loadFromApi pulls the
      // backend-generated instances (harmlessly overwriting the push), and
      // generateInstancesIfNeeded self-heals if perform_create silently
      // failed to generate (caught + logged server-side, not surfaced).
      // Neither rejects — both swallow their own failures into store
      // state/console — so this floating chain cannot produce an
      // unhandled rejection.
      void (async () => {
        await get().loadFromApi();
        await get().generateInstancesIfNeeded();
      })();
      return created;
    } catch (err) {
      // Re-throw so the caller (admin chore-create) surfaces the specific
      // backend error message (e.g. "A chore with this name already exists
      // in your household.") via apiErrorAlert. The POST is still awaited
      // above, so failures land here unchanged — only the post-success
      // refetch went non-blocking.
      console.warn('createChore failed', err);
      throw err;
    }
  },

  updateChore: async (choreId, updates) => {
    try {
      const updated = await choresApi.updateChore(choreId, updates);
      set(state => ({
        chores: state.chores.map(c => (c.id === choreId ? updated : c)),
      }));
    } catch (err) {
      console.warn('updateChore failed', err);
      throw err;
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
      throw err;
    }
  },

  // Self-healing: when the daily cron isn't running, the backend can have
  // a gap of zero instances for today onward. Detect that and trigger the
  // backend's generate-instances endpoint, then reload. Silent on failure;
  // never blocks the UI. Idempotent on the backend.
  //
  // Gating: skip if there are already future instances AND the last
  // generation ran within the last 6 hours. Otherwise run, so a chore
  // that silently failed to generate at create time still gets healed
  // even if other chores already cover the future-instance check.
  generateInstancesIfNeeded: async () => {
    const { choreInstances, lastInstanceGeneration } = get();
    const today = format(new Date(), 'yyyy-MM-dd');
    const hasAnyFutureInstances = choreInstances.some(ci => ci.dueDate >= today);
    const sixHours = 6 * 60 * 60 * 1000;
    const stale = Date.now() - lastInstanceGeneration > sixHours;

    if (hasAnyFutureInstances && !stale) return;

    try {
      await choresApi.triggerInstanceGeneration();
      set({ lastInstanceGeneration: Date.now() });
      await get().loadFromApi();
    } catch (err) {
      console.warn('generateInstancesIfNeeded failed', err);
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
      if (profileId && ci.assignedTo !== profileId) return false;
      // Due today: show regardless of status (preserves approved/rejected
      // -today so "all done" + redo prompts still work).
      if (ci.dueDate === todayStr) return true;
      // QA-6 Issue 6: overdue-but-still-active instances also surface in
      // Today. Without this, an active chore whose dueDate is in the past
      // (e.g. an accepted on-request request made on a prior day, or a
      // timezone-skewed due_date) fell through every kid tab — Today
      // required ==today, Upcoming required >today — and vanished.
      if (ci.dueDate < todayStr && ACTIVE_TODAY_STATUSES.includes(ci.status)) return true;
      return false;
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
