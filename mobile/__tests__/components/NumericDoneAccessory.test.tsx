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

import { PointStepper } from '../../src/components/ui/PointStepper';
import { RecurrenceConfig } from '../../src/components/chores/RecurrenceConfig';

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

  it('renders a Done accessory to dismiss the numeric keypad (iOS)', () => {
    render(<PointStepper value={10} onChange={jest.fn()} />);
    expect(screen.getByLabelText('Dismiss keyboard')).toBeTruthy();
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
});
