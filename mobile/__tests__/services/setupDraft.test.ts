/**
 * R2 — local setup-draft persistence. The bulky draft goes to a JSON file
 * (expo-file-system); the master PIN goes to SecureStore (never the file).
 */
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///doc/',
  writeAsStringAsync: jest.fn(() => Promise.resolve()),
  readAsStringAsync: jest.fn(),
  getInfoAsync: jest.fn(),
  deleteAsync: jest.fn(() => Promise.resolve()),
}));

import * as FileSystem from 'expo-file-system/legacy';
import * as SecureStore from 'expo-secure-store';

import { saveDraft, loadDraft, clearDraft, type SetupDraft } from '../../src/services/setupDraft';

const DRAFT: SetupDraft = {
  householdName: 'Fam',
  members: [{ name: 'Kid', role: 'member' }],
  chores: [],
  rewards: [],
  allowance: { period: 'disabled', auto_payout: true, per_user_amounts: {} },
  weeklyResetDay: 1,
  monthlyResetDay: 1,
};

const PATH = 'file:///doc/hh_setup_draft.json';
const PIN_KEY = 'hh_setup_master_pin';

describe('setupDraft persistence', () => {
  beforeEach(() => jest.clearAllMocks());

  it('saveDraft writes the JSON file and stores the PIN in SecureStore (not the file)', async () => {
    await saveDraft(DRAFT, '1234');
    expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(PATH, JSON.stringify(DRAFT));
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(PIN_KEY, '1234');
    // The PIN must not be in the file payload.
    const written = (FileSystem.writeAsStringAsync as jest.Mock).mock.calls[0][1];
    expect(written).not.toContain('1234');
  });

  it('loadDraft reassembles the draft from the file + the PIN from SecureStore', async () => {
    (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: true });
    (FileSystem.readAsStringAsync as jest.Mock).mockResolvedValue(JSON.stringify(DRAFT));
    (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce('1234');

    const { draft, masterPin } = await loadDraft();
    expect(draft?.householdName).toBe('Fam');
    expect(draft?.members).toHaveLength(1);
    expect(masterPin).toBe('1234');
  });

  it('loadDraft returns null draft when no file exists', async () => {
    (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: false });
    const { draft } = await loadDraft();
    expect(draft).toBeNull();
  });

  it('clearDraft deletes the PIN and the file', async () => {
    (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: true });
    await clearDraft();
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(PIN_KEY);
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith(PATH, { idempotent: true });
  });
});
