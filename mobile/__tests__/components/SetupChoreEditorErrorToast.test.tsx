/**
 * QA-9 #10 — setup chore editor validation errors must surface as a visible
 * popup (Toast), not just the easily-scrolled-off inline caption. After an
 * invalid save the message appears in BOTH the inline caption and the Toast
 * (so the count is 2) — pre-fix it appeared only once.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import { SetupChoreEditor } from '../../src/components/setup/SetupChoreEditor';
import type { SetupChore } from '../../src/services/setup';

const recurringNoAssignee: SetupChore = {
  name: 'Wash dishes',
  schedule_type: 'recurring',
  reward_points: 5,
};

describe('SetupChoreEditor — validation popup (QA-9 #10)', () => {
  it('shows the validation error as a popup on invalid save', () => {
    render(
      <SetupChoreEditor
        visible
        initial={recurringNoAssignee}
        canDelete
        onSave={jest.fn()}
        onDelete={jest.fn()}
        onClose={jest.fn()}
      />
    );

    fireEvent.press(screen.getByText('Save'));

    // Recurring chore with no assignee → assignee gate. Message now shows in
    // the inline caption AND the Toast popup (the fix) → at least 2 nodes.
    const msg = screen.getAllByText('Please assign this chore to at least one person.');
    expect(msg.length).toBeGreaterThanOrEqual(2);
  });
});
