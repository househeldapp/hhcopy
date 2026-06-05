/**
 * QA-7 — SetupChoreEditor full in-app parity (Bryson rebuild).
 *
 * Covers the fields/behaviours added for literal parity with
 * (admin)/chores/create.tsx:
 *   - recurring chores require ≥1 assignee (the in-app gate, scoped to
 *     recurring — on-request is assigned from Requests, so no gate)
 *   - assignees are stored by member NAME + rotation_order (resolved to
 *     Profile UUIDs at claim)
 *   - the new recurrence fields (interval / start_date / never_recur /
 *     complete_by_time) flow into the saved draft
 *   - empty checklist steps block save with the in-app message
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import { SetupChoreEditor } from '../../src/components/setup/SetupChoreEditor';
import type { SetupChore, SetupMember } from '../../src/services/setup';

const members: SetupMember[] = [
  { name: 'Kid A', role: 'member' },
  { name: 'Kid B', role: 'member' },
];

function renderEditor(initial: SetupChore, onSave = jest.fn()) {
  render(
    <SetupChoreEditor
      visible
      initial={initial}
      canDelete
      members={members}
      onSave={onSave}
      onDelete={jest.fn()}
      onClose={jest.fn()}
    />
  );
  return onSave;
}

describe('SetupChoreEditor — assignee gate (QA-7)', () => {
  it('blocks save on a recurring chore with no assignee (matches in-app)', () => {
    const onSave = renderEditor({
      name: 'Sweep',
      schedule_type: 'recurring',
      recurrence_pattern: 'daily',
      reward_points: 0,
    });

    fireEvent.press(screen.getByText('Save'));

    expect(onSave).not.toHaveBeenCalled();
    // QA-9 #10: the message now shows in both the inline caption and the Toast.
    expect(
      screen.getAllByText('Please assign this chore to at least one person.').length
    ).toBeGreaterThanOrEqual(1);
  });

  it('saves once an assignee is selected, storing assignments by name', () => {
    const onSave = renderEditor({
      name: 'Sweep',
      schedule_type: 'recurring',
      recurrence_pattern: 'daily',
      reward_points: 0,
    });

    fireEvent.press(screen.getByText('Kid A'));
    fireEvent.press(screen.getByText('Save'));

    expect(onSave).toHaveBeenCalledTimes(1);
    const draft = onSave.mock.calls[0][0];
    expect(draft.assignments).toEqual([{ name: 'Kid A', rotation_order: 0 }]);
    // New recurrence fields are present with in-app defaults.
    expect(draft.recurrence_interval).toBe(1);
    expect(draft.complete_by_time).toBe('23:59');
    expect(draft.never_recur).toBe(false);
    expect(typeof draft.start_date).toBe('string');
  });

  it('does NOT gate on-request chores — they save with no assignees', () => {
    const onSave = renderEditor({
      name: 'Take Out Trash',
      schedule_type: 'on_request',
      reward_points: 0,
    });

    fireEvent.press(screen.getByText('Save'));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].assignments).toEqual([]);
  });
});

describe('SetupChoreEditor — checklist (QA-7)', () => {
  it('blocks save on an empty checklist step with the in-app message', () => {
    const onSave = renderEditor({
      name: 'Wipe counters',
      schedule_type: 'recurring',
      recurrence_pattern: 'daily',
      reward_points: 0,
    });

    fireEvent.press(screen.getByText('Kid A')); // satisfy the assignee gate first
    fireEvent.press(screen.getByText('Add Step')); // adds a blank step
    fireEvent.press(screen.getByText('Save'));

    expect(onSave).not.toHaveBeenCalled();
    // QA-9 #10: shown in both the inline caption and the Toast popup.
    expect(
      screen.getAllByText(
        'You have an empty checklist step. Fill it in or remove it before saving.'
      ).length
    ).toBeGreaterThanOrEqual(1);
  });
});
