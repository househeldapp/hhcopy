import { api } from './api';
import type { Chore, ChoreInstance, ChoreStatus, ChecklistItem, ChoreAssignment } from '../types';

// ---------- Backend DTOs ----------

interface ApiChecklistItem {
  id: string;
  description: string;
  order: number;
}

interface ApiChoreAssignment {
  id: string;
  profile: string;
  rotation_order: number;
  times_assigned: number;
  last_assigned: string | null;
}

interface ApiChore {
  id: string;
  household: string;
  name: string;
  description: string;
  icon: string;
  effort_level: 1 | 2 | 3;
  reward_points: number;
  default_request_points: number;
  requires_photo: boolean;
  requires_approval: boolean;
  schedule_type: 'recurring' | 'on_request';
  recurrence_pattern: '' | 'daily' | 'weekly' | 'monthly' | 'custom';
  recurrence_days: number[];
  monthly_days: number[];
  monthly_rules: { ordinal: number; dayOfWeek: number }[];
  recurrence_interval: number;
  start_date: string | null;
  never_recur: boolean;
  complete_by_time: string;
  one_time_date: string | null;
  reminder_interval: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'never';
  last_on_request_reminder: string | null;
  room: string;
  category: string;
  is_active: boolean;
  created_at: string;
  checklist: ApiChecklistItem[];
  assignments: ApiChoreAssignment[];
  status_summary:
    | { state: 'upcoming'; days_to_due: number }
    | { state: 'assigned'; assignee_names: string[] }
    | { state: 'needs_assignment'; days_overdue: number }
    | null;
}

interface ApiChoreInstance {
  id: string;
  chore: string;
  chore_name: string;
  chore_description: string;
  icon: string;
  effort_level: 1 | 2 | 3;
  reward_points: number;
  requires_photo: boolean;
  requires_approval: boolean;
  assigned_to: string;
  due_date: string;
  due_time: string;
  status: ChoreStatus;
  started_at: string | null;
  completed_at: string | null;
  approved_at: string | null;
  approved_by: string | null;
  checklist: ApiChecklistItem[];
  checklist_completed: Record<string, boolean>;
  photos: string[];
  rejection_feedback: string;
  xp_awarded: number;
  current_streak: number;
  room: string;
  category: string;
  created_at: string;
  per_instance_reward_points: number | null;
  requested_by: string | null;
}

// ---------- Mappers ----------

function mapChecklistItem(it: ApiChecklistItem): ChecklistItem {
  return { id: it.id, description: it.description, order: it.order };
}

function mapAssignment(a: ApiChoreAssignment): ChoreAssignment {
  return {
    profileId: a.profile,
    rotationOrder: a.rotation_order,
    timesAssigned: a.times_assigned,
    lastAssigned: a.last_assigned,
  };
}

export function mapApiChoreToChore(c: ApiChore): Chore {
  return {
    id: c.id,
    name: c.name,
    icon: c.icon || null,
    description: c.description,
    effortLevel: c.effort_level,
    rewardPoints: c.reward_points,
    defaultRequestPoints: c.default_request_points ?? 0,
    requiresPhoto: c.requires_photo,
    requiresApproval: c.requires_approval,
    scheduleType: c.schedule_type,
    recurrencePattern: (c.recurrence_pattern || null) as Chore['recurrencePattern'],
    recurrenceDays: c.recurrence_days,
    monthlyDays: c.monthly_days,
    monthlyRules: c.monthly_rules,
    recurrenceInterval: c.recurrence_interval,
    startDate: c.start_date,
    neverRecur: c.never_recur,
    completeByTime: c.complete_by_time.slice(0, 5),
    oneTimeDate: c.one_time_date,
    reminderInterval: c.reminder_interval ?? 'weekly',
    room: c.room,
    category: c.category,
    isActive: c.is_active,
    checklist: c.checklist.map(mapChecklistItem),
    assignments: c.assignments.map(mapAssignment),
    createdAt: c.created_at,
    statusSummary: c.status_summary
      ? c.status_summary.state === 'upcoming'
        ? { state: 'upcoming', daysToDue: c.status_summary.days_to_due }
        : c.status_summary.state === 'assigned'
          ? { state: 'assigned', assigneeNames: c.status_summary.assignee_names }
          : { state: 'needs_assignment', daysOverdue: c.status_summary.days_overdue }
      : null,
  };
}

