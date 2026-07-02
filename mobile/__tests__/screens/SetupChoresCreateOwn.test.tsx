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
    SetupChoreEditor: ({
      visible,
      initial,
      initialRotationMode,
    }: {
      visible: boolean;
      initial: unknown;
      initialRotationMode?: string;
    }) => (
      <Text>{`editor:${visible ? 'open' : 'closed'}:${initial === null ? 'blank' : 'prefilled'}:${initialRotationMode ?? 'unset'}`}</Text>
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
    expect(screen.getByText('editor:closed:blank:same')).toBeTruthy();
  });

  it('opens the editor in blank mode when the card is tapped', () => {
    render(<SetupChores />);
    fireEvent.press(screen.getByText('Create your own'));
    expect(screen.getByText('editor:open:blank:same')).toBeTruthy();
  });
});

describe('Setup chores — preset assignment-mode seed (Bryson UR #12)', () => {
  beforeEach(() => {
    useSetupStore.setState({ chores: [] });
  });

  it('opens a rotate-flagged preset with initialRotationMode=rotate', () => {
    render(<SetupChores />);
    fireEvent.press(screen.getByLabelText('Add Set Table'));
    expect(screen.getByText('editor:open:prefilled:rotate')).toBeTruthy();
  });

  it('opens an unflagged preset with initialRotationMode=same', () => {
    render(<SetupChores />);
    fireEvent.press(screen.getByLabelText('Add Make Bed'));
    expect(screen.getByText('editor:open:prefilled:same')).toBeTruthy();
  });
});
