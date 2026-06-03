/**
 * SetupRewardEditor — limit periods + count + description.
 *
 * QA-7 updated the controls to in-app parity: the limit period now defaults
 * to **weekly** (matching (admin)/rewards/create.tsx, not the old
 * Unlimited), the count is a +/- stepper (not a numeric TextInput), and the
 * description placeholder matches in-app ("What is this reward?").
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import { SetupRewardEditor } from '../../src/components/setup/SetupRewardEditor';
import type { SetupReward } from '../../src/services/setup';

const base: SetupReward = { name: 'Movie night', price: 50 };

function renderEditor(initial: SetupReward, onSave = jest.fn()) {
  render(
    <SetupRewardEditor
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

describe('SetupRewardEditor — limit periods + count (QA-7 parity)', () => {
  it('offers all five limit periods', () => {
    renderEditor(base);
    ['Unlimited', 'Daily', 'Weekly', 'Monthly', 'Yearly'].forEach(label =>
      expect(screen.getByText(label)).toBeTruthy()
    );
  });

  it('defaults to weekly (matches in-app) and saves count + description', () => {
    const onSave = renderEditor(base);

    // Count is a +/- stepper, default 1 → bump to 3.
    fireEvent.press(screen.getByLabelText('Increase limit count'));
    fireEvent.press(screen.getByLabelText('Increase limit count'));
    fireEvent.changeText(screen.getByPlaceholderText('What is this reward?'), 'Family pick');

    fireEvent.press(screen.getByText('Save'));

    const draft = onSave.mock.calls[0][0];
    expect(draft.limit_period).toBe('weekly');
    expect(draft.limit_count).toBe(3);
    expect(draft.description).toBe('Family pick');
  });

  it('sends limit_count 0 when Unlimited is selected', () => {
    const onSave = renderEditor(base);

    fireEvent.press(screen.getByText('Unlimited'));
    fireEvent.press(screen.getByText('Save'));

    const draft = onSave.mock.calls[0][0];
    expect(draft.limit_period).toBe('unlimited');
    expect(draft.limit_count).toBe(0);
  });

  it('seeds an existing weekly limit from initial', () => {
    renderEditor({ ...base, limit_period: 'weekly', limit_count: 2 });
    // "Limit Count" label proves the count stepper is shown; its value is 2.
    expect(screen.getByText('Limit Count')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
  });
});
