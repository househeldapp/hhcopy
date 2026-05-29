/**
 * QA-5 Item 5 — the AssignmentGrid row name is clamped to 2 lines in a
 * narrow column, so long titles truncate. Expanding the row (the
 * "3-dots"/ellipsis toggle) must surface the FULL chore title in the
 * detail panel.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import { AssignmentGrid } from '../../src/components/chores';
import type { Chore, Profile } from '../../src/types';

const longName = 'Deep clean the entire upstairs bathroom including the grout';

const chore = {
  id: 'c1',
  name: longName,
  icon: '🧽',
  description: '',
  effortLevel: 2,
  rewardPoints: 10,
  scheduleType: 'recurring',
  recurrencePattern: 'weekly',
  recurrenceInterval: 1,
  recurrenceDays: [1],
  monthlyDays: [1],
  monthlyRules: [],
  assignments: [],
} as unknown as Chore;

const profiles = [{ id: 'p1', name: 'Emma', role: 'member' } as unknown as Profile];

describe('AssignmentGrid — full title in expanded panel (QA-5 Item 5)', () => {
  it('shows the full chore title only once when collapsed, twice when expanded', () => {
    render(
      <AssignmentGrid
        chores={[chore]}
        profiles={profiles}
        onToggleAssignment={jest.fn()}
        savedMap={{}}
        pendingMap={{}}
      />
    );

    // Collapsed: only the (clamped) grid-row name node.
    expect(screen.getAllByText(longName)).toHaveLength(1);

    fireEvent.press(screen.getByLabelText(`Expand ${longName} details`));

    // Expanded: row name + the new full-title node in the detail panel.
    expect(screen.getAllByText(longName)).toHaveLength(2);
  });
});
