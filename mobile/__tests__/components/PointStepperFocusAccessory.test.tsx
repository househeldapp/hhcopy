/**
 * PointStepper Done bar — ALWAYS-MOUNT contract
 * (POINTSTEPPER_DONE_BAR_SEQUEL_RECON; supersedes #563's mount-then-focus).
 *
 * The inputAccessoryViewID→nativeID link is a ONE-SHOT native lookup at the
 * TextInput's mount, never re-resolved at focus. #563 deferred focus but the
 * editor was still conditionally mounted on tap — born after the lookup, so
 * the Done bar never formed on device (deterministic, both fields). The fix
 * is structural: both editors are PERMANENTLY mounted with the screen, the
 * exact lifecycle of every working input in the app.
 *
 * Pinned here: (1) both inputs exist from FIRST render — before any
 * interaction; (2) no autoFocus, no conditional mount; (3) accessory link
 * present at mount on both; (4) the points↔dollars switch is a focus change
 * between two always-mounted inputs, and commits still work.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import { PointStepper } from '../../src/components/ui/PointStepper';

describe('PointStepper — always-mounted editors (Done-bar structural fix)', () => {
  it('mounts BOTH editors on first render, before any tap', () => {
    render(<PointStepper value={10} onChange={jest.fn()} showConversion />);
    // No press events: the inputs must already be in the tree.
    expect(screen.getByDisplayValue('10')).toBeTruthy();
    expect(screen.getByDisplayValue('1.00')).toBeTruthy();
  });

  it('never sets autoFocus and links the accessory at mount on both inputs', () => {
    render(<PointStepper value={10} onChange={jest.fn()} showConversion />);
    const points = screen.getByDisplayValue('10');
    const dollars = screen.getByDisplayValue('1.00');
    for (const input of [points, dollars]) {
      expect(input.props.autoFocus).toBeUndefined();
      expect(input.props.inputAccessoryViewID).toBeTruthy();
    }
    // The editors must NOT share an accessory id. Both are mounted at once,
    // and on Fabric one InputAccessoryView resolves to exactly one TextInput
    // — the first depth-first match for its nativeID — and never re-resolves.
    // Sharing one id gave the points input the bar and left the dollar input
    // with none (the half-fix #571 shipped; device-confirmed). Two ids, two
    // accessories.
    expect(points.props.inputAccessoryViewID).not.toBe(dollars.props.inputAccessoryViewID);
    expect(screen.getAllByLabelText('Dismiss keyboard')).toHaveLength(2);
  });

  it('gives two steppers on one screen four distinct accessory ids', () => {
    render(
      <>
        <PointStepper value={10} onChange={jest.fn()} showConversion />
        <PointStepper value={20} onChange={jest.fn()} showConversion />
      </>
    );
    expect(screen.getAllByLabelText('Dismiss keyboard')).toHaveLength(4);
    const inputIds = [
      screen.getByDisplayValue('10'),
      screen.getByDisplayValue('1.00'),
      screen.getByDisplayValue('20'),
      screen.getByDisplayValue('2.00'),
    ].map(n => n.props.inputAccessoryViewID);
    expect(new Set(inputIds).size).toBe(4);
  });

  it('keeps both inputs mounted across the points↔dollars focus switch', () => {
    render(<PointStepper value={10} onChange={jest.fn()} showConversion />);
    fireEvent(screen.getByDisplayValue('10'), 'focus');
    expect(screen.getByDisplayValue('1.00')).toBeTruthy(); // dollars still mounted
    fireEvent(screen.getByDisplayValue('10'), 'blur');
    fireEvent(screen.getByDisplayValue('1.00'), 'focus');
    expect(screen.getByDisplayValue('10')).toBeTruthy(); // points still mounted
  });

  it('commits a typed points value on blur (clamped)', () => {
    const onChange = jest.fn();
    render(<PointStepper value={10} onChange={onChange} max={500} />);
    const input = screen.getByDisplayValue('10');
    fireEvent(input, 'focus');
    fireEvent.changeText(input, '25');
    fireEvent(input, 'blur');
    expect(onChange).toHaveBeenCalledWith(25);
  });

  it('commits a typed dollar value on blur (converted to points)', () => {
    const onChange = jest.fn();
    render(<PointStepper value={10} onChange={onChange} showConversion />);
    const input = screen.getByDisplayValue('1.00');
    fireEvent(input, 'focus');
    fireEvent.changeText(input, '2.50');
    fireEvent(input, 'blur');
    expect(onChange).toHaveBeenCalledWith(25);
  });

  it('idle display tracks the value prop (steppers still drive the input text)', () => {
    const { rerender } = render(<PointStepper value={10} onChange={jest.fn()} />);
    rerender(<PointStepper value={15} onChange={jest.fn()} />);
    expect(screen.getByDisplayValue('15')).toBeTruthy();
  });
});
