/**
 * ANDROID_DATEPICKER_KEYBOARD_RECON §1 — the date picker reopened after cancel
 * and relaunched on every sibling keystroke.
 *
 * Root cause: @react-native-community/datetimepicker ships two different
 * components under one name. On iOS it renders a real inline native view,
 * which the wrappers' zero-height View genuinely clips. On Android it
 * `return null`s and launches a modal dialog from a useEffect keyed on
 * [onChange, value, mode] — so mounting IS opening, the wrapper clips
 * nothing, and an unstable onChange identity re-enters
 * DateTimePickerAndroid.open().
 *
 * These tests RENDER THE REAL COMPONENTS on both platforms rather than
 * mirroring their internal expressions — a mirrored assertion passes
 * vacuously once the component drifts (the #686 lesson).
 */
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

import { DateWheelPicker } from '../../src/components/ui/DateWheelPicker';
import { CalendarDatePicker } from '../../src/components/ui/CalendarDatePicker';
import { MemberPicker } from '../../src/components/setup/MemberPicker';
import type { SetupMember } from '../../src/services/setup';

// Records every props object the picker is rendered with, so we can assert on
// the onChange identity the effect actually keys off.
const mockPickerProps: Record<string, unknown>[] = [];

jest.mock('@react-native-community/datetimepicker', () => {
  const RN = jest.requireActual('react-native');
  return function MockDateTimePicker(props: Record<string, unknown>) {
    mockPickerProps.push(props);
    return <RN.View testID="mock-native-picker" />;
  };
});

function setPlatform(os: 'ios' | 'android') {
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
}

const ORIGINAL_OS = Platform.OS;

afterAll(() => setPlatform(ORIGINAL_OS as 'ios' | 'android'));
beforeEach(() => {
  mockPickerProps.length = 0;
});

/** Count of currently-mounted native pickers. */
const mountedPickers = () => screen.queryAllByTestId('mock-native-picker').length;

/**
 * Style of the nearest ancestor of the mounted picker that carries `overflow`
 * — i.e. the wrapper that does the clipping on iOS. Walking for the property
 * rather than indexing a fixed parent depth keeps this honest if the tree
 * gains or loses a layer.
 */
function clippingWrapperStyle(): Record<string, unknown> | null {
  let node = screen.getByTestId('mock-native-picker').parent;
  while (node) {
    const style = node.props?.style as Record<string, unknown> | undefined;
    if (style && typeof style === 'object' && 'overflow' in style) return style;
    node = node.parent;
  }
  return null;
}

/** Fires the picker's onChange the way the native dialog would. */
function emitPickerEvent(date?: Date) {
  const props = mockPickerProps[mockPickerProps.length - 1];
  const onChange = props.onChange as (e: unknown, d?: Date) => void;
  act(() => {
    onChange({ type: date ? 'set' : 'dismissed' }, date);
  });
}

/**
 * Sibling text field above the picker, mirroring MemberPicker's real shape:
 * typing here re-renders the parent, which is what used to relaunch the dialog.
 */
function Harness() {
  const [value, setValue] = useState(new Date('2020-01-01'));
  const [, setName] = useState('');
  return (
    <View>
      <DateWheelPicker
        value={value}
        // Inline arrow ON PURPOSE — this is what every real call site passes,
        // and the reason useCallback([onChange]) would not have helped.
        onChange={d => setValue(d)}
        mode="date"
        label="DOB"
        placeholder="Select birthdate"
      />
      <View testID="sibling" onTouchEnd={() => setName(n => n + 'a')} />
    </View>
  );
}