export function mapApiInstanceToInstance(i: ApiChoreInstance): ChoreInstance {
  return {
    id: i.id,
    choreId: i.chore,
    choreName: i.chore_name,
    choreDescription: i.chore_description,
    icon: i.icon || null,
    effortLevel: i.effort_level,
    rewardPoints: i.reward_points,
    requiresPhoto: i.requires_photo,
    requiresApproval: i.requires_approval,
    assignedTo: i.assigned_to,
    dueDate: i.due_date,
    dueTime: i.due_time.slice(0, 5),
    status: i.status,
    room: i.room,
    category: i.category,
    checklist: i.checklist.map(mapChecklistItem),
    checklistCompleted: i.checklist_completed,
    photos: i.photos,
    rejectionFeedback: i.rejection_feedback,
    xpAwarded: i.xp_awarded,
    completedAt: i.completed_at,
    approvedAt: i.approved_at,
    currentStreak: i.current_streak,
    perInstanceRewardPoints: i.per_instance_reward_points,
    requestedBy: i.requested_by,
  };
}

// Pagination wrapper
interface Paginated<T> {
  results: T[];
  count: number;
  next: string | null;
  previous: string | null;
}

async function getAll<T>(path: string, params?: Record<string, string>): Promise<T[]> {
  // Request a big page so all rows land in a single round-trip. Otherwise
  // today's chores (which sort to the end by due_date) fall off the first
  // page for households with >20 instances of history.
  const results: T[] = [];
  let pageNumber = 1;
  // Loop as a safety net in case a household ever exceeds 500 rows.
  for (;;) {
    const resp = await api.get<Paginated<T>>(path, {
      params: { page_size: '500', page: String(pageNumber), ...(params ?? {}) },
    });
    results.push(...resp.data.results);
    if (!resp.data.next) break;
    pageNumber += 1;
  }
  return results;
}

// ---------- Chore CRUD ----------

export async function listChores(): Promise<Chore[]> {
  const results = await getAll<ApiChore>('/chores/');
  return results.map(mapApiChoreToChore);
}

interface ChorePayload {
  name: string;
  description?: string;
  icon?: string;
  effort_level?: number;
  reward_points?: number;
  default_request_points?: number;
  requires_photo?: boolean;
  requires_approval?: boolean;
  schedule_type: 'recurring' | 'on_request';
  recurrence_pattern?: string;
  recurrence_days?: number[];
  monthly_days?: number[];
  monthly_rules?: { ordinal: number; dayOfWeek: number }[];
  recurrence_interval?: number;
  complete_by_time?: string;
  one_time_date?: string | null;
  reminder_interval?: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'never';
  room?: string;
  category?: string;
  checklist?: { description: string; order: number }[];
  assignments?: { profile_id: string; rotation_order?: number }[];
}

export function choreToPayload(chore: Partial<Chore>): ChorePayload {
  return {
    name: chore.name ?? '',
    description: chore.description,
    icon: chore.icon ?? undefined,
    effort_level: chore.effortLevel,
    reward_points: chore.rewardPoints,
    default_request_points: chore.defaultRequestPoints,
    requires_photo: chore.requiresPhoto,
    requires_approval: chore.requiresApproval,
    schedule_type: chore.scheduleType as 'recurring' | 'on_request',
    recurrence_pattern: chore.recurrencePattern ?? '',
    recurrence_days: chore.recurrenceDays,
    monthly_days: chore.monthlyDays,
    monthly_rules: chore.monthlyRules,
    recurrence_interval: chore.recurrenceInterval,
    complete_by_time: chore.completeByTime,
    one_time_date: chore.oneTimeDate ?? null,
    reminder_interval: chore.reminderInterval,
    room: chore.room,
    category: chore.category,
    checklist: chore.checklist?.map(c => ({ description: c.description, order: c.order })),
    assignments: chore.assignments?.map(a => ({
      profile_id: a.profileId,
      rotation_order: a.rotationOrder,
    })),
  };
}

export async function createChore(chore: Chore): Promise<Chore> {
  const resp = await api.post<ApiChore>('/chores/', choreToPayload(chore));
  return mapApiChoreToChore(resp.data);
}

// Chore field → API field for a PATCH.
const CHORE_PATCH_FIELDS = {
  name: 'name',
  description: 'description',
  icon: 'icon',
  effortLevel: 'effort_level',
  rewardPoints: 'reward_points',
  defaultRequestPoints: 'default_request_points',
  requiresPhoto: 'requires_photo',
  requiresApproval: 'requires_approval',
  scheduleType: 'schedule_type',
  recurrencePattern: 'recurrence_pattern',
  recurrenceDays: 'recurrence_days',
  monthlyDays: 'monthly_days',
  monthlyRules: 'monthly_rules',
  recurrenceInterval: 'recurrence_interval',
  startDate: 'start_date',
  neverRecur: 'never_recur',
  completeByTime: 'complete_by_time',
  oneTimeDate: 'one_time_date',
  reminderInterval: 'reminder_interval',
  room: 'room',
  category: 'category',
  checklist: 'checklist',
  assignments: 'assignments',
  isActive: 'is_active',
} as const satisfies Partial<Record<keyof Chore, string>>;

