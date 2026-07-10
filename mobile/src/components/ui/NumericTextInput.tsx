/**
 * NumericTextInput — a numeric TextInput with an iOS Done accessory.
 *
 * Since the app-wide one-mechanism sweep (KEYBOARD_DONE_APPWIDE_RECON), the
 * shared TextInput wrapper mints a per-instance useId() accessory for EVERY
 * input, so this is now a thin alias that fixes keyboardType="numeric".
 * Kept as a named component because the allowance screens (setup + admin
 * settings) render it inside .map() loops and its call-site semantics —
 * "numeric field, safe in loops, own Done bar" — are worth preserving.
 */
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
  return <TextInput {...props} keyboardType="numeric" />;
}
