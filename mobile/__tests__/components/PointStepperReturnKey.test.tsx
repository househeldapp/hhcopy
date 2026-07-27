/**
 * QA-6 Issue 5 — direct-RN TextInputs must set returnKeyType so the iOS
 * keyboard's Done/return affordance is present on first open. PointStepper
 * is a representative direct-RN input; since the always-mount restructure
 * (POINTSTEPPER_DONE_BAR_SEQUEL_RECON) its editor exists from first render
 * rather than being conditionally mounted on tap.
 */
import { render, screen } from '@testing-library/react-native';

import { PointStepper } from '../../src/components/ui/PointStepper';

describe('PointStepper — returnKeyType on inline edit (QA-6 Issue 5)', () => {
  it('sets returnKeyType="done" on the points edit input on first render', () => {
    render(<PointStepper value={10} onChange={jest.fn()} />);
    const input = screen.getByDisplayValue('10');
    expect(input.props.returnKeyType).toBe('done');
  });
});