/**
 * Only the fields the caller passed (sweep S-33 / S-20). PATCH used to go
 * through choreToPayload, which fills every absent field with a default:
 * Pause sent `{name: '', recurrence_pattern: '', ...}` and no `is_active` at
 * all, the Assign grid did the same around `assignments`, and the server
 * rejected the blank name — so neither could ever save. It also never mapped
 * start_date / never_recur / is_active, so Edit Chore's start date was dropped.
 */
export function choreToPatch(updates: Partial<Chore>): Record<string, unknown> {
  const mapped: Record<string, unknown> = {
    ...choreToPayload(updates),
    start_date: updates.startDate,
    never_recur: updates.neverRecur,
    is_active: updates.isActive,
  };
  const patch: Record<string, unknown> = {};
  for (const [field, apiField] of Object.entries(CHORE_PATCH_FIELDS)) {
    if (field in updates) patch[apiField] = mapped[apiField];
  }
  return patch;
}

export async function updateChore(id: string, updates: Partial<Chore>): Promise<Chore> {
  const resp = await api.patch<ApiChore>(`/chores/${id}/`, choreToPatch(updates));
  return mapApiChoreToChore(resp.data);
}

export async function deleteChore(id: string): Promise<void> {
  await api.delete(`/chores/${id}/`);
}

export async function generateOnRequestInstances(
  choreId: string,
  dueDate: string
): Promise<ChoreInstance[]> {
  const resp = await api.post<ApiChoreInstance[]>(`/chores/${choreId}/generate-on-request/`, {
    due_date: dueDate,
  });
  return resp.data.map(mapApiInstanceToInstance);
}

interface GenerateInstancesResponse {
  created: number;
  errors: string[];
  start_date: string;
  end_date: string;
}

// Self-healing trigger — backend regenerates the next 30 days of recurring
// instances across the household. Idempotent; safe to call repeatedly.
export async function triggerInstanceGeneration(): Promise<GenerateInstancesResponse> {
  const resp = await api.post<GenerateInstancesResponse>('/chores/generate-instances/', {});
  return resp.data;
}

// ---------- Instance CRUD ----------

export async function listInstances(params?: {
  profile?: string;
  status?: string;
  start?: string;
  end?: string;
}): Promise<ChoreInstance[]> {
  const results = await getAll<ApiChoreInstance>('/chores/instances/', params);
  return results.map(mapApiInstanceToInstance);
}

export async function completeInstance(
  id: string,
  checklistCompleted: Record<string, boolean>,
  photos: string[]
): Promise<ChoreInstance> {
  const resp = await api.post<ApiChoreInstance>(`/chores/instances/${id}/complete/`, {
    checklist_completed: checklistCompleted,
    photos,
  });
  return mapApiInstanceToInstance(resp.data);
}

export interface BulkCompleteResult {
  credited: number;
  queued: number;
  instances: ChoreInstance[];
}

// PR-CATCHUP: admin-only atomic bulk completion of missed instances. The
// server routes per-instance (requires_approval -> parent queue, else direct
// credit) and sends ONE group notification for the whole catch-up.
export async function bulkCompleteInstances(instanceIds: string[]): Promise<BulkCompleteResult> {
  const resp = await api.post<{
    credited: number;
    queued: number;
    instances: ApiChoreInstance[];
  }>('/chores/instances/bulk-complete/', { instance_ids: instanceIds });
  return {
    credited: resp.data.credited,
    queued: resp.data.queued,
    instances: resp.data.instances.map(mapApiInstanceToInstance),
  };
}

export interface BulkSubmitResult {
  queued: number;
  credited: number;
  instances: ChoreInstance[];
}

// CATCHUP-BATCH Part 2: kid "mark all done" — batches missed instances (no
// admin token). Catch-up revision (Bryson #2): the server splits on
// requires_approval — approval-required chores queue for parent approval,
// no-approval chores auto-catch-up with direct credit (`credited`), matching
// the per-instance complete() routing. The server rejects photo/checklist-
// proof chores outright (option b) — the client only offers the affordance
// for proof-free groups, this is the backstop.
export async function bulkSubmitInstances(instanceIds: string[]): Promise<BulkSubmitResult> {
  const resp = await api.post<{
    queued: number;
    credited?: number;
    instances: ApiChoreInstance[];
  }>('/chores/instances/bulk-submit/', { instance_ids: instanceIds });
  return {
    queued: resp.data.queued,
    // Tolerate a not-yet-updated server that omits the field.
    credited: resp.data.credited ?? 0,
    instances: resp.data.instances.map(mapApiInstanceToInstance),
  };
}

