/**
 * MemberPicker — add / edit / remove the family members during setup.
 *
 * The setup flow has no Household yet, so this is pure local state UI
 * over the SetupMember[] array. Edits are reflected in the parent
 * screen via the controlled onChange callback, which writes them to
 * setupStore which in turn debounce-syncs to the backend.
 *
 * UX:
 *   - List of existing members (Avatar + name + role badge + remove X).
 *   - Inline "add member" form below the list (name, role toggle, age,
 *     color picker). Submitting clears the form.
 *   - At least one admin is required by the backend — the parent
 *     screen enforces that gate before letting the user Continue.
 */

import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { AVATAR_PALETTE } from '../../constants/avatarPalette';
import { BorderRadius, Colors, Spacing } from '../../constants';
import type { SetupMember } from '../../services/setup';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { SegmentedToggle } from '../ui/SegmentedToggle';
import { Text } from '../ui/Text';
import { TextInput } from '../ui/TextInput';
import { AvatarColorPicker } from './AvatarColorPicker';

const ROLE_OPTIONS: { value: 'admin' | 'member'; label: string }[] = [
  { value: 'admin', label: 'Parent' },
  { value: 'member', label: 'Kid' },
];

interface MemberPickerProps {
  members: SetupMember[];
  onChange: (members: SetupMember[]) => void;
}

function pickDefaultColor(existing: SetupMember[]): string {
  const used = new Set(existing.map(m => m.avatar_color).filter(Boolean));
  for (const color of AVATAR_PALETTE) {
    if (!used.has(color)) return color;
  }
  return AVATAR_PALETTE[0];
}

export function MemberPicker({ members, onChange }: MemberPickerProps) {
  const [name, setName] = useState('');
  const [role, setRole] = useState<'admin' | 'member'>(
    members.some(m => m.role === 'admin') ? 'member' : 'admin'
  );
  const [color, setColor] = useState<string>(() => pickDefaultColor(members));
  const [dob, setDob] = useState('');

  const handleAdd = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const next: SetupMember = { name: trimmed, role, avatar_color: color };
    if (dob.trim()) next.date_of_birth = dob.trim();
    const updated = [...members, next];
    onChange(updated);
    setName('');
    setDob('');
    setColor(pickDefaultColor(updated));
    // After adding the first admin, default subsequent additions to kid role.
    if (role === 'admin') setRole('member');
  };

  const handleRemove = (idx: number) => {
    onChange(members.filter((_, i) => i !== idx));
  };

  return (
    <View style={styles.container}>
      {members.length > 0 ? (
        <View style={styles.list}>
          {members.map((member, idx) => (
            <View key={`${member.name}-${idx}`} style={styles.row}>
              <Avatar
                name={member.name}
                size="sm"
                backgroundColor={member.avatar_color ?? undefined}
              />
              <View style={styles.rowInfo}>
                <Text variant="body" weight="semiBold">
                  {member.name}
                </Text>
                <Text variant="caption" color={Colors.textSecondary}>
                  {member.role === 'admin' ? 'Parent' : 'Kid'}
                  {member.date_of_birth ? ` · DOB ${member.date_of_birth}` : ''}
                </Text>
              </View>
              <Pressable
                onPress={() => handleRemove(idx)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${member.name}`}
              >
                <Ionicons name="close-circle" size={22} color={Colors.textTertiary} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.form}>
        <Text variant="caption" color={Colors.textSecondary} style={styles.formLabel}>
          Add a family member
        </Text>
        <TextInput value={name} onChangeText={setName} placeholder="Name" autoCapitalize="words" />
        <SegmentedToggle options={ROLE_OPTIONS} value={role} onChange={setRole} fullWidth />
        {role === 'member' ? (
          <TextInput
            value={dob}
            onChangeText={setDob}
            placeholder="Date of birth (YYYY-MM-DD)"
            keyboardType="numeric"
          />
        ) : null}
        <View style={styles.colorRow}>
          <Text variant="caption" color={Colors.textSecondary}>
            Avatar color
          </Text>
          <AvatarColorPicker value={color} onChange={setColor} />
        </View>
        <Button
          title={role === 'admin' ? 'Add parent' : 'Add kid'}
          onPress={handleAdd}
          variant="secondary"
          disabled={!name.trim()}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.md,
  },
  list: {
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    padding: Spacing.sm,
    borderRadius: BorderRadius.lg,
  },
  rowInfo: {
    flex: 1,
    gap: 2,
  },
  form: {
    backgroundColor: Colors.surface,
    padding: Spacing.smPlus,
    borderRadius: BorderRadius.lg,
    gap: Spacing.sm,
  },
  formLabel: {
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  colorRow: {
    gap: Spacing.xs,
  },
});
