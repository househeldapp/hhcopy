/**
 * QA-3 Item 2 — the setup chore catalog shows a "Create your own" card
 * that opens SetupChoreEditor in blank mode (initial === null).
 *
 * SetupChoreEditor is stubbed so the test asserts the screen's wiring
 * (visible + initial props) rather than the modal's internals, which
 * are covered by SetupChoreEditorPoints.test.tsx.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

jest.mock('../../src/components/setup/SetupChoreEditor', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    SetupChoreEditor: ({ visible, initial }: { visible: boolean; initial: unknown }) => (
      <Text>{`editor:${visible ? 'open' : 'closed'}:${initial === null ? 'blank' : 'prefilled'}`}</Text>
    ),
  };
});

import SetupChores from '../../app/(setup)/chores';
import { useSetupStore } from '../../src/stores';

describe('Setup chores — Create your own card (QA-3 Item 2)', () => {
  beforeEach(() => {
    useSetupStore.setState({ chores: [] });
  });

  it('renders a "Create your own" card with the editor initially closed', () => {
    render(<SetupChores />);
    expect(screen.getByText('Create your own')).toBeTruthy();
    expect(screen.getByText('editor:closed:blank')).toBeTruthy();
  });

  it('opens the editor in blank mode when the card is tapped', () => {
    render(<SetupChores />);
    fireEvent.press(screen.getByText('Create your own'));
    expect(screen.getByText('editor:open:blank')).toBeTruthy();
  });
});
