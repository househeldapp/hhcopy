/**
 * R2 — setupStore (client-buffered onboarding).
 *
 * signupLite creates the account (no child data) and flips auth; commitSetup
 * sends the buffered payload and maps the consent-gated outcomes — only a real
 * commit (committed/already_committed) refreshes profiles + carries the reward
 * reset days. The setup *services* + local-draft persistence are mocked.
 */
jest.mock('../../src/services/setup', () => ({
  __esModule: true,
  signupLite: jest.fn(),
  commitSetup: jest.fn(),
}));
jest.mock('../../src/services/auth', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/services/auth'),
  me: jest.fn(),
}));
jest.mock('../../src/services/setupDraft', () => ({
  __esModule: true,
  saveDraft: jest.fn(() => Promise.resolve()),
  loadDraft: jest.fn(() => Promise.resolve({ draft: null, masterPin: '' })),
  clearDraft: jest.fn(() => Promise.resolve()),
}));

import { useSetupStore } from '../../src/stores/setupStore';
import { useAuthStore } from '../../src/stores/authStore';
import { useProfileStore } from '../../src/stores/profileStore';
import { useRewardStore } from '../../src/stores/rewardStore';
import * as setupService from '../../src/services/setup';
import * as authService from '../../src/services/auth';
import * as setupDraft from '../../src/services/setupDraft';

describe('setupStore (R2)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSetupStore.getState().reset();
    useAuthStore.setState({ isAuthenticated: false, user: null });
    // Don't run the real cross-store mappers in these unit tests.
    jest.spyOn(useProfileStore.getState(), 'loadFromApiUser').mockImplementation(() => {});
  });

  describe('signupLite', () => {
    it('sends household name + master PIN from the buffer, flips auth, loads the user', async () => {
      (setupService.signupLite as jest.Mock).mockResolvedValue({
        user: { id: 'u1', email: 'p@example.com' },
        tokens: { access: 'a', refresh: 'r' },
      });
      useSetupStore.setState({ householdName: 'Smith Family', masterPin: '4321' });

      await useSetupStore.getState().signupLite({
        email: 'p@example.com',
        password: 'pw12345678',
        coppa_consent: true,
        parental_disclosure_consent: true,
      });

      expect(setupService.signupLite).toHaveBeenCalledWith({
        email: 'p@example.com',
        password: 'pw12345678',
        household_name: 'Smith Family',
        master_pin: '4321',
        coppa_consent: true,
        parental_disclosure_consent: true,
      });
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(useProfileStore.getState().loadFromApiUser).toHaveBeenCalled();
      // The local draft is flushed before leaving the account screen.
      expect(setupDraft.saveDraft).toHaveBeenCalled();
    });
  });

  describe('commitSetup', () => {
    it('on "committed": refreshes the user and carries reward reset days', async () => {
      (setupService.commitSetup as jest.Mock).mockResolvedValue('committed');
      (authService.me as jest.Mock).mockResolvedValue({ id: 'u1', email: 'p@example.com' });
      const weekly = jest.spyOn(useRewardStore.getState(), 'setWeeklyResetDay');
      const monthly = jest.spyOn(useRewardStore.getState(), 'setMonthlyResetDay');
      useSetupStore.setState({
        members: [{ name: 'Mom', role: 'admin' }],
        weeklyResetDay: 3,
        monthlyResetDay: 5,
      });

      const outcome = await useSetupStore.getState().commitSetup();

      expect(outcome).toBe('committed');
      expect(setupService.commitSetup).toHaveBeenCalledWith({
        members: [{ name: 'Mom', role: 'admin' }],
        chores: [],
        rewards: [],
        allowance: expect.any(Object),
      });
      expect(authService.me).toHaveBeenCalled();
      expect(weekly).toHaveBeenCalledWith(3);
      expect(monthly).toHaveBeenCalledWith(5);
    });

    it('on "consent_pending": returns early without refreshing the user', async () => {
      (setupService.commitSetup as jest.Mock).mockResolvedValue('consent_pending');

      const outcome = await useSetupStore.getState().commitSetup();

      expect(outcome).toBe('consent_pending');
      expect(authService.me).not.toHaveBeenCalled();
    });
  });

  describe('hydrate', () => {
    it('loads the buffered draft + master PIN from local storage', async () => {
      (setupDraft.loadDraft as jest.Mock).mockResolvedValue({
        draft: {
          householdName: 'Resumed Fam',
          members: [{ name: 'Kid', role: 'member' }],
          chores: [],
          rewards: [],
          allowance: { period: 'disabled', auto_payout: true, per_user_amounts: {} },
          weeklyResetDay: 2,
          monthlyResetDay: 4,
        },
        masterPin: '9999',
      });

      await useSetupStore.getState().hydrate();

      const s = useSetupStore.getState();
      expect(s.householdName).toBe('Resumed Fam');
      expect(s.masterPin).toBe('9999');
      expect(s.members).toHaveLength(1);
      expect(s.hydrated).toBe(true);
    });
  });
});
