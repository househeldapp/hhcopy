import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';

import { Colors, Spacing, BorderRadius } from '../../../../src/constants';
import {
  Avatar,
  Button,
  CalendarDatePicker,
  DateWheelPicker,
  KeyboardDoneAccessory,
  ScreenHero,
  Text,
  TextInput,
} from '../../../../src/components/ui';
import { useChoreStore, useProfileStore } from '../../../../src/stores';
import { apiErrorAlert } from '../../../../src/utils/apiErrorAlert';
import type { ChoreInstance } from '../../../../src/types';

const ACTIVE_STATUSES: ChoreInstance['status'][] = [
  'incomplete',
  'upcoming',
  'awaiting_approval',
  'pending_request',
  'rejected',
];

// Bryson UR #11: number-pad has no Return key on iOS, so the points field
// needs the Done accessory to dismiss (same pattern as (setup)/members.tsx).
const POINTS_ACCESSORY_ID = 'request-points-done';

export default function NewRequestScreen() {
  const router = useRouter();
  const { choreId } = useLocalSearchParams<{ choreId: string }>();
  const chores = useChoreStore(s => s.chores);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const profiles = useProfileStore(s => s.profiles);
  const createRequestAssignment = useChoreStore(s => s.createRequestAssignment);

  const chore = useMemo(() => chores.find(c => c.id === choreId), [chores, choreId]);

  const [dueDate, setDueDate] = useState<Date>(new Date());
  const [dueTime, setDueTime] = useState<Date>(() => {
    const d = new Date();
    d.setHours(17, 0, 0, 0);
    return d;
  });
  const [rewardPoints, setRewardPoints] = useState<string>('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (chore && rewardPoints === '') {
      setRewardPoints(String(chore.defaultRequestPoints ?? 0));
    }
  }, [chore, rewardPoints]);

  const assignees = useMemo(() => profiles.filter(p => p.isActive), [profiles]);

  const blockedIds = useMemo(() => {
    const set = new Set<string>();
    for (const ci of choreInstances) {
      if (ci.choreId === choreId && ACTIVE_STATUSES.includes(ci.status)) {
        set.add(ci.assignedTo);
      }
    }
    return set;
  }, [choreInstances, choreId]);

  const completionCountFor = (profileId: string) =>
    choreInstances.filter(
      ci => ci.choreId === choreId && ci.assignedTo === profileId && ci.status === 'approved'
    ).length;

  const toggleSelect = (profileId: string) => {
    if (blockedIds.has(profileId)) return;
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(profileId)) next.delete(profileId);
      else next.add(profileId);
      return next;
    });
  };

  const canSubmit = selected.size > 0 && !submitting;

  const handleSubmit = async () => {
    if (!chore || selected.size === 0) return;
    setSubmitting(true);
    const pointsNum = rewardPoints === '' ? null : Math.max(0, parseInt(rewardPoints, 10) || 0);
    try {
      await createRequestAssignment({
        choreId: chore.id,
        assigneeIds: [...selected],
        dueDate: format(dueDate, 'yyyy-MM-dd'),
        dueTime: `${dueTime.getHours().toString().padStart(2, '0')}:${dueTime
          .getMinutes()
          .toString()
          .padStart(2, '0')}`,
        rewardPoints: pointsNum,
      });
      router.back();
    } catch (err) {
      // Surface backend's specific message ("Users already have an active
      // instance of this chore: [...]") instead of stringifying the
      // axios error, which yields "AxiosError: Request failed with
      // status code 400".
      apiErrorAlert(err, 'Could not create request');
    } finally {
      setSubmitting(false);
    }
  };

  if (!chore) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHero title="New Request" onBack={() => router.back()} />
        <Text variant="body" color={Colors.textSecondary} style={styles.emptyText}>
          Chore not found
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero title={`Request · ${chore.name}`} onBack={() => router.back()} />

      <ScrollView contentContainerStyle={styles.content}>
        <CalendarDatePicker
          value={dueDate}
          onChange={setDueDate}
          label="Due Date"
          minimumDate={new Date()}
        />
        <DateWheelPicker value={dueTime} onChange={setDueTime} mode="time" label="Due Time" />

        <View style={styles.field}>
          <TextInput
            label="Reward points (optional)"
            value={rewardPoints}
            onChangeText={setRewardPoints}
            keyboardType="number-pad"
            placeholder="0"
            inputAccessoryViewID={POINTS_ACCESSORY_ID}
          />
          <Text variant="caption" color={Colors.textTertiary}>
            Defaults to last value used for this chore. One value applies to everyone in this
            request.
          </Text>
        </View>

        <Text variant="caption" color={Colors.textSecondary} style={styles.sectionHeader}>
          Assign To
        </Text>
        {assignees.map(p => {
          const isBlocked = blockedIds.has(p.id);
          const isSelected = selected.has(p.id);
          const count = completionCountFor(p.id);
          return (
            <Pressable
              key={p.id}
              onPress={() => toggleSelect(p.id)}
              style={({ pressed }) => [
                styles.row,
                isSelected && styles.rowSelected,
                isBlocked && styles.rowBlocked,
                pressed && !isBlocked && styles.rowPressed,
              ]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isSelected, disabled: isBlocked }}
            >
              <Avatar
                name={p.name}
                size="sm"
                backgroundColor={p.avatarColor}
                imageUrl={p.avatarUrl}
              />
              <View style={styles.rowText}>
                <Text variant="body" weight="semiBold">
                  {p.name}
                </Text>
                <Text variant="caption" color={Colors.textSecondary}>
                  Completed {count} time{count === 1 ? '' : 's'}
                  {isBlocked ? ' · has active request' : ''}
                </Text>
              </View>
              <Ionicons
                name={isSelected ? 'checkmark-circle' : 'ellipse-outline'}
                size={22}
                color={
                  isBlocked
                    ? Colors.textTertiary
                    : isSelected
                      ? Colors.primary
                      : Colors.textSecondary
                }
              />
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.footer}>
        <Button
          title={`Send Request (${selected.size})`}
          onPress={handleSubmit}
          disabled={!canSubmit}
          fullWidth
        />
      </View>

      <KeyboardDoneAccessory nativeID={POINTS_ACCESSORY_ID} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.md, gap: Spacing.md, paddingBottom: Spacing.xl },
  field: { gap: Spacing.xs },
  sectionHeader: {
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: Spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  rowPressed: { opacity: 0.7 },
  rowSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.navBarActiveBg,
  },
  rowBlocked: { opacity: 0.5 },
  rowText: { flex: 1 },
  footer: {
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  emptyText: { textAlign: 'center', padding: Spacing.xl },
});
