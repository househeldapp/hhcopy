/**
 * QA-6 Issue 1 — tapping the Schedule (i) in the setup chore editor opens
 * the ChoreSchedulingExplainer.
 *
 * NOTE: jest renders RN.Modal children regardless of native modal nesting,
 * so this guards the (i)→explainer WIRING (onPress → visible → content).
 * The actual iOS fix (explainer nested inside the editor's PortalSafeModal
 * so it presents over the open editor) is verified on a real device — web
 * stacking hid the original bug.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import { SetupChoreEditor } from '../../src/components/setup/SetupChoreEditor';
import type { SetupChore } from '../../src/services/setup';

const initial: SetupChore = { name: 'Wash dishes', schedule_type: 'recurring', reward_points: 5 };

describe('SetupChoreEditor — Schedule (i) explainer (QA-6 Issue 1)', () => {
  it('opens the Chore Scheduling explainer when the (i) is tapped', () => {
    render(
      <SetupChoreEditor
        visible
        initial={initial}
        canDelete
        onSave={jest.fn()}
        onDelete={jest.fn()}
        onClose={jest.fn()}
      />
    );

    // Not shown until tapped.
    expect(screen.queryByText('Chore Scheduling')).toBeNull();

    fireEvent.press(screen.getByLabelText('What does Schedule mean?'));

    expect(screen.getByText('Chore Scheduling')).toBeTruthy();
  });

  // Client-specified copy (Bryson, 2026-08-24). Nothing pinned this string
  // before, so a well-meaning reword could silently undo his wording. The
  // component has four render sites (setup editor, admin create/edit/detail)
  // and they all share this one instance.
  it('uses the client-specified On-Request wording', () => {
    render(
      <SetupChoreEditor
        visible
        initial={initial}
        canDelete
        onSave={jest.fn()}
        onDelete={jest.fn()}
        onClose={jest.fn()}
      />
    );
    fireEvent.press(screen.getByLabelText('What does Schedule mean?'));

    // "On-Request" is its own <Text> nested inside the paragraph <Text>, so
    // both the child and the parent match — getAllByText, not getByText.
    expect(screen.getAllByText(/On-Request/).length).toBeGreaterThan(0);
    expect(screen.getByText(/only occur when they are manually requested/)).toBeTruthy();
    // House style: em-dash, not a hyphen, in the parenthetical.
    expect(screen.getByText(/Take Out Trash — done whenever the bin is full/)).toBeTruthy();
  });
});
