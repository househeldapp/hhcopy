import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { Href } from 'expo-router';
import { format, parseISO } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius } from '../../../src/constants';
import { useChoreStore, useProfileStore } from '../../../src/stores';
import type { ChoreInstance } from '../../../src/types';

const ACTIVE_STATUSES: ChoreInstance['status'][] = [
  'incomplete',
  'upcoming',
  'awaiting_approval',
  'pending_request',
  'rejected',
];

export default function RequestDetailScreen() {
  const router = useRouter();
  const { choreId } = useLocalSearchParams<{ choreId: string }>();
  const chores = useChoreStore(s => s.chores);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const listRequestAssignments = useChoreStore(s => s.listRequestAssignments);
  const approveChore = useChoreStore(s => s.approveChore);
  const rejectChore = useChoreStore(s => s.rejectChore);
  const cancelInstance = useChoreStore(s => s.cancelInstance);
  const acceptKidRequest = useChoreStore(s => s.acceptKidRequest);
  const declineKidRequest = useChoreStore(s => s.declineKidRequest);
  const profiles = useProfileStore(s => s.profiles);

  const chore = useMemo(() => chores.find(c => c.id === choreId), [chores, choreId]);

  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!choreId) return;
    setLoading(true);
    listRequestAssignments(choreId).finally(() => setLoading(false));
  }, [choreId, listRequestAssignments]);

  const activeRequests = useMemo(
    () =>
      choreInstances
        .filter(ci => ci.choreId === choreId && ACTIVE_STATUSES.includes(ci.status))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [choreInstances, choreId]
  );

  const nameFor = (profileId: string) => profiles.find(p => p.id === profileId)?.name ?? 'User';

  const handleApprove = (id: string) => approveChore(id);
  const handleReject = (id: string) => rejectChore(id, '');
  const handleCancel = (id: string) =>
    Alert.alert('Cancel request', 'Delete this request without rewarding the user?', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Cancel request', style: 'destructive', onPress: () => cancelInstance(id) },
    ]);
  const handleAccept = (id: string) => acceptKidRequest(id, null);
  const handleDecline = (id: string) =>
    Alert.alert('Decline request', 'Decline this chore request?', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => declineKidRequest(id, '') },
    ]);

  if (!chore) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
          </Pressable>
          <Text style={styles.title}>Requests</Text>
          <View style={{ width: 24 }} />
        </View>
        <Text style={styles.empty}>Chore not found</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <View style={styles.headerText}>
          {chore.icon ? <Text style={styles.icon}>{chore.icon}</Text> : null}
          <Text style={styles.title}>{chore.name}</Text>
        </View>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.sectionHeader}>
          Active Requests {loading ? '(loading…)' : `(${activeRequests.length})`}
        </Text>

        {activeRequests.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>No active requests.</Text>
          </View>
        ) : (
          activeRequests.map(ci => (
            <View key={ci.id} style={styles.card}>
              <View style={styles.cardTop}>
                <Text style={styles.cardName}>{nameFor(ci.assignedTo)}</Text>
                <Text style={styles.cardStatus}>{statusLabel(ci.status)}</Text>
              </View>
              <Text style={styles.cardMeta}>
                Due {format(parseISO(`${ci.dueDate}T${ci.dueTime}:00`), 'MMM d, h:mma')}
                {ci.perInstanceRewardPoints != null ? ` · ${ci.perInstanceRewardPoints} pts` : ''}
              </Text>

              <View style={styles.actions}>
                {ci.status === 'pending_request' ? (
                  <>
                    <Pressable
                      style={[styles.action, styles.approve]}
                      onPress={() => handleAccept(ci.id)}
                    >
                      <Text style={styles.actionText}>Accept</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.action, styles.reject]}
                      onPress={() => handleDecline(ci.id)}
                    >
                      <Text style={styles.actionText}>Decline</Text>
                    </Pressable>
                  </>
                ) : ci.status === 'awaiting_approval' ? (
                  <>
                    <Pressable
                      style={[styles.action, styles.approve]}
                      onPress={() => handleApprove(ci.id)}
                    >
                      <Text style={styles.actionText}>Approve</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.action, styles.reject]}
                      onPress={() => handleReject(ci.id)}
                    >
                      <Text style={styles.actionText}>Reject</Text>
                    </Pressable>
                  </>
                ) : null}
                <Pressable
                  style={[styles.action, styles.cancel]}
                  onPress={() => handleCancel(ci.id)}
                >
                  <Text style={styles.actionText}>Cancel</Text>
                </Pressable>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      <View style={styles.footer}>
        <Pressable
          onPress={() =>
            router.push({
              pathname: '/(admin)/requests/[choreId]/new',
              params: { choreId: chore.id },
            } as unknown as Href)
          }
          style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}
        >
          <Ionicons name="add" size={20} color={Colors.white} />
          <Text style={styles.ctaText}>New Request</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function statusLabel(s: ChoreInstance['status']): string {
  switch (s) {
    case 'pending_request':
      return 'Awaiting your acceptance';
    case 'awaiting_approval':
      return 'Awaiting your approval';
    case 'incomplete':
      return 'In progress';
    case 'upcoming':
      return 'Upcoming';
    case 'rejected':
      return 'Rejected — needs redo';
    default:
      return s;
  }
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
  headerText: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  title: { ...Typography.h3, color: Colors.textPrimary },
  icon: { fontSize: 22 },
  content: { padding: Spacing.md, paddingBottom: Spacing.xl, gap: Spacing.sm },
  sectionHeader: {
    ...Typography.caption,
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: Spacing.xs,
  },
  empty: { alignItems: 'center', padding: Spacing.xl },
  emptyText: { ...Typography.body, color: Colors.textSecondary },
  card: {
    backgroundColor: Colors.white,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  cardName: { ...Typography.body, fontWeight: '600', color: Colors.textPrimary },
  cardStatus: { ...Typography.caption, color: Colors.textSecondary },
  cardMeta: { ...Typography.caption, color: Colors.textTertiary, marginBottom: Spacing.sm },
  actions: { flexDirection: 'row', gap: Spacing.xs },
  action: {
    flex: 1,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
  },
  approve: { backgroundColor: Colors.success },
  reject: { backgroundColor: Colors.warning },
  cancel: { backgroundColor: Colors.error },
  actionText: { ...Typography.caption, color: Colors.white, fontWeight: '600' },
  footer: {
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: Colors.white,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    backgroundColor: Colors.primary,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  ctaPressed: { opacity: 0.85 },
  ctaText: { ...Typography.body, color: Colors.white, fontWeight: '600' },
});
