import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ScrollView, Text as RNText } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import type { Href } from 'expo-router';
import { format, parseISO } from 'date-fns';

import { Colors, Spacing, BorderRadius } from '../../../src/constants';
import { useChoreStore, useProfileStore } from '../../../src/stores';
import { Button, ConfirmDialog, ScreenHero, Text } from '../../../src/components/ui';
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
  const declineKidRequest = useChoreStore(s => s.declineKidRequest);
  const profiles = useProfileStore(s => s.profiles);

  const chore = useMemo(() => chores.find(c => c.id === choreId), [chores, choreId]);

  const [loading, setLoading] = useState(false);
  const [pendingCancelId, setPendingCancelId] = useState<string | null>(null);
  const [pendingDeclineId, setPendingDeclineId] = useState<string | null>(null);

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
  const handleCancel = (id: string) => setPendingCancelId(id);
  // Item 13: accept now opens the points-config screen (pre-filled with
  // this requesting kid) instead of accepting immediately with no points.
  const handleAccept = (id: string) =>
    router.push({
      pathname: '/(admin)/requests/accept/[instanceId]',
      params: { instanceId: id },
    } as unknown as Href);
  const handleDecline = (id: string) => setPendingDeclineId(id);

  const handleCancelConfirm = () => {
    if (pendingCancelId) cancelInstance(pendingCancelId);
    setPendingCancelId(null);
  };

  const handleDeclineConfirm = () => {
    if (pendingDeclineId) declineKidRequest(pendingDeclineId, '');
    setPendingDeclineId(null);
  };

  if (!chore) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHero title="Requests" onBack={() => router.back()} />
        <View style={styles.empty}>
          <Text variant="body" color={Colors.textSecondary}>
            Chore not found
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero
        title={chore.name}
        subtitle={chore.icon ? undefined : undefined}
        onBack={() => router.back()}
        trailing={chore.icon ? <RNText style={styles.icon}>{chore.icon}</RNText> : null}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="caption" color={Colors.textSecondary} style={styles.sectionHeader}>
          Active Requests {loading ? '(loading…)' : `(${activeRequests.length})`}
        </Text>

        {activeRequests.length === 0 ? (
          <View style={styles.empty}>
            <Text variant="body" color={Colors.textSecondary}>
              No active requests.
            </Text>
          </View>
        ) : (
          activeRequests.map(ci => (
            <View key={ci.id} style={styles.card}>
              <View style={styles.cardTop}>
                <Text variant="body" weight="semiBold">
                  {nameFor(ci.assignedTo)}
                </Text>
                <Text variant="caption" color={Colors.textSecondary}>
                  {statusLabel(ci.status)}
                </Text>
              </View>
              <Text variant="caption" color={Colors.textTertiary} style={styles.cardMetaSpacing}>
                Due {format(parseISO(`${ci.dueDate}T${ci.dueTime}:00`), 'MMM d, h:mma')}
                {ci.perInstanceRewardPoints != null ? ` · ${ci.perInstanceRewardPoints} pts` : ''}
              </Text>

              <View style={styles.actions}>
                {ci.status === 'pending_request' ? (
                  <>
                    <Pressable
                      style={[styles.action, { backgroundColor: Colors.success }]}
                      onPress={() => handleAccept(ci.id)}
                      accessibilityRole="button"
                    >
                      <Text variant="caption" weight="semiBold" color={Colors.white}>
                        Accept
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[styles.action, { backgroundColor: Colors.warning }]}
                      onPress={() => handleDecline(ci.id)}
                      accessibilityRole="button"
                    >
                      <Text variant="caption" weight="semiBold" color={Colors.white}>
                        Decline
                      </Text>
                    </Pressable>
                  </>
                ) : ci.status === 'awaiting_approval' ? (
                  <>
                    <Pressable
                      style={[styles.action, { backgroundColor: Colors.success }]}
                      onPress={() => handleApprove(ci.id)}
                      accessibilityRole="button"
                    >
                      <Text variant="caption" weight="semiBold" color={Colors.white}>
                        Approve
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[styles.action, { backgroundColor: Colors.warning }]}
                      onPress={() => handleReject(ci.id)}
                      accessibilityRole="button"
                    >
                      <Text variant="caption" weight="semiBold" color={Colors.white}>
                        Reject
                      </Text>
                    </Pressable>
                  </>
                ) : null}
                <Pressable
                  style={[styles.action, { backgroundColor: Colors.error }]}
                  onPress={() => handleCancel(ci.id)}
                  accessibilityRole="button"
                >
                  <Text variant="caption" weight="semiBold" color={Colors.white}>
                    Cancel
                  </Text>
                </Pressable>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      <View style={styles.footer}>
        <Button
          title="New Request"
          variant="primary"
          fullWidth
          onPress={() =>
            router.push({
              pathname: '/(admin)/requests/[choreId]/new',
              params: { choreId: chore.id },
            } as unknown as Href)
          }
        />
      </View>
      <ConfirmDialog
        visible={pendingCancelId !== null}
        title="Cancel request"
        message="Delete this request without rewarding the user?"
        confirmLabel="Continue"
        cancelLabel="Keep"
        destructive
        onConfirm={handleCancelConfirm}
        onCancel={() => setPendingCancelId(null)}
      />
      <ConfirmDialog
        visible={pendingDeclineId !== null}
        title="Decline request"
        message="Decline this chore request?"
        confirmLabel="Decline"
        cancelLabel="Keep"
        destructive
        onConfirm={handleDeclineConfirm}
        onCancel={() => setPendingDeclineId(null)}
      />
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
  icon: { fontSize: 22, lineHeight: 27 },
  content: { padding: Spacing.md, paddingBottom: Spacing.xl, gap: Spacing.sm },
  sectionHeader: {
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: Spacing.xs,
  },
  empty: { alignItems: 'center', padding: Spacing.xl },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    // Large text / narrow phones: the value wraps below its label instead of
    // running off the right edge.
    flexWrap: 'wrap',
    columnGap: Spacing.sm,
    marginBottom: 4,
  },
  cardMetaSpacing: {
    marginBottom: Spacing.sm,
  },
  actions: { flexDirection: 'row', gap: Spacing.xs },
  action: {
    flex: 1,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
  },
  footer: {
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: Colors.surface,
  },
});
