/**
 * QA-6 Issue 6 — getTodayInstances must surface a kid's active chores so an
 * accepted request can't vanish:
 *  - same-day accepted (incomplete, due today) shows
 *  - overdue-but-active (incomplete, due in the past) shows (the date-gap fix)
 *  - overdue non-active (approved in the past) does NOT show
 *  - other kids' instances are excluded
 */
import { format, subDays } from 'date-fns';

import { useChoreStore } from '../../src/stores/choreStore';
import type { ChoreInstance } from '../../src/types';

const today = format(new Date(), 'yyyy-MM-dd');
const yesterday = format(subDays(new Date(), 1), 'yyyy-MM-dd');

const inst = (over: Partial<ChoreInstance>): ChoreInstance =>
  ({
    id: 'i',
    choreId: 'c',
    assignedTo: 'kid-1',
    status: 'incomplete',
    dueDate: today,
    dueTime: '17:00',
    photos: [],
    ...over,
  }) as unknown as ChoreInstance;

describe('getTodayInstances (QA-6 Issue 6)', () => {
  it('includes same-day accepted + overdue-active, excludes overdue-approved + other kids', () => {
    useChoreStore.setState({
      choreInstances: [
        inst({ id: 'same-day', dueDate: today, status: 'incomplete' }),
        inst({ id: 'overdue-active', dueDate: yesterday, status: 'incomplete' }),
        inst({ id: 'overdue-approved', dueDate: yesterday, status: 'approved' }),
        inst({ id: 'other-kid', dueDate: today, assignedTo: 'kid-2' }),
      ],
    });

    const ids = useChoreStore
      .getState()
      .getTodayInstances('kid-1')
      .map(i => i.id);

    expect(ids).toContain('same-day'); // same-day accept appears
    expect(ids).toContain('overdue-active'); // date-gap fix: active past-due appears
    expect(ids).not.toContain('overdue-approved'); // past-due, not active → excluded
    expect(ids).not.toContain('other-kid'); // wrong assignee → excluded
  });
});
