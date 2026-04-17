import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius } from '../../../src/constants';
import { TextInput } from '../../../src/components/ui';
import { useChoreStore, useProfileStore } from '../../../src/stores';
import type { ChoreInstance } from '../../../src/types';

const ACTIVE_STATUSES: ChoreInstance['status'][] = [
  'incomplete',
  'upcoming',
  'awaiting_approval',
  'pending_request',
];

function formatCountdown(dueDate: string, dueTime: string): { label: string; overdue: boolean } {
  const due = parseISO(`${dueDate}T${dueTime || '23:59'}:00`);
  const diff = differenceInCalendarDays(due, new Date());
  if (diff < 0) return { label: `${Math.abs(diff)}d overdue`, overdue: true };
  if (diff === 0) return { label: 'Due today', overdue: false };
  if (diff === 1) return { label: 'Due tomorrow', overdue: false };
  return { label: `Due in ${diff}d`, overdue: false };
}

export default function KidRequestScreen() {
  const router = useRouter();
  const chores = useChoreStore(s => s.chores);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const load = useChoreStore(s => s.load);
  const kidRequestChore = useChoreStore(s => s.kidRequestChore);
  const cancelInstance = useChoreStore(s => s.cancelInstance);
  const activeProfile = useProfileStore(s => s.activeProfile);

  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onRequestChores = useMemo(() => {
    const q = query.trim().toLowerCase();
    return chores
      .filter(c => c.scheduleType === 'on_request' && c.isActive)
      .filter(c => !q || c.name.toLowerCase().includes(q));
  }, [chores, query]);

  // Returns the kid's active instance for a chore (used to decide Request vs Cancel).
  const activeInstanceFor = (choreId: string): ChoreInstance | undefined =>
    choreInstances.find(
      ci =>
        ci.choreId === choreId &&
        ci.assignedTo === activeProfile?.id &&
        ACTIVE_STATUSES.includes(ci.status)
    );

  // Next upcoming due date across the whole household for this chore (for countdown).
  const nextDueFor = (choreId: string): ChoreInstance | undefined => {
    return choreInstances
      .filter(ci => ci.choreId === choreId && ACTIVE_STATUSES.includes(ci.status))
      .sort((a, b) => `${a.dueDate}T${a.dueTime}`.localeCompare(`${b.dueDate}T${b.dueTime}`))[0];
  };

  const handleRequest = async (choreId: string) => {
    if (!activeProfile) return;
    setBusyId(choreId);
    await kidRequestChore(choreId, activeProfile.id);
    setBusyId(null);
  };

  const handleCancel = async (instanceId: string) => {
    setBusyId(instanceId);
    await cancelInstance(instanceId);
    setBusyId(null);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.title}>Request a Chore</Text>
        <View style={{ width: 24 }} />
      </View>

      <Text style={styles.intro}>
        Tap Request to ask a parent if you can do a chore. They&apos;ll approve or decline.
      </Text>

      <View style={styles.searchRow}>
        <TextInput value={query} onChangeText={setQuery} placeholder="Search chores" />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {onRequestChores.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="hand-left-outline" size={48} color={Colors.textTertiary} />
            <Text style={styles.emptyText}>No chores available to request</Text>
          </View>
        ) : (
          onRequestChores.map(c => {
            const mine = activeInstanceFor(c.id);
            const upcoming = nextDueFor(c.id);
            const busy = busyId === c.id || (mine && busyId === mine.id);
            const countdown = upcoming
              ? formatCountdown(upcoming.dueDate, upcoming.dueTime)
              : null;
            return (
              <View key={c.id} style={styles.row}>
                {c.icon ? <Text style={styles.icon}>{c.icon}</Text> : null}
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle}>{c.name}</Text>
                  {countdown ? (
                    <Text
                      style={[
                        styles.rowSubtitle,
                        countdown.overdue && { color: Colors.error },
                      ]}
                    >
                      {countdown.label}
                    </Text>
                  ) : c.description ? (
                    <Text style={styles.rowSubtitle} numberOfLines={1}>
                      {c.description}
                    </Text>
                  ) : (
                    <Text style={styles.rowSubtitle}>No active requests</Text>
                  )}
                </View>
                {mine ? (
                  <Pressable
                    style={[styles.cta, styles.ctaCancel, busy && styles.ctaDisabled]}
                    onPress={() => handleCancel(mine.id)}
                    disabled={busy}
                  >
                    <Text style={styles.ctaText}>{busy ? '…' : 'Cancel'}</Text>
                  </Pressable>
                ) : (
                  <Pressable
                    style={[styles.cta, busy && styles.ctaDisabled]}
                    onPress={() => handleRequest(c.id)}
                    disabled={busy}
                  >
                    <Text style={styles.ctaText}>{busy ? '…' : 'Request'}</Text>
                  </Pressable>
                )}
              </View>
            );
          })
        )}
      </ScrollView>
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
  title: { ...Typography.h3, color: Colors.textPrimary },
  intro: {
    ...Typography.caption,
    color: Colors.textSecondary,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  searchRow: { paddingHorizontal: Spacing.md },
  content: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: Spacing.xl },
  empty: { alignItems: 'center', paddingTop: Spacing.xl, gap: Spacing.sm },
  emptyText: { ...Typography.body, color: Colors.textSecondary },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    backgroundColor: Colors.white,
    borderRadius: BorderRadius.md,
  },
  icon: { fontSize: 28 },
  rowText: { flex: 1 },
  rowTitle: { ...Typography.body, color: Colors.textPrimary, fontWeight: '600' },
  rowSubtitle: { ...Typography.caption, color: Colors.textSecondary },
  cta: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    minWidth: 76,
    alignItems: 'center',
  },
  ctaCancel: { backgroundColor: Colors.error },
  ctaDisabled: { opacity: 0.6 },
  ctaText: { ...Typography.caption, color: Colors.white, fontWeight: '600' },
});
