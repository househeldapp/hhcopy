/**
 * NumericTextInput — a numeric TextInput that carries its OWN iOS Done
 * accessory (smoke keyboard-gap, KEYBOARD_DONE_BAR_RECON).
 *
 * Mechanically the PointStepper/RecurrenceConfig shape (QA-5 #267): each
 * instance mints a unique inputAccessoryViewID via useId() and renders its
 * own <KeyboardDoneAccessory>, so no two inputs ever share an ID — the
 * RN ≥0.76 vanishing-bar regression (facebook/react-native#47865) is
 * strictly a shared-ID focus-move bug and cannot apply. This retires the
 * hand-rolled keyboard-listener Done bars the allowance screens used, whose
 * event-positioned bar floated above the keyboard instead of attaching.
 *
 * Safe inside .map() loops precisely because the hook lives in here, one
 * per component instance. Android renders the plain input (numeric keypads
 * there have a native Done; KeyboardDoneAccessory returns null).
 */
import { useId } from 'react';
import { KeyboardDoneAccessory } from './KeyboardDoneAccessory';
import { TextInput } from './TextInput';

interface NumericTextInputProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  label?: string;
  error?: string;
  maxLength?: number;
}

export function NumericTextInput(props: NumericTextInputProps) {
  const accessoryId = useId();
  return (
    <>
      <TextInput {...props} keyboardType="numeric" inputAccessoryViewID={accessoryId} />
      <KeyboardDoneAccessory nativeID={accessoryId} />
    </>
  );
}
