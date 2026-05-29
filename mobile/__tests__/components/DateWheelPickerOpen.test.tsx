import { useState } from 'react';
import { Platform, View } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { DateWheelPicker } from '../../src/components/ui/DateWheelPicker';

// Force native code path. The web branch uses an <input>, which has
// different ergonomics and isn't what the touch-gate fix targets.
Platform.OS = 'ios';

jest.mock('@react-native-community/datetimepicker', () => {
  const ReactNative = jest.requireActual('react-native');
  return function MockDateTimePicker() {
    return <ReactNative.View testID="mock-native-picker" />;
  };
});

function Harness({ onOpen }: { onOpen?: () => void }) {
  const [value, setValue] = useState(new Date('2020-01-01'));
  return (
    <View>
      <DateWheelPicker
        value={value}
        onChange={setValue}
        mode="date"
        label="DOB"
        onOpen={onOpen}
        placeholder="Select birthdate"
      />
    </View>
  );
}

describe('DateWheelPicker — open / touched semantics', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows placeholder text until the picker is expanded', () => {
    render(<Harness />);
    expect(screen.getByText('Select birthdate')).toBeTruthy();
    expect(screen.queryByText(/January 1, 2020/i)).toBeNull();
  });

  it('fires onOpen the first time the picker is expanded', () => {
    const onOpen = jest.fn();
    render(<Harness onOpen={onOpen} />);
    const pressable = screen.getByText('Select birthdate');
    fireEvent.press(pressable);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('does NOT fire onOpen again on subsequent toggles', () => {
    const onOpen = jest.fn();
    render(<Harness onOpen={onOpen} />);
    const pressable = screen.getByText('Select birthdate');
    fireEvent.press(pressable); // open
    fireEvent.press(pressable); // close (which renders the formatted value now)
    // Re-open — the value text is now the formatted date.
    fireEvent.press(screen.getByText(/January 1, 2020/i)); // open again
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('swaps placeholder for the formatted value after first open', () => {
    render(<Harness />);
    fireEvent.press(screen.getByText('Select birthdate'));
    expect(screen.queryByText('Select birthdate')).toBeNull();
    expect(screen.getByText(/January 1, 2020/i)).toBeTruthy();
  });

  it('keeps the formatted value visible even if the picker is collapsed again', () => {
    render(<Harness />);
    fireEvent.press(screen.getByText('Select birthdate')); // open
    fireEvent.press(screen.getByText(/January 1, 2020/i)); // collapse
    // Placeholder must not return — collapsing isn't an "un-touch".
    expect(screen.queryByText('Select birthdate')).toBeNull();
    expect(screen.getByText(/January 1, 2020/i)).toBeTruthy();
  });
});
