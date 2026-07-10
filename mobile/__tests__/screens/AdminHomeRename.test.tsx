/**
 * Bryson QA #5 — rename the household from the dashboard header.
 *
 * The pencil next to the household name opens a rename modal that PATCHes
 * via the existing auth.updateHouseholdSettings (name has always been a
 * writable field on /household/) and reflects the server response into the
 * profile store. Admin-gated by virtue of living behind the (admin) group's
 * PIN gate — no separate gate needed here.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

import AdminHome from '../../app/(admin)/index';
import * as auth from '../../src/services/auth';
import { useProfileStore } from '../../src/stores';
import type { Household } from '../../src/types';

jest.mock('../../src/services/auth', () => ({
  updateHouseholdSettings: jest.fn(),
}));

const mockedUpdate = auth.updateHouseholdSettings as jest.Mock;

function household(overrides: Partial<Household> = {}): Household {
  return {
    id: 'hh-1',
    name: 'Test Fam',
    masterPin: '',
    createdAt: '2026-01-01T00:00:00Z',
    onboardingCompletedAt: '2026-01-02T00:00:00Z',
    timezone: 'America/New_York',
    timezoneManuallySet: false,
    dailyCheckinHour: 8,
    ...overrides,
  };
}

describe('Admin home — household rename (Bryson QA #5)', () => {
  beforeEach(() => {
    mockedUpdate.mockReset();
    useProfileStore.setState({ profiles: [], household: household() });
  });

  it('shows the rename affordance next to the household name', () => {
    render(<AdminHome />);
    expect(screen.getByText('Test Fam')).toBeTruthy();
    expect(screen.getByLabelText('Rename household')).toBeTruthy();
  });

  it('renames via the existing household PATCH and reflects the response', async () => {
    mockedUpdate.mockResolvedValue(household({ name: 'The Johnsons' }));
    render(<AdminHome />);

    fireEvent.press(screen.getByLabelText('Rename household'));
    const input = screen.getByPlaceholderText('e.g. The Johnson Family');
    expect(input.props.value).toBe('Test Fam');

    fireEvent.changeText(input, 'The Johnsons');
    fireEvent.press(screen.getByText('Save'));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith({ name: 'The Johnsons' }));
    await waitFor(() => expect(useProfileStore.getState().household?.name).toBe('The Johnsons'));
  });

  it('does not PATCH when the name is unchanged or empty', async () => {
    render(<AdminHome />);

    fireEvent.press(screen.getByLabelText('Rename household'));
    fireEvent.press(screen.getByText('Save'));
    await waitFor(() => expect(mockedUpdate).not.toHaveBeenCalled());

    fireEvent.press(screen.getByLabelText('Rename household'));
    fireEvent.changeText(screen.getByPlaceholderText('e.g. The Johnson Family'), '   ');
    // Whitespace-only trims to empty — guarded, no PATCH.
    fireEvent.press(screen.getByText('Save'));
    await waitFor(() => expect(mockedUpdate).not.toHaveBeenCalled());
  });
});
