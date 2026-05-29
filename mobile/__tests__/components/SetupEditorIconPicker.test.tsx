/**
 * QA-6 Issue 3 — tapping the icon in the setup chore editor opens the
 * EmojiPicker. (Same nesting fix as Issue 1; jest can't distinguish iOS
 * modal nesting, so this guards the icon→picker wiring.)
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import { SetupChoreEditor } from '../../src/components/setup/SetupChoreEditor';
import type { SetupChore } from '../../src/services/setup';

const initial: SetupChore = { name: 'Wash dishes', schedule_type: 'recurring', reward_points: 5 };

describe('SetupChoreEditor — icon picker (QA-6 Issue 3)', () => {
  it('opens the emoji picker when the icon is tapped', () => {
    render(
      <SetupChoreEditor
        visible
        initial={initial}
        canDelete
        onSave={jest.fn()}
        onDelete={jest.fn()}
        onClose={jest.fn()}
      />
    );

    expect(screen.queryByText('Choose a chore icon')).toBeNull();

    fireEvent.press(screen.getByLabelText('Change icon'));

    expect(screen.getByText('Choose a chore icon')).toBeTruthy();
  });
});
