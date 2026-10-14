/**
 * Sweep S-02 (iOS + Android) — icon-only buttons exposed the icon font's
 * private-use glyph as their accessible name (Android's dump: bell '',
 * gear '', the PIN eye ''). IconButton now requires a label (the
 * compiler made every call site name its button) and hides the glyph.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';
import { Ionicons } from '@expo/vector-icons';

import { IconButton, TextInput } from '../../src/components/ui';

it('an icon button is announced by its label, and the glyph is hidden', () => {
  render(
    <IconButton
      icon="notifications-outline"
      onPress={jest.fn()}
      accessibilityLabel="Notifications"
    />
  );
  expect(screen.getByLabelText('Notifications')).toBeTruthy();
  const glyph = screen.UNSAFE_getByType(Ionicons);
  expect(glyph.props.importantForAccessibility).toBe('no');
  expect(glyph.props.accessibilityElementsHidden).toBe(true);
});

it('the password eye says Show / Hide', () => {
  render(<TextInput label="PIN" value="1234" onChangeText={jest.fn()} secureTextEntry />);
  fireEvent.press(screen.getByLabelText('Show'));
  expect(screen.getByLabelText('Hide')).toBeTruthy();
});
