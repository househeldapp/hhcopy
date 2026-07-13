import type { ChoreInstance } from '../types';

// Catch-up revision (Bryson #2, parent popup): statuses the catch-up batch
// can still credit. APPROVED is final (never re-credited) and
// PENDING_REQUEST rows are kid requests, not scheduled instances — both are
// excluded here AND rejected server-side by bulk-complete's completable
// guard; this list must stay in sync with it (apps/chores/views.py).
const OPEN_STATUSES: ReadonlySet<ChoreInstance['status']> = new Set([
  'upcoming',
  'incomplete',
  'rejected',
  'awaiting_approval',
]);

/**
 * Earlier, still-open siblings of a just-completed/approved instance —
 * same (chore, assignee), strictly earlier due DATE. The backend's
 * unique(chore, assigned_to, due_date) constraint guarantees no same-date
 * siblings, so a date-only comparison is exact (ISO yyyy-MM-dd strings
 * compare correctly lexicographically).
 */
export function getEarlierOpenSiblings(
  all: ChoreInstance[],
  completed: ChoreInstance
): ChoreInstance[] {
  return all.filter(
    ci =>
      ci.id !== completed.id &&
      ci.choreId === completed.choreId &&
      ci.assignedTo === completed.assignedTo &&
      ci.dueDate < completed.dueDate &&
      OPEN_STATUSES.has(ci.status)
  );
}
