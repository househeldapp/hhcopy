/**
 * QA-9 #6+#7 (Option A, display-only) — overdue instances of the SAME recurring
 * chore collapse into one group so the kid's list isn't a wall of duplicate
 * rows. Grouping is by choreId; each group's instances stay individually
 * intact (completion/approval/points unchanged — purely a display grouping).
 */
import { groupOverdueByChore } from '../../src/stores/choreStore';
import type { ChoreInstance } from '../../src/types';

function inst(over: Partial<ChoreInstance>): ChoreInstance {
  return {
    id: Math.random().toString(36).slice(2),
    choreId: 'c1',
    choreName: 'Trash',
    assignedTo: 'kid1',
    status: 'incomplete',
    dueDate: '2026-06-01',
    dueTime: '23:59',
    rewardPoints: 5,
    ...over,
  } as ChoreInstance;
}

describe('groupOverdueByChore (QA-9 #6+#7)', () => {
  it('collapses multiple overdue instances of the same chore into one group', () => {
    const groups = groupOverdueByChore([
      inst({ choreId: 'c1', choreName: 'Trash', dueDate: '2026-06-03' }),
      inst({ choreId: 'c1', choreName: 'Trash', dueDate: '2026-06-01' }),
      inst({ choreId: 'c1', choreName: 'Trash', dueDate: '2026-06-02' }),
      inst({ choreId: 'c2', choreName: 'Dishes', dueDate: '2026-06-02' }),
    ]);
    expect(groups).toHaveLength(2);
    const trash = groups.find(g => g.choreId === 'c1')!;
    expect(trash.choreName).toBe('Trash');
    expect(trash.instances).toHaveLength(3);
    // instances sorted by due date ascending (oldest miss first)
    expect(trash.instances.map(i => i.dueDate)).toEqual(['2026-06-01', '2026-06-02', '2026-06-03']);
    const dishes = groups.find(g => g.choreId === 'c2')!;
    expect(dishes.instances).toHaveLength(1);
  });

  it('returns a single-instance group for a chore with one overdue', () => {
    const groups = groupOverdueByChore([inst({ choreId: 'x', choreName: 'Bed' })]);
    expect(groups).toHaveLength(1);
    expect(groups[0].instances).toHaveLength(1);
  });

  it('returns [] for no instances', () => {
    expect(groupOverdueByChore([])).toEqual([]);
  });
});
