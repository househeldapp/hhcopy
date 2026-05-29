/**
 * QA-6 Issue 5 — direct-RN TextInputs must set returnKeyType so the iOS
 * keyboard's Done/return affordance is present on first open. PointStepper
 * is a representative direct-RN input (its inline edit field); the same
 * one-line change was applied to FeedbackButton, RecurrenceConfig, and the
 * rewards search bars.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import { PointStepper } from '../../src/components/ui/PointStepper';

describe('PointStepper — returnKeyType on inline edit (QA-6 Issue 5)', () => {
  it('sets returnKeyType="done" on the points edit input on first render', () => {
    render(<PointStepper value={10} onChange={jest.fn()} />);
    // Tap the value to reveal the inline numeric editor.
    fireEvent.press(screen.getByText('10'));
    const input = screen.getByDisplayValue('10');
    expect(input.props.returnKeyType).toBe('done');
  });
});
