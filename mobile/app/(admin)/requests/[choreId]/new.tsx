import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius } from '../../../../src/constants';
import {
  Button,
  CalendarDatePicker,
  DateWheelPicker,
  TextInput,
} from '../../../../src/components/ui';
import { Avatar } from '../../../../src/components/ui/Avatar';
import { useChoreStore, useProfileStore } from '../../../../src/stores';
import type { ChoreInstance } from '../../../../src/types';

const ACTIVE_STATUSES: ChoreInstance['status'][] = [
  'incomplete',
  'upcoming',
  'awaiting_approval',
  'pending_request',
  'rejected',
];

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

  // Which profiles already have an active instance of this chore?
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
      Alert.alert('Could not create request', String(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (!chore) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
          </Pressable>
          <Text style={styles.title}>New Request</Text>
          <View style={{ width: 24 }} />
        </View>
        <Text style={styles.emptyText}>Chore not found</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          Request · {chore.name}
        </Text>
        <View style={{ width: 24 }} />
      </View>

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
          />
          <Text style={styles.hint}>
            Defaults to last value used for this chore. One value applies to everyone in this
            request.
          </Text>
        </View>

        <Text style={styles.sectionHeader}>Assign To</Text>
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
            >
              <Avatar
                name={p.name}
                size="sm"
                backgroundColor={p.avatarColor}
                imageUrl={p.avatarUrl}
              />
              <View style={styles.rowText}>
                <Text style={styles.rowName}>{p.name}</Text>
                <Text style={styles.rowMeta}>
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
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  title: { ...Typography.h3, color: Colors.textPrimary, flex: 1, marginHorizontal: Spacing.sm },
  content: { padding: Spacing.md, gap: Spacing.md, paddingBottom: Spacing.xl },
  field: { gap: Spacing.xs },
  hint: { ...Typography.caption, color: Colors.textTertiary },
  sectionHeader: {
    ...Typography.caption,
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: Spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    backgroundColor: Colors.white,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  rowPressed: { opacity: 0.7 },
  rowSelected: { borderColor: Colors.primary, backgroundColor: `${Colors.primary}0D` },
  rowBlocked: { opacity: 0.5 },
  rowText: { flex: 1 },
  rowName: { ...Typography.body, color: Colors.textPrimary, fontWeight: '600' },
  rowMeta: { ...Typography.caption, color: Colors.textSecondary },
  footer: {
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: Colors.white,
  },
  emptyText: { ...Typography.body, color: Colors.textSecondary, textAlign: 'center' },
});
