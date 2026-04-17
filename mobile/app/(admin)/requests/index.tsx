// Parent Requests screen — two tabs + sticky footer.
// Tab 1 "Chores": searchable on-request chore library. Tap Request → new
//   assignment form (points + due time + user picker).
// Tab 2 "Requests": combined active-instance list grouped into
//   Incoming (kid-initiated, pending parent acceptance) at top and
//   Outgoing (parent-initiated assignments in flight) below. Each group
//   collapsible.
// Footer: Send custom notification.

import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { Href } from 'expo-router';
import { parseISO, differenceInCalendarDays } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius } from '../../../src/constants';
import { TextInput } from '../../../src/components/ui';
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
  const acceptKidRequest = useChoreStore(s => s.acceptKidRequest);
  const declineKidRequest = useChoreStore(s => s.declineKidRequest);
  const cancelInstance = useChoreStore(s => s.cancelInstance);
  const profiles = useProfileStore(s => s.profiles);

  const [tab, setTab] = useState<TabKey>('chores');
  const [query, setQuery] = useState('');
  const [incomingOpen, setIncomingOpen] = useState(true);
  const [outgoingOpen, setOutgoingOpen] = useState(true);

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
    Alert.alert('Cancel assignment', `Cancel "${what}" for ${who}? They won't be rewarded.`, [
      { text: 'Keep', style: 'cancel' },
      { text: 'Cancel', style: 'destructive', onPress: () => cancelInstance(instanceId) },
    ]);

  const confirmDecline = (instanceId: string, who: string, what: string) =>
    Alert.alert('Decline request', `Decline ${who}'s request to do "${what}"?`, [
      { text: 'Keep', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => declineKidRequest(instanceId, '') },
    ]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.title}>Requests</Text>
        <Pressable
          onPress={() => router.push('/(admin)/chores/create?scheduleType=on_request' as Href)}
          hitSlop={8}
          accessibilityLabel="Add on-request chore"
        >
          <Ionicons name="add-circle" size={26} color={Colors.primary} />
        </Pressable>
      </View>

      {/* Tabs */}
      <View style={styles.tabs}>
        {(
          [
            { key: 'chores', label: 'Chores' },
            { key: 'requests', label: `Requests (${incoming.length + outgoing.length})` },
          ] as const
        ).map(t => (
          <Pressable
            key={t.key}
            onPress={() => setTab(t.key)}
            style={[styles.tab, tab === t.key && styles.tabActive]}
          >
            <Text style={[styles.tabText, tab === t.key && styles.tabTextActive]}>{t.label}</Text>
          </Pressable>
        ))}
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
          <ScrollView contentContainerStyle={styles.listContent}>
            {onRequestChores.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="hand-left-outline" size={48} color={Colors.textTertiary} />
                <Text style={styles.emptyText}>No on-request chores yet</Text>
                <Text style={styles.emptyHint}>Tap + above to create one</Text>
              </View>
            ) : (
              onRequestChores.map(c => {
                const upcoming = nextUpcomingFor(c.id);
                const countdown = upcoming
                  ? formatCountdown(upcoming.dueDate, upcoming.dueTime)
                  : null;
                return (
                  <View key={c.id} style={styles.choreRow}>
                    {c.icon ? <Text style={styles.choreIcon}>{c.icon}</Text> : null}
                    <View style={styles.choreText}>
                      <Text style={styles.choreTitle}>{c.name}</Text>
                      {countdown ? (
                        <Text
                          style={[
                            styles.choreSubtitle,
                            countdown.overdue && { color: Colors.error },
                          ]}
                        >
                          {countdown.label}
                          {upcoming ? ` · ${profileName(upcoming.assignedTo)}` : ''}
                        </Text>
                      ) : (
                        <Text style={styles.choreSubtitle}>No active requests</Text>
                      )}
                    </View>
                    <Pressable
                      style={styles.requestBtn}
                      onPress={() =>
                        router.push({
                          pathname: '/(admin)/requests/[choreId]/new',
                          params: { choreId: c.id },
                        } as unknown as Href)
                      }
                    >
                      <Text style={styles.requestBtnText}>Request</Text>
                    </Pressable>
                  </View>
                );
              })
            )}
          </ScrollView>
        </>
      ) : (
        <ScrollView contentContainerStyle={styles.listContent}>
          <Pressable onPress={() => setIncomingOpen(v => !v)} style={styles.groupHeader}>
            <Ionicons
              name={incomingOpen ? 'chevron-down' : 'chevron-forward'}
              size={18}
              color={Colors.textSecondary}
            />
            <Text style={styles.groupTitle}>Incoming — from kids ({incoming.length})</Text>
          </Pressable>
          {incomingOpen && incoming.length === 0 ? (
            <Text style={styles.emptyGroup}>No incoming requests.</Text>
          ) : null}
          {incomingOpen &&
            incoming.map(ci => {
              const who = profileName(ci.assignedTo);
              const what = choreName(ci.choreId);
              const icon = choreIcon(ci.choreId);
              return (
                <View key={ci.id} style={styles.instanceCard}>
                  <View style={styles.instanceRow}>
                    {icon ? <Text style={styles.instanceIcon}>{icon}</Text> : null}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.instanceTitle}>{what}</Text>
                      <Text style={styles.instanceMeta}>{who} wants to do this chore</Text>
                    </View>
                    <Pressable
                      style={[styles.iconBtn, styles.approveBtn]}
                      onPress={() => acceptKidRequest(ci.id, null)}
                      accessibilityLabel="Accept"
                    >
                      <Ionicons name="checkmark" size={18} color={Colors.white} />
                    </Pressable>
                    <Pressable
                      style={[styles.iconBtn, styles.rejectBtn]}
                      onPress={() => confirmDecline(ci.id, who, what)}
                      accessibilityLabel="Decline"
                    >
                      <Ionicons name="close" size={18} color={Colors.white} />
                    </Pressable>
                  </View>
                </View>
              );
            })}

          <Pressable
            onPress={() => setOutgoingOpen(v => !v)}
            style={[styles.groupHeader, { marginTop: Spacing.md }]}
          >
            <Ionicons
              name={outgoingOpen ? 'chevron-down' : 'chevron-forward'}
              size={18}
              color={Colors.textSecondary}
            />
            <Text style={styles.groupTitle}>
              Outgoing — your assignments ({outgoing.length})
            </Text>
          </Pressable>
          {outgoingOpen && outgoing.length === 0 ? (
            <Text style={styles.emptyGroup}>No active assignments.</Text>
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
                    {icon ? <Text style={styles.instanceIcon}>{icon}</Text> : null}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.instanceTitle}>{what}</Text>
                      <Text style={styles.instanceMeta}>
                        {who} ·{' '}
                        <Text style={countdown.overdue ? { color: Colors.error } : undefined}>
                          {countdown.label}
                        </Text>
                        {ci.perInstanceRewardPoints != null
                          ? ` · ${ci.perInstanceRewardPoints} pts`
                          : ''}
                        {ci.status === 'awaiting_approval' ? ' · awaiting approval' : ''}
                      </Text>
                    </View>
                    <Pressable
                      style={[styles.iconBtn, styles.cancelBtn]}
                      onPress={() => confirmCancel(ci.id, who, what)}
                      accessibilityLabel="Cancel"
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
        <Pressable
          onPress={() => router.push('/(admin)/notifications/compose' as Href)}
          style={({ pressed }) => [styles.footerButton, pressed && styles.footerPressed]}
        >
          <Ionicons name="megaphone" size={18} color={Colors.white} />
          <Text style={styles.footerText}>Send Custom Notification</Text>
        </Pressable>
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
  title: { ...Typography.h3, color: Colors.textPrimary },
  tabs: {
    flexDirection: 'row',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  tab: {
    flex: 1,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    backgroundColor: Colors.surfaceSecondary,
  },
  tabActive: { backgroundColor: Colors.primary },
  tabText: { ...Typography.body, color: Colors.textSecondary, fontWeight: '600' },
  tabTextActive: { color: Colors.white },
  searchRow: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.sm },
  listContent: { padding: Spacing.md, paddingBottom: Spacing.xl, gap: Spacing.sm },
  empty: { alignItems: 'center', paddingTop: Spacing.xl, gap: Spacing.xs },
  emptyText: { ...Typography.body, color: Colors.textSecondary },
  emptyHint: { ...Typography.caption, color: Colors.textTertiary },
  emptyGroup: { ...Typography.caption, color: Colors.textTertiary, paddingLeft: Spacing.md },
  choreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    backgroundColor: Colors.white,
    borderRadius: BorderRadius.md,
    gap: Spacing.sm,
  },
  choreIcon: { fontSize: 28 },
  choreText: { flex: 1 },
  choreTitle: { ...Typography.body, color: Colors.textPrimary, fontWeight: '600' },
  choreSubtitle: { ...Typography.caption, color: Colors.textSecondary },
  requestBtn: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
  },
  requestBtnText: { ...Typography.caption, color: Colors.white, fontWeight: '600' },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
  },
  groupTitle: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  instanceCard: {
    backgroundColor: Colors.white,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
  },
  instanceRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  instanceIcon: { fontSize: 22 },
  instanceTitle: { ...Typography.body, color: Colors.textPrimary, fontWeight: '600' },
  instanceMeta: { ...Typography.caption, color: Colors.textSecondary },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  approveBtn: { backgroundColor: Colors.success },
  rejectBtn: { backgroundColor: Colors.warning },
  cancelBtn: { backgroundColor: Colors.error },
  footer: {
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: Colors.white,
  },
  footerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    backgroundColor: Colors.primary,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  footerPressed: { opacity: 0.85 },
  footerText: { ...Typography.body, color: Colors.white, fontWeight: '600' },
});
