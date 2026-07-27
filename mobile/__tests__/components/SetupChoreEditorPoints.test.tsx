/**
 * QA-3 Item 3 — SetupChoreEditor reward points are editable and no
 * longer hardcoded to 5. Points are direct-entry (independent of
 * effort) and requires_approval follows points > 0, matching the
 * in-app (admin)/chores editor.
 *
 * Uses an on_request initial chore so save isn't gated on the
 * weekly-day / monthly-day schedule validation — keeps the test
 * focused on the points behavior.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import { SetupChoreEditor } from '../../src/components/setup/SetupChoreEditor';
import type { SetupChore } from '../../src/services/setup';

const base: SetupChore = { name: 'Test chore', schedule_type: 'on_request', reward_points: 0 };

function renderEditor(initial: SetupChore, onSave = jest.fn()) {
  render(
    <SetupChoreEditor
      visible
      initial={initial}
      canDelete
      onSave={onSave}
      onDelete={jest.fn()}
      onClose={jest.fn()}
    />
  );
  return onSave;
}

describe('SetupChoreEditor — editable reward points (QA-3 Item 3)', () => {
  it('seeds the points stepper from initial.reward_points', () => {
    renderEditor({ ...base, reward_points: 15 });
    // The stepper's value display IS an always-mounted TextInput
    // (POINTSTEPPER_DONE_BAR_SEQUEL_RECON).
    expect(screen.getByDisplayValue('15')).toBeTruthy();
  });

  it('saves the entered points (not a hardcoded 5) and derives approval', () => {
    const onSave = renderEditor({ ...base, reward_points: 0 });
    // PointStepper: focus the always-mounted numeric editor and type.
    const input = screen.getByDisplayValue('0');
    fireEvent(input, 'focus');
    fireEvent.changeText(input, '25');
    fireEvent(screen.getByDisplayValue('25'), 'blur');

    fireEvent.press(screen.getByText('Save'));

    expect(onSave).toHaveBeenCalledTimes(1);
    const draft = onSave.mock.calls[0][0];
    expect(draft.reward_points).toBe(25);
    expect(draft.requires_approval).toBe(true);
  });

  it('keeps 0 points as 0 (regression: was silently forced to 5) → no approval', () => {
    const onSave = renderEditor({ ...base, reward_points: 0 });
    fireEvent.press(screen.getByText('Save'));

    const draft = onSave.mock.calls[0][0];
    expect(draft.reward_points).toBe(0);
    expect(draft.requires_approval).toBe(false);
  });
});