export interface BulkApproveResult {
  approved: ChoreInstance[];
  failed: { id: string; detail: string }[];
}

// CATCHUP-BATCH Part 3: parent "Approve all N" — batch approval with
// per-instance failure tolerance server-side (a stale row fails alone; the
// rest still credit).
//
// ★ XP engine: the response no longer carries `approver_xp_granted` — the
// flat approver bonus is retired. Dropped from the result type rather than
// kept as an always-false field, so nothing can read it and mirror XP again.
export async function bulkApproveInstances(
  instanceIds: string[],
  approverProfileId?: string
): Promise<BulkApproveResult> {
  const resp = await api.post<{
    approved: ApiChoreInstance[];
    failed: { id: string; detail: string }[];
  }>('/chores/instances/bulk-approve/', {
    instance_ids: instanceIds,
    approver_profile_id: approverProfileId,
  });
  return {
    approved: resp.data.approved.map(mapApiInstanceToInstance),
    failed: resp.data.failed,
  };
}

export async function approveInstance(
  id: string,
  approverProfileId?: string
): Promise<ChoreInstance> {
  const resp = await api.post<ApiChoreInstance>(`/chores/instances/${id}/approve/`, {
    approver_profile_id: approverProfileId,
  });
  return mapApiInstanceToInstance(resp.data);
}

export async function rejectInstance(id: string, feedback: string): Promise<ChoreInstance> {
  const resp = await api.post<ApiChoreInstance>(`/chores/instances/${id}/reject/`, {
    feedback,
  });
  return mapApiInstanceToInstance(resp.data);
}

export async function markInstanceIncomplete(id: string): Promise<ChoreInstance> {
  const resp = await api.post<ApiChoreInstance>(`/chores/instances/${id}/mark-incomplete/`);
  return mapApiInstanceToInstance(resp.data);
}

export async function redoInstance(id: string): Promise<ChoreInstance> {
  const resp = await api.post<ApiChoreInstance>(`/chores/instances/${id}/redo/`);
  return mapApiInstanceToInstance(resp.data);
}

// ---------- On-request / request-assignment endpoints ----------

export async function listRequestAssignments(choreId: string): Promise<ChoreInstance[]> {
  const resp = await api.get<ApiChoreInstance[]>(`/chores/${choreId}/request-assignments/`);
  return resp.data.map(mapApiInstanceToInstance);
}

export async function createRequestAssignment(params: {
  choreId: string;
  assigneeIds: string[];
  dueDate: string;
  dueTime?: string;
  rewardPoints?: number | null;
}): Promise<ChoreInstance[]> {
  const resp = await api.post<ApiChoreInstance[]>(
    `/chores/${params.choreId}/request-assignments/`,
    {
      assignee_ids: params.assigneeIds,
      due_date: params.dueDate,
      due_time: params.dueTime,
      reward_points: params.rewardPoints ?? null,
    }
  );
  return resp.data.map(mapApiInstanceToInstance);
}

export async function cancelInstance(id: string): Promise<void> {
  await api.post(`/chores/instances/${id}/cancel/`);
}

// QA Wave 3 Phase 1b #13: kid-initiated cancel of their own pending request.
// Hits a different backend endpoint than cancelInstance() — this one is NOT
// admin-gated, so the PIN re-prompt interceptor stays out of the way. Backend
// verifies profile_id belongs to the household AND matches instance.assigned_to
// AND that status == PENDING_REQUEST before deleting.
export async function selfCancelInstance(id: string, profileId: string): Promise<void> {
  await api.post(`/chores/instances/${id}/self-cancel/`, {
    profile_id: profileId,
  });
}

export async function kidRequestChore(choreId: string, profileId: string): Promise<ChoreInstance> {
  const resp = await api.post<ApiChoreInstance>(`/chores/${choreId}/kid-request/`, {
    profile_id: profileId,
  });
  return mapApiInstanceToInstance(resp.data);
}

export async function acceptKidRequest(
  instanceId: string,
  rewardPoints?: number | null
): Promise<ChoreInstance> {
  const resp = await api.post<ApiChoreInstance>(`/chores/instances/${instanceId}/accept-request/`, {
    reward_points: rewardPoints ?? null,
  });
  return mapApiInstanceToInstance(resp.data);
}

export async function declineKidRequest(instanceId: string, feedback?: string): Promise<void> {
  await api.post(`/chores/instances/${instanceId}/decline-request/`, {
    feedback: feedback ?? '',
  });
}
