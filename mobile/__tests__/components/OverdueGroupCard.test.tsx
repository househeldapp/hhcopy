/**
 * QA-9 #6+#7 (Option A) — overdue instances of one chore render as a single
 * collapsed row ("N missed") that expands to the individual cards. A chore with
 * one overdue renders as a plain card (no grouping chrome).
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

jest.mock('../../src/components/chores/ChoreCard', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    ChoreCard: ({ instance }: { instance: { id: string } }) => <Text>{`card:${instance.id}`}</Text>,
  };
});

import { OverdueGroupCard } from '../../src/components/chores/OverdueGroupCard';
import type { OverdueGroup } from '../../src/stores/choreStore';

function group(n: number): OverdueGroup {
  return {
    choreId: 'c1',
    choreName: 'Trash',
    instances: Array.from({ length: n }, (_, i) => ({ id: `i${i}` })) as never,
  };
}

describe('OverdueGroupCard (QA-9 #6+#7)', () => {
  it('renders a single card directly when only one overdue (no grouping chrome)', () => {
    render(<OverdueGroupCard group={group(1)} onCardPress={jest.fn()} />);
    expect(screen.getByText('card:i0')).toBeTruthy();
    expect(screen.queryByText(/missed/i)).toBeNull();
  });

  it('collapses multiple into one row, expands on tap', () => {
    render(<OverdueGroupCard group={group(3)} onCardPress={jest.fn()} />);
    // collapsed: summary visible, individual cards hidden
    expect(screen.getByText(/3 missed/i)).toBeTruthy();
    expect(screen.queryByText('card:i0')).toBeNull();

    fireEvent.press(screen.getByLabelText(/Trash.*3 missed/i));

    // expanded: all instance cards now shown
    expect(screen.getByText('card:i0')).toBeTruthy();
    expect(screen.getByText('card:i1')).toBeTruthy();
    expect(screen.getByText('card:i2')).toBeTruthy();
  });
});
