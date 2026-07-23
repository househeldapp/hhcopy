/**
 * Perf PR 2 — Fix #3: createChore resolves right after the optimistic push
 * (acceptance criteria 2/3).
 *
 * After the POST succeeds, createChore used to await the full loadFromApi
 * (two page_size=500 GETs) + generateInstancesIfNeeded before returning —
 * the caller's success toast and navigation waited on all of it. It now
 * resolves as soon as the created chore is pushed into the store; the
 * refetch + self-heal run un-awaited as background reconciliation. The
 * error path is unchanged: the POST is still awaited and rejections
 * re-throw for apiErrorAlert / onboarding's Promise.allSettled.
 */
import { useChoreStore } from '../../src/stores/choreStore';

jest.mock('../../src/services/chores', () => ({
  __esModule: true,
  createChore: jest.fn(),
  listChores: jest.fn(),
  listInstances: jest.fn(),
  triggerInstanceGeneration: jest.fn(),
}));

import * as choresApi from '../../src/services/chores';

const mockedCreate = choresApi.createChore as jest.Mock;
const mockedListChores = choresApi.listChores as jest.Mock;
const mockedListInstances = choresApi.listInstances as jest.Mock;
const mockedGenerate = choresApi.triggerInstanceGeneration as jest.Mock;

const createdChore = { id: 'c-new', name: 'Vacuum', assignments: [] } as never;

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => {
  jest.clearAllMocks();
  useChoreStore.setState({
    chores: [],
    choreInstances: [],
    loading: false,
    loaded: false,
    error: null,
    lastInstanceGeneration: 0,
  });
  mockedCreate.mockResolvedValue(createdChore);
  mockedListChores.mockResolvedValue([createdChore]);
  mockedListInstances.mockResolvedValue([]);
  mockedGenerate.mockResolvedValue(undefined);
});

describe('createChore — optimistic return', () => {
  it('resolves with the created chore even while the background refetch hangs', async () => {
    // Refetch never resolves — the old code would hang here forever.
    mockedListChores.mockReturnValue(new Promise(() => {}));
    mockedListInstances.mockReturnValue(new Promise(() => {}));

    const result = await useChoreStore.getState().createChore({ name: 'Vacuum' } as never);

    expect(result).toEqual(createdChore);
    // Optimistic push landed before the refetch settled anything.
    expect(useChoreStore.getState().chores).toContainEqual(createdChore);
  });

  it('still fires the background reconciliation (refetch + self-heal)', async () => {
    await useChoreStore.getState().createChore({ name: 'Vacuum' } as never);
    await flush();

    expect(mockedListChores).toHaveBeenCalled();
    expect(mockedListInstances).toHaveBeenCalled();
    // No future instances + stale generation marker → self-heal fires.
    expect(mockedGenerate).toHaveBeenCalled();
  });

  it('a failed POST still rejects for the caller (error path unchanged)', async () => {
    mockedCreate.mockRejectedValue(new Error('A chore with this name already exists.'));

    await expect(useChoreStore.getState().createChore({ name: 'Vacuum' } as never)).rejects.toThrow(
      'A chore with this name already exists.'
    );
    expect(useChoreStore.getState().chores).toHaveLength(0);
    expect(mockedListChores).not.toHaveBeenCalled();
  });

  it('a failed background refetch cannot reject createChore or crash (swallowed into store state)', async () => {
    mockedListChores.mockRejectedValue(new Error('network'));
    mockedListInstances.mockRejectedValue(new Error('network'));

    await expect(
      useChoreStore.getState().createChore({ name: 'Vacuum' } as never)
    ).resolves.toEqual(createdChore);
    await flush();

    // loadFromApi swallowed the failure into its error field; the created
    // chore from the optimistic push is still there.
    expect(useChoreStore.getState().chores).toContainEqual(createdChore);
    expect(useChoreStore.getState().error).toBe("Couldn't load your chores.");
  });
});
