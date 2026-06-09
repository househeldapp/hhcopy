/**
 * PR-FIX-4a — the setup chore-editor Description is multiline, so on iOS it has
 * neither a Return "Done" key nor (previously) a keyboard accessory: no way to
 * dismiss the keyboard. Wire it to a KeyboardDoneAccessory (the same pattern the
 * numeric fields already use).
 */
import { render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { SetupChoreEditor } from '../../src/components/setup/SetupChoreEditor';
import type { SetupChore, SetupMember } from '../../src/services/setup';

const DESCRIPTION_ACCESSORY_ID = 'setup-chore-description-done';
const members: SetupMember[] = [{ name: 'Kid', role: 'member' }];

function renderEditor() {
  render(
    <SetupChoreEditor
      visible
      initial={{ name: 'Sweep' } as SetupChore}
      canDelete
      members={members}
      onSave={jest.fn()}
      onDelete={jest.fn()}
      onClose={jest.fn()}
    />
  );
}

describe('SetupChoreEditor — multiline Description keyboard dismiss (PR-FIX-4)', () => {
  it('wires the Description field to a keyboard-dismiss accessory', () => {
    renderEditor();
    const desc = screen.getByPlaceholderText('Add steps or details...');
    expect(desc.props.inputAccessoryViewID).toBe(DESCRIPTION_ACCESSORY_ID);
  });

  it('renders the matching Done accessory (iOS)', () => {
    renderEditor();
    if (Platform.OS === 'ios') {
      expect(screen.UNSAFE_getByProps({ nativeID: DESCRIPTION_ACCESSORY_ID })).toBeTruthy();
    }
  });
});
