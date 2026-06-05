/**
 * QA-10 Item 2 — the setup chore + reward editors expose the feedback FAB,
 * rendered as a DESCENDANT of the editor's PortalSafeModal (not a sibling).
 *
 * This is the structural guard for the QA-6 Issue 1/3 iOS modal-nesting class:
 * a feedback Modal can only present over the open editor modal on iOS if its
 * trigger lives inside the editor's PortalSafeModal subtree. A sibling-mounted
 * FAB (the broken pattern) would have NO RN.Modal ancestor. The actual on-iOS
 * presentation is device-verified before merge (jest renders RN.Modal children
 * regardless of native nesting — web/jest can't see the bug).
 */
import { Modal } from 'react-native';
import { render, screen } from '@testing-library/react-native';

import { SetupChoreEditor } from '../../src/components/setup/SetupChoreEditor';
import { SetupRewardEditor } from '../../src/components/setup/SetupRewardEditor';
import type { SetupChore, SetupMember, SetupReward } from '../../src/services/setup';

// Walk up from a node; true if any ancestor is the RN <Modal> (the native
// window PortalSafeModal renders on iOS). Sibling-mounted → no Modal ancestor.
function hasModalAncestor(node: { parent: unknown } | null): boolean {
  let n = node as { type?: unknown; parent?: unknown } | null;
  while (n) {
    if (n.type === Modal) return true;
    n = n.parent as { type?: unknown; parent?: unknown } | null;
  }
  return false;
}

const chore: SetupChore = { name: 'Wash dishes', schedule_type: 'recurring', reward_points: 5 };
const reward: SetupReward = { name: 'Game time', price: 50 };
const members: SetupMember[] = [
  { name: 'Kid A', role: 'member' },
  { name: 'Mom', role: 'admin' },
];

describe('Setup editors — feedback FAB inside the editor modal (QA-10 #2)', () => {
  it('SetupChoreEditor renders the feedback FAB as a PortalSafeModal descendant', () => {
    render(
      <SetupChoreEditor
        visible
        initial={chore}
        canDelete
        onSave={jest.fn()}
        onDelete={jest.fn()}
        onClose={jest.fn()}
      />
    );
    const fab = screen.getByLabelText('Send feedback');
    expect(hasModalAncestor(fab)).toBe(true);
  });

  it('SetupRewardEditor renders the feedback FAB as a PortalSafeModal descendant', () => {
    render(
      <SetupRewardEditor
        visible
        initial={reward}
        canDelete
        members={members}
        onSave={jest.fn()}
        onDelete={jest.fn()}
        onClose={jest.fn()}
      />
    );
    const fab = screen.getByLabelText('Send feedback');
    expect(hasModalAncestor(fab)).toBe(true);
  });
});
