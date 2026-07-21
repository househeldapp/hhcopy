/**
 * Setup-wizard assignee scrub on member removal
 * (docs/sweeps/TESTEMAIL3_ASSIGNEE_BUG_RECON.md — criterion 5, wizard leg).
 *
 * Chore drafts store assignees by member NAME (resolved to Profile UUIDs at
 * commit-setup). Removing a member in the wizard left their name dangling in
 * chore assignments — at commit the name silently failed to resolve, so the
 * chore could land with zero assignments. The scrub removes a deleted
 * member's name from every chore draft the moment the roster changes, so
 * dangling names never reach commit.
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
jest.mock('../../src/services/api', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/services/api'),
  proactiveTokenRefresh: jest.fn(() => Promise.resolve()),
}));

import { useSetupStore } from '../../src/stores/setupStore';
import type { SetupChore, SetupMember } from '../../src/services/setup';

const MOM: SetupMember = { name: 'Mom', role: 'admin' };
const KID: SetupMember = { name: 'Kid', role: 'member' };
const SIS: SetupMember = { name: 'Sis', role: 'member' };

const chore = (name: string, assignees: string[]): SetupChore => ({
  name,
  schedule_type: 'recurring',
  recurrence_pattern: 'weekly',
  recurrence_days: [0],
  assignments: assignees.map((n, i) => ({ name: n, rotation_order: i })),
});

describe('setupStore — assignee scrub on member removal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSetupStore.getState().reset();
  });

  it("removing a member scrubs their name from every chore draft's assignments", () => {
    useSetupStore.setState({
      members: [MOM, KID, SIS],
      chores: [chore('Clean Windows', ['Kid']), chore('Dishes', ['Kid', 'Sis'])],
    });

    // The members screen patches the whole roster (MemberPicker onChange).
    useSetupStore.getState().patch({ members: [MOM, SIS] });

    const chores = useSetupStore.getState().chores;
    expect(chores[0].assignments).toEqual([]);
    expect(chores[1].assignments).toEqual([{ name: 'Sis', rotation_order: 1 }]);
  });

  it('a roster patch that removes nobody leaves chore drafts untouched', () => {
    const chores = [chore('Dishes', ['Kid'])];
    useSetupStore.setState({ members: [MOM, KID], chores });

    useSetupStore.getState().patch({ members: [MOM, KID, SIS] });

    expect(useSetupStore.getState().chores).toBe(chores);
  });

  it('non-member patches never touch chore drafts', () => {
    const chores = [chore('Dishes', ['Kid'])];
    useSetupStore.setState({ members: [MOM, KID], chores });

    useSetupStore.getState().patch({ householdName: 'Smith Family' });

    expect(useSetupStore.getState().chores).toBe(chores);
  });
});
