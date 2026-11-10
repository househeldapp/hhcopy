import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { Colors, Layout, Spacing, BorderRadius } from '../../../src/constants';
import axios from 'axios';
import { TextInput, Text, ScreenHero } from '../../../src/components/ui';
import { useChoreStore, useProfileStore, useToastStore } from '../../../src/stores';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import type { ChoreInstance } from '../../../src/types';

const ACTIVE_STATUSES: ChoreInstance['status'][] = [
  'incomplete',
  'upcoming',
  'awaiting_approval',
  'pending_request',
];

// QA-2 #11+14: tri-state CTA for each row in the request screen.
//   - 'request'  → no active instance for this user on this chore
//   - 'cancel'   → user-initiated pending request (self-cancelable)
//   - 'due_now'  → admin-assigned active instance (NOT self-cancelable;
//                  tap opens the existing instance detail)
export type RowCtaState = 'request' | 'cancel' | 'due_now';

export function ctaStateFor(instance: ChoreInstance | undefined): RowCtaState {
  if (!instance) return 'request';
  return instance.status === 'pending_request' ? 'cancel' : 'due_now';
}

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
  const selfCancelInstance = useChoreStore(s => s.selfCancelInstance);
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

  const activeInstanceFor = (choreId: string): ChoreInstance | undefined =>
    choreInstances.find(
      ci =>
        ci.choreId === choreId &&
        ci.assignedTo === activeProfile?.id &&
        ACTIVE_STATUSES.includes(ci.status)
    );

  const nextDueFor = (choreId: string): ChoreInstance | undefined => {
    return choreInstances
      .filter(ci => ci.choreId === choreId && ACTIVE_STATUSES.includes(ci.status))
      .sort((a, b) => `${a.dueDate}T${a.dueTime}`.localeCompare(`${b.dueDate}T${b.dueTime}`))[0];
  };

  const handleRequest = async (choreId: string) => {
    if (!activeProfile) return;
    setBusyId(choreId);
    try {
      await kidRequestChore(choreId, activeProfile.id);
    } catch (err) {
      apiErrorAlert(err, 'Could not request chore');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (instanceId: string) => {
    if (!activeProfile) return;
    setBusyId(instanceId);
    try {
      await selfCancelInstance(instanceId, activeProfile.id);
    } catch (err) {
      // QA Wave 3 Phase 1b #13: surface specific friendly messages for the
      // two expected rejection paths (assigned_to mismatch → 403, wrong
      // status → 400). Unknown failures fall through to apiErrorAlert which
      // extracts the backend detail with its generic title.
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      if (status === 403) {
        useToastStore.getState().show('You can only cancel your own requests', 'error');
      } else if (status === 400) {
        useToastStore.getState().show('This request can no longer be cancelled', 'error');
      } else if (status === 404) {
        // Stale local state — instance was already deleted server-side
        // (e.g. parent accepted/declined, or another device cancelled).
        // Quietly evict from the local store so the row stops showing as
        // "Cancel" and switches back to "Request".
        useChoreStore.setState(state => ({
          choreInstances: state.choreInstances.filter(ci => ci.id !== instanceId),
        }));
        useToastStore.getState().show('Request already removed', 'info');
      } else {
        apiErrorAlert(err, 'Could not cancel chore');
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero title="Request a Chore" backFallback={'/(app)/chores' as Href} />

      <Text variant="caption" color={Colors.textSecondary} style={styles.intro}>
        Tap Request to ask a parent if you can do a chore. They&apos;ll approve or decline.
      </Text>

      <View style={styles.searchRow}>
        <TextInput value={query} onChangeText={setQuery} placeholder="Search chores" />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {onRequestChores.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="hand-left-outline" size={48} color={Colors.textTertiary} />
            <Text variant="body" color={Colors.textSecondary}>
              No chores available to request
            </Text>
          </View>
        ) : (
          onRequestChores.map(c => {
            const mine = activeInstanceFor(c.id);
            const upcoming = nextDueFor(c.id);
            const busy = busyId === c.id || (mine && busyId === mine.id);
            const countdown = upcoming ? formatCountdown(upcoming.dueDate, upcoming.dueTime) : null;
            return (
              <View key={c.id} style={styles.row}>
                {c.icon ? <Text style={styles.icon}>{c.icon}</Text> : null}
                <View style={styles.rowText}>
                  <Text variant="body" weight="semiBold">
                    {c.name}
                  </Text>
                  {countdown ? (
                    <Text
                      variant="caption"
                      color={countdown.overdue ? Colors.error : Colors.textSecondary}
                    >
                      {countdown.label}
                    </Text>
                  ) : c.description ? (
                    <Text variant="caption" color={Colors.textSecondary} numberOfLines={1}>
                      {c.description}
                    </Text>
                  ) : (
                    <Text variant="caption" color={Colors.textSecondary}>
                      No active requests
                    </Text>
                  )}
                </View>
                {(() => {
                  // QA-2 #11+14: three CTAs, not two. The prior "any active
                  // instance → Cancel" path showed Cancel on instances the
                  // backend correctly rejects (anything other than
                  // pending_request returns 400 from self-cancel), which
                  // confused users. Now: pending_request stays cancellable;
                  // active admin assignments show "Due Now" and route the
                  // tap to the instance detail.
                  const cta = ctaStateFor(mine);
                  if (cta === 'cancel' && mine) {
                    return (
                      <Pressable
                        style={[styles.cta, styles.ctaCancel, busy && styles.ctaDisabled]}
                        onPress={() => handleCancel(mine.id)}
                        disabled={busy}
                        accessibilityRole="button"
                        accessibilityLabel="Cancel request"
                        hitSlop={12}
                      >
                        <Text variant="caption" weight="semiBold" color={Colors.white}>
                          {busy ? '…' : 'Cancel'}
                        </Text>
                      </Pressable>
                    );
                  }
                  if (cta === 'due_now' && mine) {
                    return (
                      <Pressable
                        style={[styles.cta, styles.ctaDueNow, busy && styles.ctaDisabled]}
                        onPress={() => router.push(`/(app)/chores/${mine.id}` as Href)}
                        disabled={busy}
                        accessibilityRole="button"
                        accessibilityLabel="Due now — open chore"
                        hitSlop={12}
                      >
                        <Text variant="caption" weight="semiBold" color={Colors.textPrimary}>
                          Due Now
                        </Text>
                      </Pressable>
                    );
                  }
                  return (
                    <Pressable
                      style={[styles.cta, busy && styles.ctaDisabled]}
                      onPress={() => handleRequest(c.id)}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel="Request chore"
                      hitSlop={12}
                    >
                      <Text variant="caption" weight="semiBold" color={Colors.white}>
                        {busy ? '…' : 'Request'}
                      </Text>
                    </Pressable>
                  );
                })()}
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
  intro: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  searchRow: { paddingHorizontal: Spacing.md },
  content: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: Spacing.xl },
  empty: { alignItems: 'center', paddingTop: Spacing.xl, gap: Spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    // Large text / narrow phones: the CTA wraps below the chore name instead of
    // squeezing the name until words break.
    flexWrap: 'wrap',
    gap: Spacing.sm,
    padding: Spacing.md,
    backgroundColor: Colors.white,
    borderRadius: BorderRadius.md,
  },
  // iOS emoji glyphs need lineHeight ≈ 1.2× fontSize to avoid the line
  // box clipping the top/bottom — matches the shared EmojiIcon component
  // pattern and the PR #160 fix on the Approvals screen.
  icon: { fontSize: 28, lineHeight: 34, textAlign: 'center' },
  // minWidth as well as flexBasis: React Native items don't shrink by default,
  // so without a floor the name (the only shrinkable item) collapsed to one
  // letter per line beside the CTA instead of the row wrapping.
  rowText: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: Layout.minReadableTextWidth,
    minWidth: Layout.minReadableTextWidth,
  },
  cta: {
    paddingHorizontal: Spacing.md,
    // Spacing.sm (12) instead of xs (8) lifts the tap height above the
    // iOS 44pt guideline. Pair with hitSlop on the Pressable so the
    // tappable area extends past the visual bounds for finger forgiveness.
    paddingVertical: Spacing.sm,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    minWidth: 76,
    alignItems: 'center',
    // Right-aligned whether it shares the name's line or wraps below it.
    marginLeft: 'auto',
  },
  ctaCancel: { backgroundColor: Colors.error },
  // QA-2 #11+14: amber "Due Now" CTA visually distinct from blue Request
  // (action available) and red Cancel (destructive); the user is being
  // told this chore is already on their plate, not prompted to do
  // anything new.
  ctaDueNow: { backgroundColor: Colors.secondary },
  ctaDisabled: { opacity: 0.6 },
});
