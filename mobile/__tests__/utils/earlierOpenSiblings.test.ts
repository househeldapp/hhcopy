/**
 * Catch-up revision (Bryson #2, parent popup) — sibling detection for the
 * "catch up X instances?" offer. Scope is (chore, assignee) with a strictly
 * earlier due DATE (the backend's unique(chore, assigned_to, due_date)
 * constraint rules out same-date siblings). APPROVED is final and
 * PENDING_REQUEST rows aren't scheduled instances — both excluded, matching
 * bulk-complete's server-side completable guard.
 */
import { getEarlierOpenSiblings } from '../../src/utils/earlierOpenSiblings';
import type { ChoreInstance } from '../../src/types';

const mk = (over: Partial<ChoreInstance>): ChoreInstance =>
  ({
    id: 'x',
    choreId: 'c1',
    choreName: 'Trash',
    assignedTo: 'kid1',
    dueDate: '2026-07-10',
    status: 'incomplete',
    ...over,
  }) as ChoreInstance;

const anchor = mk({ id: 'anchor', dueDate: '2026-07-10', status: 'approved' });

describe('getEarlierOpenSiblings', () => {
  it('finds earlier open siblings of the same (chore, kid) across open statuses', () => {
    const all = [
      anchor,
      mk({ id: 'a', dueDate: '2026-07-07', status: 'incomplete' }),
      mk({ id: 'b', dueDate: '2026-07-08', status: 'upcoming' }),
      mk({ id: 'c', dueDate: '2026-07-09', status: 'awaiting_approval' }),
      mk({ id: 'd', dueDate: '2026-07-06', status: 'rejected' }),
    ];
    expect(getEarlierOpenSiblings(all, anchor).map(ci => ci.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('skips APPROVED (finality) and pending_request rows', () => {
    const all = [
      anchor,
      mk({ id: 'final', dueDate: '2026-07-08', status: 'approved' }),
      mk({ id: 'req', dueDate: '2026-07-07', status: 'pending_request' }),
    ];
    expect(getEarlierOpenSiblings(all, anchor)).toEqual([]);
  });

  it('ignores later siblings, other chores, and other assignees', () => {
    const all = [
      anchor,
      mk({ id: 'later', dueDate: '2026-07-11' }),
      mk({ id: 'otherChore', choreId: 'c2', dueDate: '2026-07-08' }),
      mk({ id: 'otherKid', assignedTo: 'kid2', dueDate: '2026-07-08' }),
    ];
    expect(getEarlierOpenSiblings(all, anchor)).toEqual([]);
  });

  it('never returns the completed instance itself', () => {
    expect(getEarlierOpenSiblings([anchor], anchor)).toEqual([]);
  });
});
