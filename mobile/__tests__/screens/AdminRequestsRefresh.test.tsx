/**
 * QA-6 follow-up — the admin "Requests" screen must reload on focus so a
 * just-accepted kid request drops off the "Incoming — from kids" list
 * (it previously loaded only on mount → stale after accept→back).
 */
import { render, waitFor } from '@testing-library/react-native';

// useFocusEffect → run via a real effect so the focus reload fires once
// after mount (the global mock is a no-op).
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
    useFocusEffect: (cb: () => void) => React.useEffect(cb, []),
  };
});

import RequestsScreen from '../../app/(admin)/requests/index';
import { useChoreStore, useProfileStore } from '../../src/stores';

describe('Admin Requests — refresh on focus (QA-6 follow-up)', () => {
  it('calls load() on focus so the list reflects post-accept state', async () => {
    const load = jest.fn(() => Promise.resolve());
    useChoreStore.setState({
      chores: [],
      choreInstances: [],
      load,
      declineKidRequest: jest.fn(),
      cancelInstance: jest.fn(),
    });
    useProfileStore.setState({ profiles: [] });

    render(<RequestsScreen />);

    await waitFor(() => expect(load).toHaveBeenCalled());
  });
});
