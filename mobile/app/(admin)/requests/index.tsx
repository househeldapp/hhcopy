// Parent Requests screen — two tabs + sticky footer.
// Tab 1 "Chores": searchable on-request chore library. Tap Request → new
//   assignment form (points + due time + user picker).
// Tab 2 "Requests": combined active-instance list grouped into
//   Incoming (kid-initiated, pending parent acceptance) at top and
//   Outgoing (parent-initiated assignments in flight) below. Each group
//   collapsible.
// Footer: Send custom notification.

import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { Href } from 'expo-router';
import { parseISO, differenceInCalendarDays } from 'date-fns';

import { Colors, Spacing, BorderRadius, Layout } from '../../../src/constants';
import {
  Button,
  ConfirmDialog,
  EmojiIcon,
  ScreenHero,
  SegmentedToggle,
  Text,
  TextInput,
} from '../../../src/components/ui';
import { useChoreStore, useProfileStore } from '../../../src/stores';
import type { ChoreInstance } from '../../../src/types';

type TabKey = 'chores' | 'requests';

const ACTIVE_STATUSES: ChoreInstance['status'][] = [
  'incomplete',
  'upcoming',
  'awaiting_approval',
  'pending_request',
  'rejected',
];

function formatCountdown(dueDate: string, dueTime: string) {
  const due = parseISO(`${dueDate}T${dueTime || '23:59'}:00`);
  const diff = differenceInCalendarDays(due, new Date());
  if (diff < 0) return { label: `${Math.abs(diff)}d overdue`, overdue: true };
  if (diff === 0) return { label: 'Due today', overdue: false };
  if (diff === 1) return { label: 'Due tomorrow', overdue: false };
  return { label: `Due in ${diff}d`, overdue: false };
}