describe('iOS is untouched', () => {
  beforeEach(() => setPlatform('ios'));

  it('still mounts the picker while collapsed, so the wrapper can clip it', () => {
    render(<Harness />);
    // The whole iOS design: mounted from first render, hidden by height:0.
    expect(mountedPickers()).toBe(1);
  });

  it('keeps the picker mounted across open, close and re-open', () => {
    render(<Harness />);
    fireEvent.press(screen.getByText('Select birthdate'));
    expect(mountedPickers()).toBe(1);
    fireEvent.press(screen.getByText(/January 1, 2020/i));
    expect(mountedPickers()).toBe(1);
  });

  it('clips with the zero-height wrapper when collapsed and sizes it when open', () => {
    render(<Harness />);
    // The clipping wrapper is the nearest ancestor carrying `overflow` —
    // found by walking the real tree rather than assuming a fixed depth.
    expect(clippingWrapperStyle()).toMatchObject({ height: 0, overflow: 'hidden' });

    fireEvent.press(screen.getByText('Select birthdate'));
    expect(clippingWrapperStyle()).toMatchObject({ height: 150, overflow: 'hidden' });
  });

  it('CalendarDatePicker likewise stays mounted while collapsed', () => {
    render(<CalendarDatePicker value={null} onChange={() => {}} label="Due" />);
    expect(mountedPickers()).toBe(1);
  });
});

describe('Android — mounting is opening, so the mount is the gate', () => {
  beforeEach(() => setPlatform('android'));

  it('does NOT mount the picker on arrival (no unprompted dialog)', () => {
    render(<Harness />);
    expect(mountedPickers()).toBe(0);
  });

  it('mounts it only once the field is tapped', () => {
    render(<Harness />);
    fireEvent.press(screen.getByText('Select birthdate'));
    expect(mountedPickers()).toBe(1);
  });

  it('unmounts on cancel and does NOT reopen — the reported bug', () => {
    render(<Harness />);
    fireEvent.press(screen.getByText('Select birthdate'));
    expect(mountedPickers()).toBe(1);

    emitPickerEvent(); // dismissed, no date
    expect(mountedPickers()).toBe(0);
  });

  it('stays closed after cancel even when the parent re-renders', () => {
    render(<Harness />);
    fireEvent.press(screen.getByText('Select birthdate'));
    emitPickerEvent();
    expect(mountedPickers()).toBe(0);

    fireEvent(screen.getByTestId('sibling'), 'touchEnd');
    fireEvent(screen.getByTestId('sibling'), 'touchEnd');
    expect(mountedPickers()).toBe(0);
  });

  it('unmounts after a date is picked, and the value still reaches the caller', () => {
    render(<Harness />);
    fireEvent.press(screen.getByText('Select birthdate'));
    emitPickerEvent(new Date('2015-06-07'));
    expect(mountedPickers()).toBe(0);
    expect(screen.getByText(/June 7, 2015/i)).toBeTruthy();
  });

  it('a sibling keystroke does not mount the picker', () => {
    render(<Harness />);
    fireEvent(screen.getByTestId('sibling'), 'touchEnd');
    fireEvent(screen.getByTestId('sibling'), 'touchEnd');
    expect(mountedPickers()).toBe(0);
  });

  it('CalendarDatePicker is gated the same way', () => {
    render(<CalendarDatePicker value={null} onChange={() => {}} label="Due" />);
    expect(mountedPickers()).toBe(0);
    fireEvent.press(screen.getByText('Select date'));
    expect(mountedPickers()).toBe(1);
  });
});

