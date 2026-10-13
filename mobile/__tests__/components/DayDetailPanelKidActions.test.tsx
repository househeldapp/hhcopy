/**
 * Sweep S-21 — a kid opened a sibling's chore from the calendar day panel and
 * marked it complete (server 200, credit to the sibling). The server now
 * refuses that for a named kid; the panel stops offering it: a kid gets only
 * "View Chore Details" on someone else's chore, and the full actions on their
 * own. A parent keeps the full actions on everyone's.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
}));

import { DayDetailPanel } from '../../src/components/calendar/DayDetailPanel';
import { useChoreStore, useProfileStore, useCalendarStore } from '../../src/stores';
import type { ChoreInstance, Profile } from '../../src/types';

const DAY = '2026-10-13';
const instance = (id: string, assignedTo: string, choreName: string) =>
  ({
    id,
    choreId: `c-${id}`,
    choreName,
    assignedTo,
    dueDate: DAY,
    dueTime: '09:00',
    status: 'incomplete',
    effortLevel: 1,
    rewardPoints: 5,
  }) as unknown as ChoreInstance;

const jack = { id: 'jack', name: 'Jack', role: 'member', avatarColor: '#3B82F6' } as Profile;
const emma = { id: 'emma', name: 'Emma', role: 'member', avatarColor: '#F59E0B' } as Profile;
const dad = { id: 'dad', name: 'Dad', role: 'admin', avatarColor: '#22C55E' } as Profile;

beforeEach(() => {
  const instances = [instance('own', 'jack', 'Feed the Dog'), instance('sib', 'emma', 'Make Bed')];
  useChoreStore.setState({ getInstancesForDate: () => instances });
  useCalendarStore.setState({ selectedProfileIds: [] });
});

const openSheet = (label: string) => fireEvent.press(screen.getByLabelText(label));

describe('calendar day panel — who may complete what', () => {
  it("offers a kid only 'View Chore Details' on a sibling's chore", () => {
    useProfileStore.setState({ profiles: [dad, jack, emma], activeProfile: jack });
    render(<DayDetailPanel dateString={DAY} />);
    openSheet('Make Bed, incomplete');
    expect(screen.getByText('View Chore Details')).toBeTruthy();
    expect(screen.queryByText('Mark as Complete')).toBeNull();
  });

  it('still offers a kid Mark as Complete on their own chore', () => {
    useProfileStore.setState({ profiles: [dad, jack, emma], activeProfile: jack });
    render(<DayDetailPanel dateString={DAY} />);
    openSheet('Feed the Dog, incomplete');
    expect(screen.getByText('Mark as Complete')).toBeTruthy();
  });

  it("still offers a parent Mark as Complete on a kid's chore", () => {
    useProfileStore.setState({ profiles: [dad, jack, emma], activeProfile: dad });
    render(<DayDetailPanel dateString={DAY} />);
    openSheet('Make Bed, incomplete');
    expect(screen.getByText('Mark as Complete')).toBeTruthy();
  });
});
