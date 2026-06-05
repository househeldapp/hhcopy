/**
 * QA-9 #9 — adding a second child showed a stale DOB. DateWheelPicker keeps
 * internal "opened/touched" state that only resets on mount; the setup form
 * reuses one picker instance across adds, so child 2 inherited child 1's
 * touched state (placeholder gone, a default date shown, the touched-gate
 * mis-firing). Fix: key the picker on members.length so it remounts per add.
 */
import { useState } from 'react';
import { Platform } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';

import { MemberPicker } from '../../src/components/setup/MemberPicker';
import type { SetupMember } from '../../src/services/setup';

Platform.OS = 'ios';
jest.mock('@react-native-community/datetimepicker', () => {
  const RN = jest.requireActual('react-native');
  return function MockDateTimePicker() {
    return <RN.View testID="mock-native-picker" />;
  };
});

function Harness() {
  const [members, setMembers] = useState<SetupMember[]>([]);
  return <MemberPicker members={members} onChange={setMembers} />;
}

describe('MemberPicker — DOB resets per child (QA-9 #9)', () => {
  it('shows the birthdate placeholder again after adding a child', () => {
    render(<Harness />);

    // Add the first parent (role defaults to admin → no DOB gate).
    fireEvent.changeText(screen.getByPlaceholderText('Name'), 'Dad');
    fireEvent.press(screen.getByText('Add parent'));

    // Now on the kid form — fresh DOB picker shows its placeholder.
    expect(screen.getByText('Select birthdate')).toBeTruthy();

    // Open the picker (marks it touched → swaps placeholder for a date), then
    // add the first kid.
    fireEvent.press(screen.getByText('Select birthdate'));
    fireEvent.changeText(screen.getByPlaceholderText('Name'), 'KidOne');
    fireEvent.press(screen.getByText('Add kid'));

    // Child 2's DOB field must be fresh again — placeholder back. Without the
    // per-add remount it would still show child 1's stale touched date.
    expect(screen.getByText('Select birthdate')).toBeTruthy();
  });
});
