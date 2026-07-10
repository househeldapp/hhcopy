/**
 * <TextInput> wrapper — per-instance keyboard Done accessory.
 *
 * Every field gets exactly ONE Done affordance, attached to the keyboard:
 * single-line fields use the return key (defaulted to "done"); multiline and
 * numeric fields — whose iOS keyboards have no Return "Done" — mint their own
 * per-instance InputAccessoryView via useId(). IDs are never shared between
 * inputs, so the RN ≥0.76 shared-ID focus-move regression
 * (facebook/react-native#47865) cannot apply. This replaced the retired
 * store-driven <KeyboardDoneBar>, whose JS event positioning floated above
 * the keyboard instead of attaching (Bryson QA, 2026-07-10).
 */
import { render, screen } from '@testing-library/react-native';
import { InputAccessoryView, Platform } from 'react-native';

import { TextInput } from '../../src/components/ui/TextInput';

const noop = jest.fn();

describe('TextInput — Done affordance wiring', () => {
  it('gives single-line text fields a "done" return key and NO accessory', () => {
    render(<TextInput value="" onChangeText={noop} placeholder="Name" />);
    const input = screen.getByPlaceholderText('Name');
    expect(input.props.returnKeyType).toBe('done');
    expect(input.props.inputAccessoryViewID).toBeUndefined();
  });

  it('mints a per-instance accessory for multiline fields (iOS)', () => {
    render(<TextInput value="" onChangeText={noop} placeholder="Notes" multiline />);
    const input = screen.getByPlaceholderText('Notes');
    expect(input.props.inputAccessoryViewID).toBeTruthy();
    if (Platform.OS === 'ios') {
      expect(screen.UNSAFE_getByProps({ nativeID: input.props.inputAccessoryViewID })).toBeTruthy();
    }
  });

  it('mints a per-instance accessory for numeric fields (iOS)', () => {
    render(<TextInput value="" onChangeText={noop} placeholder="Amount" keyboardType="numeric" />);
    const input = screen.getByPlaceholderText('Amount');
    expect(input.props.inputAccessoryViewID).toBeTruthy();
    if (Platform.OS === 'ios') {
      expect(screen.UNSAFE_getByProps({ nativeID: input.props.inputAccessoryViewID })).toBeTruthy();
    }
  });

  it('never shares accessory IDs between instances (RN #47865)', () => {
    render(
      <>
        <TextInput value="" onChangeText={noop} placeholder="First" multiline />
        <TextInput value="" onChangeText={noop} placeholder="Second" multiline />
      </>
    );
    const first = screen.getByPlaceholderText('First').props.inputAccessoryViewID;
    const second = screen.getByPlaceholderText('Second').props.inputAccessoryViewID;
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(first).not.toBe(second);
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
      // render a second one.
      expect(screen.UNSAFE_queryAllByType(InputAccessoryView)).toHaveLength(0);
    }
  });
});
