/**
 * SetupChoreEditor — error toast dismiss + error clears when the problem
 * is FIXED (docs/sweeps/FINAL_POLISH_RECON.md §2, Group B criteria 4 + 5).
 *
 * The reported bug: "Please assign this chore to at least one person."
 * could not be dismissed (fake X, tap fell through to Save and re-raised
 * it), and the inline duplicate only cleared on a NAME keystroke — fixing
 * the actual problem (selecting an assignee) left the error up until the
 * editor was reopened.
 */
import { render, screen, act, fireEvent } from '@testing-library/react-native';

import { SetupChoreEditor } from '../../src/components/setup/SetupChoreEditor';
import type { SetupChore, SetupMember } from '../../src/services/setup';

jest.useFakeTimers();

const advance = (ms: number) => act(() => jest.advanceTimersByTime(ms));

const recurringNoAssignee: SetupChore = {
  name: 'Wash dishes',
  schedule_type: 'recurring',
  reward_points: 5,
};

const MEMBERS: SetupMember[] = [
  { name: 'Mom', role: 'admin' },
  { name: 'Kid', role: 'member' },
];

const ASSIGNEE_MSG = 'Please assign this chore to at least one person.';

function renderEditor() {
  render(
    <SetupChoreEditor
      visible
      initial={recurringNoAssignee}
      members={MEMBERS}
      canDelete
      onSave={jest.fn()}
      onDelete={jest.fn()}
      onClose={jest.fn()}
    />
  );
}

describe('criterion 4 — the chore-no-assignee toast dismisses and auto-hides', () => {
  it('tapping the toast dismisses it (the inline caption remains until fixed)', () => {
    renderEditor();
    fireEvent.press(screen.getByText('Save'));

    // Toast + inline caption both show the message.
    expect(screen.getAllByText(ASSIGNEE_MSG).length).toBeGreaterThanOrEqual(2);

    // The toast is the LAST message node in the tree (rendered after the
    // ScrollView) — tapping it must dismiss the popup.
    const nodes = screen.getAllByText(ASSIGNEE_MSG);
    fireEvent.press(nodes[nodes.length - 1]);
    advance(400); // fade-out

    expect(screen.getAllByText(ASSIGNEE_MSG)).toHaveLength(1); // inline only
  });

  it('the toast auto-hides after ~3s without any tap', () => {
    renderEditor();
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getAllByText(ASSIGNEE_MSG).length).toBeGreaterThanOrEqual(2);

    advance(3000 + 400);

    expect(screen.getAllByText(ASSIGNEE_MSG)).toHaveLength(1); // inline only
  });
});

describe('criterion 5 — the error clears when the CONDITION is fixed', () => {
  it('selecting an assignee clears the assignee error (no name keystroke needed)', () => {
    renderEditor();
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getAllByText(ASSIGNEE_MSG).length).toBeGreaterThanOrEqual(2);

    // Fix the actual problem: pick an assignee.
    fireEvent.press(screen.getByText('Kid'));

    expect(screen.queryByText(ASSIGNEE_MSG)).toBeNull(); // toast AND inline gone
  });

  it('an unrelated fix does NOT clear the error', () => {
    renderEditor();
    fireEvent.press(screen.getByText('Save'));

    // Editing the description resolves nothing about the assignee gate.
    fireEvent.changeText(screen.getByPlaceholderText('Add steps or details...'), 'scrub the pans');

    expect(screen.getAllByText(ASSIGNEE_MSG).length).toBeGreaterThanOrEqual(1);
  });
});
