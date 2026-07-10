/**
 * keyboardBarStore — ref-count for the shared <KeyboardDoneBar>.
 */
import { useKeyboardBarStore } from '../../src/stores/keyboardBarStore';

describe('keyboardBarStore', () => {
  beforeEach(() => useKeyboardBarStore.setState({ activeCount: 0 }));

  it('counts focused inputs up and down', () => {
    const { acquire, release } = useKeyboardBarStore.getState();
    acquire();
    acquire();
    expect(useKeyboardBarStore.getState().activeCount).toBe(2);
    release();
    expect(useKeyboardBarStore.getState().activeCount).toBe(1);
  });

  it('clamps at 0 so an extra release never goes negative', () => {
    const { acquire, release } = useKeyboardBarStore.getState();
    acquire();
    release();
    release();
    expect(useKeyboardBarStore.getState().activeCount).toBe(0);
  });
});
