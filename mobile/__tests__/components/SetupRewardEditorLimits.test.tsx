/**
 * QA-3 Item 7 — SetupRewardEditor exposes the full in-app limit-period
 * set (Unlimited / Daily / Weekly / Monthly / Yearly) and an optional
 * description, and sends limit_count = 0 for the unlimited case.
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

describe('SetupRewardEditor — limit periods + description (QA-3 Item 7)', () => {
  it('offers all five limit periods', () => {
    renderEditor(base);
    ['Unlimited', 'Daily', 'Weekly', 'Monthly', 'Yearly'].forEach(label =>
      expect(screen.getByText(label)).toBeTruthy()
    );
  });

  it('saves a weekly period with its count and the description', () => {
    const onSave = renderEditor(base);

    fireEvent.press(screen.getByText('Weekly'));
    fireEvent.changeText(screen.getByPlaceholderText('4'), '3');
    fireEvent.changeText(screen.getByPlaceholderText('Add details kids will see'), 'Family pick');

    fireEvent.press(screen.getByText('Save'));

    const draft = onSave.mock.calls[0][0];
    expect(draft.limit_period).toBe('weekly');
    expect(draft.limit_count).toBe(3);
    expect(draft.description).toBe('Family pick');
  });

  it('sends limit_count 0 when Unlimited (the default)', () => {
    const onSave = renderEditor(base);
    fireEvent.press(screen.getByText('Save'));

    const draft = onSave.mock.calls[0][0];
    expect(draft.limit_period).toBe('unlimited');
    expect(draft.limit_count).toBe(0);
  });

  it('seeds an existing weekly limit from initial', () => {
    renderEditor({ ...base, limit_period: 'weekly', limit_count: 2 });
    // "Times per week" caption proves weekly was restored, count input shows 2.
    expect(screen.getByText('Times per week')).toBeTruthy();
    expect(screen.getByDisplayValue('2')).toBeTruthy();
  });
});
