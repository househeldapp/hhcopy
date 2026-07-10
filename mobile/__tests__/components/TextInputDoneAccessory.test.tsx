/**
 * <TextInput> wrapper — per-instance keyboard Done accessory, every field.
 *
 * One mechanism app-wide (KEYBOARD_DONE_APPWIDE_RECON): every input —
 * single-line included — pairs with its own InputAccessoryView Done bar,
 * minted per instance via useId(). OS-attached, so it sits flush on the
 * keyboard (no listener-positioned float), and IDs are never shared, so the
 * RN ≥0.76 shared-ID focus-move regression (facebook/react-native#47865)
 * cannot apply. Single-line fields keep the PLAIN platform return key — the
 * Done affordance is the bar, not a 'done' return key (Leke 2026-07-10,
 * #470 revert).
 */
import { render, screen } from '@testing-library/react-native';
import { InputAccessoryView, Platform } from 'react-native';

import { TextInput } from '../../src/components/ui/TextInput';

const noop = jest.fn();

const accessoryFor = (placeholder: string) => {
  const input = screen.getByPlaceholderText(placeholder);
  expect(input.props.inputAccessoryViewID).toBeTruthy();
  if (Platform.OS === 'ios') {
    expect(screen.UNSAFE_getByProps({ nativeID: input.props.inputAccessoryViewID })).toBeTruthy();
  }
  return input;
};

describe('TextInput — one attached Done bar per field', () => {
  it('mints an accessory for single-line text fields, with a PLAIN return key', () => {
    render(<TextInput value="" onChangeText={noop} placeholder="Name" />);
    const input = accessoryFor('Name');
    // Not 'done' — the #470 revert reason. undefined = platform 'return'.
    expect(input.props.returnKeyType).toBeUndefined();
  });

  it('mints an accessory for multiline fields', () => {
    render(<TextInput value="" onChangeText={noop} placeholder="Notes" multiline />);
    accessoryFor('Notes');
  });

  it('mints an accessory for numeric fields', () => {
    render(<TextInput value="" onChangeText={noop} placeholder="Amount" keyboardType="numeric" />);
    accessoryFor('Amount');
  });

  it('mints an accessory in bare mode (search rows, bespoke textareas)', () => {
    render(<TextInput bare value="" onChangeText={noop} placeholder="Search" />);
    accessoryFor('Search');
  });

  it('never shares accessory IDs between instances (RN #47865)', () => {
    render(
      <>
        <TextInput value="" onChangeText={noop} placeholder="First" />
        <TextInput value="" onChangeText={noop} placeholder="Second" multiline />
        <TextInput bare value="" onChangeText={noop} placeholder="Third" />
      </>
    );
    const ids = ['First', 'Second', 'Third'].map(
      p => screen.getByPlaceholderText(p).props.inputAccessoryViewID
    );
    ids.forEach(id => expect(id).toBeTruthy());
    expect(new Set(ids).size).toBe(3);
  });

  it('respects a caller-supplied inputAccessoryViewID and does not mint its own', () => {
    render(
      <TextInput
        value=""
        onChangeText={noop}
        placeholder="PIN"
        keyboardType="numeric"
        inputAccessoryViewID="caller-owned-done"
      />
    );
    const input = screen.getByPlaceholderText('PIN');
    expect(input.props.inputAccessoryViewID).toBe('caller-owned-done');
    if (Platform.OS === 'ios') {
      // The caller renders the matching accessory; the wrapper must not
      // render a second one (that would be the double-bar class again).
      expect(screen.UNSAFE_queryAllByType(InputAccessoryView)).toHaveLength(0);
    }
  });
});
