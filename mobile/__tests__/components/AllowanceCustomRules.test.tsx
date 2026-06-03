/**
 * QA-8 — AllowanceCustomRules (extracted from the in-app allowance settings,
 * reused in the setup allowance screen). Ordinal × weekday rule builder.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import { AllowanceCustomRules } from '../../src/components/allowance/AllowanceCustomRules';

describe('AllowanceCustomRules', () => {
  it('renders the builder + empty-state hint when there are no rules', () => {
    render(<AllowanceCustomRules value={[]} onChange={jest.fn()} />);
    expect(screen.getByText('Add rule:')).toBeTruthy();
    expect(screen.getByText('Add Rule')).toBeTruthy();
    expect(screen.getByText(/Add at least one rule/)).toBeTruthy();
  });

  it('adds a rule with the selected ordinal + weekday', () => {
    const onChange = jest.fn();
    render(<AllowanceCustomRules value={[]} onChange={onChange} />);

    fireEvent.press(screen.getByText('2nd')); // ordinal 2
    fireEvent.press(screen.getByText('Tue')); // dayOfWeek 2 (Sun=0)
    fireEvent.press(screen.getByText('Add Rule'));

    expect(onChange).toHaveBeenCalledWith([{ ordinal: 2, dayOfWeek: 2 }]);
  });

  it('renders an existing rule as a chip + preview', () => {
    render(<AllowanceCustomRules value={[{ ordinal: 2, dayOfWeek: 2 }]} onChange={jest.fn()} />);
    expect(screen.getByText('2nd Tuesday')).toBeTruthy(); // chip
    expect(screen.getByText(/2nd Tuesday of every month/)).toBeTruthy(); // preview
  });
});
