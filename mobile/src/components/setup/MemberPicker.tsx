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

import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { AVATAR_PALETTE } from '../../constants/avatarPalette';
import { BorderRadius, Colors, Spacing } from '../../constants';
import type { SetupMember } from '../../services/setup';
import { formatDobWithAge } from '../../utils/formatDob';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { DateWheelPicker } from '../ui/DateWheelPicker';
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

// Backend stores DOB as a YYYY-MM-DD string (Django DateField). Format
// the Date locally rather than relying on toISOString(), which converts
// to UTC and can shift the date across midnight in negative-UTC zones.
function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function defaultDob(): Date {
  // Sensible mid-childhood anchor so the wheel doesn't open on today's
  // date (which is invalid for a kid). User can scroll up/down freely.
  const d = new Date();
  d.setFullYear(d.getFullYear() - 8);
  return d;
}

export function MemberPicker({ members, onChange }: MemberPickerProps) {
  const [name, setName] = useState('');
  const [role, setRole] = useState<'admin' | 'member'>(
    members.some(m => m.role === 'admin') ? 'member' : 'admin'
  );
  const [color, setColor] = useState<string>(() => pickDefaultColor(members));
  const [dobDate, setDobDate] = useState<Date>(() => defaultDob());
  const [dobTouched, setDobTouched] = useState(false);

  const dobBounds = useMemo(() => {
    // QA-Bryson #3: no hard age floor — the previous -18y minimum snapped
    // any earlier birth year back (e.g. 2008 in 2026), blocking adult-aged
    // kids. 120y back is a generous sanity bound; max stays today so
    // future dates remain unselectable.
    const today = new Date();
    const min = new Date();
    min.setFullYear(today.getFullYear() - 120);
    return { min, max: today };
  }, []);

  const handleAdd = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (role === 'member' && !dobTouched) return;
    const next: SetupMember = { name: trimmed, role, avatar_color: color };
    if (role === 'member') {
      next.date_of_birth = toIsoDate(dobDate);
    }
    const updated = [...members, next];
    onChange(updated);
    setName('');
    setDobDate(defaultDob());
    setDobTouched(false);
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
                  {member.date_of_birth ? ` · ${formatDobWithAge(member.date_of_birth)}` : ''}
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
          <DateWheelPicker
            // QA-9 #9: remount per add so the picker's internal opened/touched
            // state doesn't carry over to the next child (stale DOB on child 2+).
            key={members.length}
            value={dobDate}
            onChange={d => {
              setDobDate(d);
              setDobTouched(true);
            }}
            // QA-2 #5: count picker-open as the "touched" event. Without
            // this, a user whose kid's birthday happens to match the
            // default-shown date can never satisfy the dobTouched gate
            // (the wheel never moves → onChange never fires).
            onOpen={() => setDobTouched(true)}
            placeholder={dobTouched ? undefined : 'Select birthdate'}
            mode="date"
            label="Date of birth"
            minimumDate={dobBounds.min}
            maximumDate={dobBounds.max}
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
          disabled={!name.trim() || (role === 'member' && !dobTouched)}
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
