/**
 * PR-FIX-4a — the setup chore-editor Description is multiline, so on iOS it has
 * no Return "Done" key: it needs a keyboard-dismiss accessory. Since the
 * one-mechanism sweep (KEYBOARD_DONE_APPWIDE_RECON) the shared TextInput
 * wrapper mints a per-instance useId() accessory — no screen constant, no
 * shared ID.
 */
import { render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { SetupChoreEditor } from '../../src/components/setup/SetupChoreEditor';
import type { SetupChore, SetupMember } from '../../src/services/setup';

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
    expect(desc.props.inputAccessoryViewID).toBeTruthy();
  });

  it('renders the matching Done accessory (iOS)', () => {
    renderEditor();
    const desc = screen.getByPlaceholderText('Add steps or details...');
    if (Platform.OS === 'ios') {
      expect(screen.UNSAFE_getByProps({ nativeID: desc.props.inputAccessoryViewID })).toBeTruthy();
    }
  });
});
