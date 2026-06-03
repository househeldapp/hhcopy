/**
 * QA-7 — SetupRewardEditor full in-app parity (Bryson rebuild).
 *
 * Covers the per-user-pricing + limit-type fields added for literal parity
 * with (admin)/rewards/create.tsx:
 *   - per-user pricing is keyed by member NAME (resolved to Profile UUIDs at
 *     claim) and only lists members (role === 'member'), not admins
 *   - limit_type carries through
 *   - the zero-price-per-member guard blocks save with the in-app message
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import { SetupRewardEditor } from '../../src/components/setup/SetupRewardEditor';
import type { SetupMember, SetupReward } from '../../src/services/setup';

const members: SetupMember[] = [
  { name: 'Kid A', role: 'member' },
  { name: 'Mom', role: 'admin' },
];

function renderEditor(initial: SetupReward | null, onSave = jest.fn()) {
  render(
    <SetupRewardEditor
      visible
      initial={initial}
      canDelete
      members={members}
      onSave={onSave}
      onDelete={jest.fn()}
      onClose={jest.fn()}
    />
  );
  return onSave;
}

describe('SetupRewardEditor — per-user pricing (QA-7)', () => {
  it('lists only members (not admins) for per-user pricing', () => {
    renderEditor({
      name: 'Game time',
      price: 50,
      assigned_users: ['Kid A'],
      user_pricing: { 'Kid A': 30 },
    });

    expect(screen.getByText('Select members and set their price')).toBeTruthy();
    expect(screen.getByText('Kid A')).toBeTruthy();
    expect(screen.queryByText('Mom')).toBeNull(); // admin excluded
  });

  it('saves name-keyed assigned_users + user_pricing and carries limit_type', () => {
    const onSave = renderEditor({
      name: 'Game time',
      price: 50,
      limit_type: 'per_household',
      limit_period: 'unlimited',
      assigned_users: ['Kid A'],
      user_pricing: { 'Kid A': 30 },
    });

    fireEvent.press(screen.getByText('Save'));

    expect(onSave).toHaveBeenCalledTimes(1);
    const draft = onSave.mock.calls[0][0];
    expect(draft.assigned_users).toEqual(['Kid A']);
    expect(draft.user_pricing).toEqual({ 'Kid A': 30 });
    expect(draft.limit_type).toBe('per_household');
  });

  it('blocks save when a selected member has no price (in-app message)', () => {
    const onSave = renderEditor({
      name: 'Game time',
      price: 50,
      assigned_users: ['Kid A'],
      user_pricing: { 'Kid A': 0 },
    });

    fireEvent.press(screen.getByText('Save'));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText('Set a point cost for each selected member.')).toBeTruthy();
  });
});
