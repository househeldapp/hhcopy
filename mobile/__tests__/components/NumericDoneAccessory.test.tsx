/**
 * QA-9 #11 + #17 — the two shared components that host numeric (number-pad /
 * decimal-pad) inputs must be SELF-ACCESSORY: each pairs its numeric inputs
 * with an inputAccessoryViewID and renders a <KeyboardDoneAccessory> so iOS
 * users can dismiss the keypad (number pads have no native return key). One
 * fix in PointStepper + RecurrenceConfig covers all 13 host screens.
 * (PointStepper's editors are always-mounted since the sequel recon — the
 * accessory pairing must exist on first render, no tap needed.)
 */
import { render, screen } from '@testing-library/react-native';
import { InputAccessoryView } from 'react-native';

import { PointStepper } from '../../src/components/ui/PointStepper';
import { RecurrenceConfig } from '../../src/components/chores/RecurrenceConfig';

/** nativeIDs of every InputAccessoryView currently rendered (query: [] when none). */
const accessoryIds = () =>
  screen.UNSAFE_queryAllByType(InputAccessoryView).map(n => n.props.nativeID as string);

describe('PointStepper — numeric Done accessory (#11/#17)', () => {
  it('pairs the points (number-pad) editor with a keyboard accessory', () => {
    render(<PointStepper value={10} onChange={jest.fn()} />);
    const input = screen.getByDisplayValue('10');
    expect(input.props.keyboardType).toBe('number-pad');
    expect(input.props.inputAccessoryViewID).toBeTruthy();
  });

  it('pairs the dollar (decimal-pad) editor with a keyboard accessory', () => {
    render(<PointStepper value={10} onChange={jest.fn()} showConversion />);
    const input = screen.getByDisplayValue('1.00');
    expect(input.props.keyboardType).toBe('decimal-pad');
    expect(input.props.inputAccessoryViewID).toBeTruthy();
  });

  // ONE accessory per input, not one shared between them: on Fabric an
  // InputAccessoryView binds to a single TextInput (first depth-first match
  // for its nativeID) and never re-resolves, so a shared id left the dollar
  // field with no bar. showConversion defaults on → two inputs, two bars.
  it('renders a Done accessory per numeric input to dismiss the keypad (iOS)', () => {
    render(<PointStepper value={10} onChange={jest.fn()} />);
    expect(screen.getAllByLabelText('Dismiss keyboard')).toHaveLength(2);
    // Each input's inputAccessoryViewID must name an accessory that exists.
    const ids = accessoryIds();
    expect(ids).toHaveLength(2);
    expect(ids).toContain(screen.getByDisplayValue('10').props.inputAccessoryViewID);
    expect(ids).toContain(screen.getByDisplayValue('1.00').props.inputAccessoryViewID);
  });

  it('renders a single Done accessory when the dollar editor is suppressed', () => {
    render(<PointStepper value={10} onChange={jest.fn()} showConversion={false} />);
    expect(screen.getAllByLabelText('Dismiss keyboard')).toHaveLength(1);
  });
});

const recurrenceProps = {
  scheduleType: 'recurring' as const,
  recurrencePattern: 'daily' as const,
  recurrenceInterval: 1,
  recurrenceDays: [] as number[],
  completeByTime: '17:00',
  monthlyDays: [] as number[],
  monthlyRules: [],
  startDate: null,
  onChangeStartDate: jest.fn(),
  neverRecur: false,
  onChangeNeverRecur: jest.fn(),
  onChangePattern: jest.fn(),
  onChangeInterval: jest.fn(),
  onChangeDays: jest.fn(),
  onChangeTime: jest.fn(),
  onChangeMonthlyDays: jest.fn(),
  onChangeMonthlyRules: jest.fn(),
};

describe('RecurrenceConfig — numeric Done accessory (#11/#17)', () => {
  it('pairs the interval (number-pad) input with a keyboard accessory', () => {
    render(<RecurrenceConfig {...recurrenceProps} recurrenceInterval={3} />);
    const input = screen.getByDisplayValue('3');
    expect(input.props.keyboardType).toBe('number-pad');
    expect(input.props.inputAccessoryViewID).toBeTruthy();
  });

  it('renders a Done accessory to dismiss the numeric keypad (iOS)', () => {
    render(<RecurrenceConfig {...recurrenceProps} />);
    expect(screen.getByLabelText('Dismiss keyboard')).toBeTruthy();
  });

  // The three frequency branches are mutually exclusive, so the interval
  // input is unmounted and re-mounted on every switch. The accessory has to
  // travel WITH it: hoisted to the component's stable top level on one shared
  // id (the old shape), it resolved to whichever branch was showing at screen
  // mount and never re-bound, so the Done bar vanished after the first
  // switch. Pinned here as an accessory+input pair that survives each switch
  // and re-pairs every time.
  it('keeps the interval Done bar paired across a frequency switch', () => {
    const { rerender } = render(
      <RecurrenceConfig {...recurrenceProps} recurrencePattern="daily" recurrenceInterval={3} />
    );

    for (const pattern of ['weekly', 'monthly', 'daily'] as const) {
      rerender(
        <RecurrenceConfig {...recurrenceProps} recurrencePattern={pattern} recurrenceInterval={3} />
      );
      const input = screen.getByDisplayValue('3');
      expect(input.props.keyboardType).toBe('number-pad');
      // Exactly one accessory, and it is the one THIS branch's input names.
      expect(screen.getAllByLabelText('Dismiss keyboard')).toHaveLength(1);
      expect(accessoryIds()).toEqual([input.props.inputAccessoryViewID]);
    }
  });

  // The load-bearing structural property, and the one jsdom CAN see: the
  // accessory is a sibling of its input, so it exists only when the input
  // does. Hoisted to the component's stable top level (the old shape) it
  // outlived every branch — which is exactly how it ended up bound to a
  // long-gone input. If this regresses, the native one-shot binding breaks
  // again on device even though the ids still match in JS.
  it.each([
    ['custom pattern (no interval input)', { recurrencePattern: 'custom' as const }],
    ['never-recurring (no interval input)', { neverRecur: true }],
  ])('renders no interval Done accessory for %s', (_label, override) => {
    render(<RecurrenceConfig {...recurrenceProps} {...override} />);
    expect(screen.queryByDisplayValue('1')).toBeNull();
    expect(screen.queryByLabelText('Dismiss keyboard')).toBeNull();
    expect(accessoryIds()).toEqual([]);
  });

  it('pluralises the interval unit per frequency branch', () => {
    const { rerender } = render(
      <RecurrenceConfig {...recurrenceProps} recurrencePattern="weekly" recurrenceInterval={2} />
    );
    expect(screen.getByText('weeks')).toBeTruthy();
    rerender(
      <RecurrenceConfig {...recurrenceProps} recurrencePattern="monthly" recurrenceInterval={1} />
    );
    expect(screen.getByText('month')).toBeTruthy();
  });
});