export default function RequestsScreen() {
  const router = useRouter();
  const chores = useChoreStore(s => s.chores);
  const instances = useChoreStore(s => s.choreInstances);
  const load = useChoreStore(s => s.load);
  const declineKidRequest = useChoreStore(s => s.declineKidRequest);
  const cancelInstance = useChoreStore(s => s.cancelInstance);
  const profiles = useProfileStore(s => s.profiles);

  const [tab, setTab] = useState<TabKey>('chores');
  const [query, setQuery] = useState('');
  const [incomingOpen, setIncomingOpen] = useState(true);
  const [outgoingOpen, setOutgoingOpen] = useState(true);
  const [pendingCancel, setPendingCancel] = useState<{
    instanceId: string;
    who: string;
    what: string;
  } | null>(null);
  const [pendingDecline, setPendingDecline] = useState<{
    instanceId: string;
    who: string;
    what: string;
  } | null>(null);

  // QA-6 follow-up: reload on every focus (not just mount) so the
  // "Incoming — from kids" list drops a request that was just accepted on
  // the config screen. Completes the admin/kid refresh symmetry — QA-6
  // Issue 6 fixed the kid's destination list; this fixes the admin's
  // originating list (same staleness class).
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // Pull-to-refresh for user-driven refresh (mirrors the kid chores list).
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await useChoreStore.getState().load();
    } finally {
      setRefreshing(false);
    }
  }, []);

  const onRequestChores = useMemo(() => {
    const q = query.trim().toLowerCase();
    return chores
      .filter(c => c.scheduleType === 'on_request' && c.isActive)
      .filter(c => !q || c.name.toLowerCase().includes(q));
  }, [chores, query]);

  const nextUpcomingFor = (choreId: string): ChoreInstance | undefined =>
    instances
      .filter(ci => ci.choreId === choreId && ACTIVE_STATUSES.includes(ci.status))
      .sort((a, b) => `${a.dueDate}T${a.dueTime}`.localeCompare(`${b.dueDate}T${b.dueTime}`))[0];

  const incoming = useMemo(
    () =>
      instances
        .filter(ci => ci.status === 'pending_request')
        .sort((a, b) => b.dueDate.localeCompare(a.dueDate)),
    [instances]
  );

  const outgoing = useMemo(
    () =>
      instances
        .filter(
          ci =>
            (ci.status === 'incomplete' ||
              ci.status === 'upcoming' ||
              ci.status === 'awaiting_approval') &&
            chores.find(c => c.id === ci.choreId)?.scheduleType === 'on_request'
        )
        .sort((a, b) => `${a.dueDate}T${a.dueTime}`.localeCompare(`${b.dueDate}T${b.dueTime}`)),
    [instances, chores]
  );

  const profileName = (id: string) => profiles.find(p => p.id === id)?.name ?? 'User';
  const choreName = (id: string) => chores.find(c => c.id === id)?.name ?? 'Chore';
  const choreIcon = (id: string) => chores.find(c => c.id === id)?.icon ?? null;

  const confirmCancel = (instanceId: string, who: string, what: string) =>
    setPendingCancel({ instanceId, who, what });

  const confirmDecline = (instanceId: string, who: string, what: string) =>
    setPendingDecline({ instanceId, who, what });

  const handleCancelConfirm = () => {
    if (pendingCancel) cancelInstance(pendingCancel.instanceId);
    setPendingCancel(null);
  };

  const handleDeclineConfirm = () => {
    if (pendingDecline) declineKidRequest(pendingDecline.instanceId, '');
    setPendingDecline(null);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero
        title="Requests"
        onBack={() => router.back()}
        trailing={
          <>
            <Pressable
              onPress={() => router.push('/(admin)/chores/create?scheduleType=on_request' as Href)}
              hitSlop={8}
              accessibilityLabel="Add on-request chore"
              accessibilityRole="button"
              style={styles.trailingButton}
            >
              <Ionicons name="add-circle" size={26} color={Colors.primary} />
            </Pressable>
          </>
        }
      />

      {/* Tabs */}
      <View style={styles.tabs}>
        <SegmentedToggle<TabKey>
          options={[
            { value: 'chores', label: 'Chores' },
            { value: 'requests', label: `Requests (${incoming.length + outgoing.length})` },
          ]}
          value={tab}
          onChange={setTab}
        />
      </View>

      {tab === 'chores' ? (
        <>
          <View style={styles.searchRow}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search on-request chores"
            />
          </View>
          <ScrollView
            contentContainerStyle={styles.listContent}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          >
            {onRequestChores.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="hand-left-outline" size={48} color={Colors.textTertiary} />
                <Text variant="body" color={Colors.textSecondary}>
                  No on-request chores yet
                </Text>
                <Text variant="caption" color={Colors.textTertiary}>
                  Tap + above to create one
                </Text>
              </View>
            ) : (
              onRequestChores.map(c => {
                const upcoming = nextUpcomingFor(c.id);
                const countdown = upcoming
                  ? formatCountdown(upcoming.dueDate, upcoming.dueTime)
                  : null;
                return (
                  <View key={c.id} style={styles.choreRow}>
                    {c.icon ? (
                      <EmojiIcon
                        emoji={c.icon}
                        size="sm"
                        containerBg={Colors.surfaceSecondary}
                        containerRadius="md"
                      />
                    ) : null}
                    <View style={styles.choreText}>
                      <Text variant="body" weight="semiBold">
                        {c.name}
                      </Text>
                      {countdown ? (
                        <Text
                          variant="caption"
                          color={countdown.overdue ? Colors.error : Colors.textSecondary}
                        >
                          {countdown.label}
                          {upcoming ? ` · ${profileName(upcoming.assignedTo)}` : ''}
                        </Text>
                      ) : (
                        <Text variant="caption" color={Colors.textSecondary}>
                          No active requests
                        </Text>
                      )}
                    </View>
                    <Button
                      title="Request"
                      variant="primary"
                      onPress={() =>
                        router.push({
                          pathname: '/(admin)/requests/[choreId]/new',
                          params: { choreId: c.id },
                        } as unknown as Href)
                      }
                    />
                  </View>
                );
              })
            )}
          </ScrollView>
        </>
      ) : (
        <ScrollView
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          <Pressable
            onPress={() => setIncomingOpen(v => !v)}
            style={styles.groupHeader}
            accessibilityRole="button"
            accessibilityState={{ expanded: incomingOpen }}
          >
            <Ionicons
              name={incomingOpen ? 'chevron-down' : 'chevron-forward'}
              size={18}
              color={Colors.textSecondary}
            />
            <Text variant="bodySmall" weight="semiBold" color={Colors.textSecondary}>
              Incoming — from kids ({incoming.length})
            </Text>
          </Pressable>
          {incomingOpen && incoming.length === 0 ? (
            <Text variant="caption" color={Colors.textTertiary} style={styles.emptyGroup}>
              No incoming requests.
            </Text>
          ) : null}
          {incomingOpen &&
            incoming.map(ci => {
              const who = profileName(ci.assignedTo);
              const what = choreName(ci.choreId);
              const icon = choreIcon(ci.choreId);
              return (
                <View key={ci.id} style={styles.instanceCard}>
                  <View style={styles.instanceRow}>
                    {icon ? (
                      <EmojiIcon
                        emoji={icon}
                        size="sm"
                        containerBg={Colors.surfaceSecondary}
                        containerRadius="md"
                      />
                    ) : null}
                    <View style={styles.instanceInfo}>
                      <Text variant="body" weight="semiBold">
                        {what}
                      </Text>
                      <Text variant="caption" color={Colors.textSecondary}>
                        {who} wants to do this chore
                      </Text>
                    </View>
                    <Pressable
                      style={[styles.iconBtn, { backgroundColor: Colors.success }]}
                      onPress={() =>
                        router.push({
                          pathname: '/(admin)/requests/accept/[instanceId]',
                          params: { instanceId: ci.id },
                        } as unknown as Href)
                      }
                      accessibilityLabel="Accept"
                      accessibilityRole="button"
                    >
                      <Ionicons name="checkmark" size={18} color={Colors.white} />
                    </Pressable>
                    <Pressable
                      style={[styles.iconBtn, { backgroundColor: Colors.warning }]}
                      onPress={() => confirmDecline(ci.id, who, what)}
                      accessibilityLabel="Decline"
                      accessibilityRole="button"
                    >
                      <Ionicons name="close" size={18} color={Colors.white} />
                    </Pressable>
                  </View>
                </View>
              );
            })}

          <Pressable
            onPress={() => setOutgoingOpen(v => !v)}
            style={[styles.groupHeader, styles.outgoingHeaderSpacing]}
            accessibilityRole="button"
            accessibilityState={{ expanded: outgoingOpen }}
          >
            <Ionicons
              name={outgoingOpen ? 'chevron-down' : 'chevron-forward'}
              size={18}
              color={Colors.textSecondary}
            />
            <Text variant="bodySmall" weight="semiBold" color={Colors.textSecondary}>
              Outgoing — your assignments ({outgoing.length})
            </Text>
          </Pressable>
          {outgoingOpen && outgoing.length === 0 ? (
            <Text variant="caption" color={Colors.textTertiary} style={styles.emptyGroup}>
              No active assignments.
            </Text>
          ) : null}
          {outgoingOpen &&
            outgoing.map(ci => {
              const who = profileName(ci.assignedTo);
              const what = choreName(ci.choreId);
              const icon = choreIcon(ci.choreId);
              const countdown = formatCountdown(ci.dueDate, ci.dueTime);
              return (
                <View key={ci.id} style={styles.instanceCard}>
                  <View style={styles.instanceRow}>
                    {icon ? (
                      <EmojiIcon
                        emoji={icon}
                        size="sm"
                        containerBg={Colors.surfaceSecondary}
                        containerRadius="md"
                      />
                    ) : null}
                    <View style={styles.instanceInfo}>
                      <Text variant="body" weight="semiBold">
                        {what}
                      </Text>
                      <Text variant="caption" color={Colors.textSecondary}>
                        {who} ·{' '}
                        <Text
                          variant="caption"
                          color={countdown.overdue ? Colors.error : Colors.textSecondary}
                        >
                          {countdown.label}
                        </Text>
                        {ci.perInstanceRewardPoints != null
                          ? ` · ${ci.perInstanceRewardPoints} pts`
                          : ''}
                        {ci.status === 'awaiting_approval' ? ' · awaiting approval' : ''}
                      </Text>
                    </View>
                    <Pressable
                      style={[styles.iconBtn, { backgroundColor: Colors.error }]}
                      onPress={() => confirmCancel(ci.id, who, what)}
                      accessibilityLabel="Cancel"
                      accessibilityRole="button"
                    >
                      <Ionicons name="close" size={18} color={Colors.white} />
                    </Pressable>
                  </View>
                </View>
              );
            })}
        </ScrollView>
      )}

      <View style={styles.footer}>
        <Button
          title="Send Custom Notification"
          variant="primary"
          fullWidth
          onPress={() => router.push('/(admin)/notifications/compose' as Href)}
        />
      </View>
      <ConfirmDialog
        visible={pendingCancel !== null}
        title="Cancel assignment"
        message={
          pendingCancel
            ? `Cancel "${pendingCancel.what}" for ${pendingCancel.who}? They won't be rewarded.`
            : ''
        }
        confirmLabel="Remove"
        cancelLabel="Keep"
        destructive
        onConfirm={handleCancelConfirm}
        onCancel={() => setPendingCancel(null)}
      />
      <ConfirmDialog
        visible={pendingDecline !== null}
        title="Decline request"
        message={
          pendingDecline
            ? `Decline ${pendingDecline.who}'s request to do "${pendingDecline.what}"?`
            : ''
        }
        confirmLabel="Decline"
        cancelLabel="Keep"
        destructive
        onConfirm={handleDeclineConfirm}
        onCancel={() => setPendingDecline(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  trailingButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabs: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  searchRow: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.sm },
  listContent: { padding: Spacing.md, paddingBottom: Spacing.xl, gap: Spacing.sm },
  empty: { alignItems: 'center', paddingTop: Spacing.xl, gap: Spacing.xs },
  emptyGroup: { paddingLeft: Spacing.md },
  choreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    // Large text: the Request button wraps below the name instead of squeezing
    // it to a single letter per line.
    flexWrap: 'wrap',
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    gap: Spacing.sm,
  },
  choreText: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: Layout.minReadableTextWidth,
    minWidth: Layout.minReadableTextWidth,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
  },
  outgoingHeaderSpacing: { marginTop: Spacing.md },
  instanceCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
  },
  instanceRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  instanceInfo: { flex: 1, minWidth: 0 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.circle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: Colors.surface,
  },
});