describe('onChange identity is stable across parent re-renders', () => {
  beforeEach(() => setPlatform('android'));

  it('hands the picker the same function object on every render', () => {
    // The effect that calls DateTimePickerAndroid.open() keys off
    // [onChange, value, mode]. If onChange churns, an incidental parent
    // re-render while the dialog is up re-enters open(), which hits
    // oldFragment.update(arguments) natively and resets the user's
    // in-progress selection.
    const callerHandlers: unknown[] = [];
    function IdentityHarness() {
      const [value, setValue] = useState(new Date('2020-01-01'));
      const [, setTick] = useState(0);
      const onChange = (d: Date) => setValue(d); // fresh arrow every render
      callerHandlers.push(onChange);
      return (
        <View>
          <DateWheelPicker value={value} onChange={onChange} mode="date" label="DOB" />
          <View testID="tick" onTouchEnd={() => setTick(t => t + 1)} />
        </View>
      );
    }

    render(<IdentityHarness />);
    fireEvent.press(screen.getByText(/January 1, 2020/i)); // mount the picker
    const first = mockPickerProps[mockPickerProps.length - 1].onChange;

    fireEvent(screen.getByTestId('tick'), 'touchEnd');
    fireEvent(screen.getByTestId('tick'), 'touchEnd');
    const last = mockPickerProps[mockPickerProps.length - 1].onChange;

    // Positive control: the harness really did re-render and really did build
    // a new caller arrow each time. Without this, the assertion below could
    // pass simply because nothing re-rendered.
    expect(callerHandlers.length).toBeGreaterThan(2);
    expect(callerHandlers[0]).not.toBe(callerHandlers[callerHandlers.length - 1]);

    // …yet the picker saw one stable function throughout.
    expect(mockPickerProps.length).toBeGreaterThan(1);
    expect(last).toBe(first);
  });

  it('the latched handler still calls the CALLER’s latest onChange', () => {
    // A ref latch must not freeze the first render's closure.
    const calls: string[] = [];
    function LatchHarness({ tag }: { tag: string }) {
      const [value] = useState(new Date('2020-01-01'));
      return (
        <DateWheelPicker value={value} onChange={() => calls.push(tag)} mode="date" label="DOB" />
      );
    }
    const { rerender } = render(<LatchHarness tag="first" />);
    fireEvent.press(screen.getByText(/January 1, 2020/i));
    rerender(<LatchHarness tag="second" />);

    emitPickerEvent(new Date('2015-06-07'));
    expect(calls).toEqual(['second']);
  });
});

describe('MemberPicker remount (QA-9 #9) still holds on Android', () => {
  beforeEach(() => setPlatform('android'));

  it('remounts the DOB picker per child WITHOUT opening the dialog', () => {
    function MemberHarness() {
      const [members, setMembers] = useState<SetupMember[]>([]);
      return <MemberPicker members={members} onChange={setMembers} />;
    }
    render(<MemberHarness />);

    fireEvent.changeText(screen.getByPlaceholderText('Name'), 'Dad');
    fireEvent.press(screen.getByText('Add parent'));

    // Kid form is up, DOB field present — and no dialog.
    expect(screen.getByText('Select birthdate')).toBeTruthy();
    expect(mountedPickers()).toBe(0);

    // Typing the child's name is what used to relaunch the dialog per letter.
    fireEvent.changeText(screen.getByPlaceholderText('Name'), 'KidOne');
    expect(mountedPickers()).toBe(0);

    fireEvent.press(screen.getByText('Select birthdate'));
    expect(mountedPickers()).toBe(1);
    emitPickerEvent(new Date('2015-06-07'));
    expect(mountedPickers()).toBe(0);

    fireEvent.press(screen.getByText('Add kid'));

    // key={members.length} remounted the picker: placeholder is back (the
    // QA-9 #9 invariant) and the remount did NOT open a dialog.
    expect(screen.getByText('Select birthdate')).toBeTruthy();
    expect(mountedPickers()).toBe(0);
  });
});

describe('two-picker screens do not race on mount', () => {
  beforeEach(() => setPlatform('android'));

  it('mounts neither dialog when a date AND a time picker share a screen', () => {
    // The shape of requests/[choreId]/new, rewards/[id] and every
    // RecurrenceConfig host: both pickers mounted at once.
    render(
      <View>
        <CalendarDatePicker value={null} onChange={() => {}} label="Due Date" />
        <DateWheelPicker
          value={new Date('2020-01-01')}
          onChange={() => {}}
          mode="time"
          label="Due Time"
        />
      </View>
    );
    expect(mountedPickers()).toBe(0);

    // And opening one opens exactly one.
    fireEvent.press(screen.getByText('Select date'));
    expect(mountedPickers()).toBe(1);
  });
});
