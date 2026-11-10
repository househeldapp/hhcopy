import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  View,
  FlatList,
  Pressable,
  ScrollView,
  Image,
  StyleSheet,
  StatusBar,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';
import { Colors, Spacing, BorderRadius, Shadows, Layout } from '../../../src/constants';
import { useChoreStore, useRewardStore, useProfileStore } from '../../../src/stores';
import type { Redemption } from '../../../src/stores/rewardStore';
import {
  Avatar,
  ConfirmDialog,
  PortalSafeModal,
  SearchBar,
  Text,
  Toast,
  EmptyState,
} from '../../../src/components/ui';
import { useKeyboardHeight, useParentCatchUpPrompt } from '../../../src/hooks';
import { TextInput } from '../../../src/components/ui/TextInput';
import { RewardVisual } from '../../../src/components/rewards/RewardVisual';
import { CachedImage } from '../../../src/components/ui/CachedImage';
import { ProofPhotoViewer } from '../../../src/components/approvals/ProofPhotoViewer';
import { CheckmarkAnimation } from '../../../src/components/subscription/CheckmarkAnimation';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import { isAwaitingApproval, isAwaitingDelivery } from '../../../src/utils/redemptionGroups';
import {
  formatLongDateTime,
  formatScheduledDateTime,
  formatScheduledIso,
} from '../../../src/utils/formatScheduledDateTime';

// Time the approve-ceremony checkmark stays mounted before the popup
// dismisses. CheckmarkAnimation runs ~450ms of spring + fade; 700ms gives
// the user a beat to register the success before the modal slides away.
const APPROVE_CHECKMARK_MS = 700;
// ★ XP engine: the APPROVER_XP_BONUS constant and every optimistic
// `updateXp` mirror on this screen are GONE.
//
// Three mirrors were removed, not two. The two approver ones (+5 XP for
// review) went because the backend bonus was retired: parents now level on
// their own assigned chores through the same proportional formula as kids,
// and a flat per-approval award scaled with household volume — the exact
// unfairness proportional levelling exists to remove.
//
// The third mirrored the ASSIGNEE's XP by their chore's reward points. That
// one was a lie for a different reason: XP is no longer paid per completion
// at all, so it showed a bar advancing on XP the server never granted.
//
// Approving still shows a toast. It has no XP behind it and no optimistic
// write — a "+5 XP" string over a no-op would be worse than removing it.
type Tab = 'chores' | 'rewards';

// Bryson QA2 C1 #3/#4: the rejection/denial boxes are multiline, so iOS
// gives them no Return "Done" key. Each lives in its own (mutually
// exclusive) popup, so a per-popup accessory id avoids the RN ≥0.76
// shared-id regression (facebook/react-native#47865).

const EFFORT_LABELS: Record<number, string> = { 1: 'Easy', 2: 'Medium', 3: 'Hard' };

const formatTime = (iso: string | null) => {
  if (!iso) return '';
  try {
    return format(parseISO(iso), 'h:mm a');
  } catch {
    return '';
  }
};

// Perf #7 (surgical): the rewards-tab row, extracted ONLY so it can be
// React.memo'd behind the FlatList — the old ScrollView + .map() with an
// inline render fn re-rendered every row on each search keystroke. Props
// are primitives + the stable rd object, so a row re-renders only when its
// redemption (or its reward's art) actually changes. Broader list
// componentization is the deferred post-launch pass.
interface RedemptionRowProps {
  redemption: Redemption;
  profileName: string;
  rewardImageUrl: string | null;
  rewardIcon: string | null;
  onPress: (rd: Redemption) => void;
}

const RedemptionRow = React.memo(function RedemptionRow({
  redemption: rd,
  profileName,
  rewardImageUrl,
  rewardIcon,
  onPress,
}: RedemptionRowProps) {
  // Approved rows live in "Awaiting Delivery": scheduled ones show their
  // due date, non-scheduled ones are deliverable now. Pending rows show the
  // purchase time.
  const isAwaitingDeliveryRow = rd.status === 'approved';
  return (
    <Pressable style={styles.listRow} onPress={() => onPress(rd)}>
      <View style={styles.listRowIcon}>
        {/* QA-7 hotfix-2: show the reward's custom image in the row too
            (was a generic gift / emoji only) — consistent with the lists,
            detail, and approval popup. */}
        <RewardVisual
          imageUrl={rewardImageUrl ?? undefined}
          icon={rd.rewardIcon || rewardIcon}
          size={36}
          containerBg={Colors.surfaceSecondary}
        />
      </View>
      <View style={styles.listRowInfo}>
        <Text style={styles.listRowTitle} numberOfLines={1}>
          {rd.rewardName}
        </Text>
        <Text style={styles.listRowSub} numberOfLines={1} ellipsizeMode="tail">
          {profileName} {'·'} {rd.pointsSpent} pts {'·'}{' '}
          {isAwaitingDeliveryRow
            ? rd.scheduledDate
              ? // Bryson batch-2 #8: readable long form ("Sat, Jul 4, 2026
                // at 7:00 AM") — same util as rewards history.
                formatLongDateTime(rd.scheduledDate, rd.scheduledTime ?? '')
              : 'Ready now'
            : formatTime(rd.createdAt)}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
    </Pressable>
  );
});

// Rewards-tab FlatList items: section headers interleaved with rows.
type RewardListItem =
  | { kind: 'header'; title: string }
  | { kind: 'redemption'; redemption: Redemption };

export default function ApprovalsScreen() {
  // Sweep S-35 (Android): under edge-to-edge the KeyboardAvoidingView below
  // is a no-op, so the keyboard covered the reject/deny reason AND its submit
  // button. Lift the sheets by the keyboard's own height (iOS keeps KAV).
  const keyboardHeight = useKeyboardHeight();
  const androidKeyboardInset = Platform.OS === 'android' ? keyboardHeight : 0;
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<Tab>('chores');
  // Decision 5: client-side search over the active tab's pending lists.
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMessage, setToastMessage] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  // QA-9 #5a/#5b: proof-photo viewer state. Opened in-place over the chore
  // popup (not a separate modal), so the chore detail stays mounted.
  const [viewerOpen, setViewerOpen] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  // Per-URL loading state for chore-proof photos. Backend mints fresh
  // signed URLs on every read (per-second X-Amz-Date), so the URL-keyed
  // <Image> cache misses on each Approvals remount and the user sees a
  // blank gray box during the ~3-5s download. This overlays a spinner.
  const [imageLoading, setImageLoading] = useState<Record<string, boolean>>({});
  // Tracks chore-instance + redemption IDs whose mutation is in flight.
  // Rapid-tapping the approve/reject buttons was previously queuing
  // multiple racing requests; the row's buttons now disable until the
  // mutation settles. Set<string> matches the standardized pattern used
  // by (admin)/allowance/distribute.tsx + (app)/chores/[id].tsx.
  const [inFlight, setInFlight] = useState<Set<string>>(new Set());

  // Chore detail popup state
  const [selectedChore, setSelectedChore] = useState<(typeof choreInstances)[0] | null>(null);
  const [choreRejectMode, setChoreRejectMode] = useState(false);
  const [choreRejectFeedback, setChoreRejectFeedback] = useState('');

  // Reward detail popup state
  const [selectedReward, setSelectedReward] = useState<(typeof redemptions)[0] | null>(null);
  const [rewardDenyMode, setRewardDenyMode] = useState(false);
  const [denyFeedback, setDenyFeedback] = useState('');
  // Bryson QA-B #1: two-stage "Mark Delivered" confirmation for scheduled
  // (approved) redemptions — inline like deny mode, NOT a nested modal
  // (modal-in-modal misbehaves on iOS; see PortalSafeModal notes).
  const [deliverConfirmMode, setDeliverConfirmMode] = useState(false);

  const choreInstances = useChoreStore(s => s.choreInstances);
  const approveChore = useChoreStore(s => s.approveChore);
  const bulkApproveChores = useChoreStore(s => s.bulkApproveChores);
  const rejectChore = useChoreStore(s => s.rejectChore);
  const acceptKidRequest = useChoreStore(s => s.acceptKidRequest);
  const declineKidRequest = useChoreStore(s => s.declineKidRequest);
  const loadChoresFromApi = useChoreStore(s => s.loadFromApi);
  const redemptions = useRewardStore(s => s.redemptions);
  const approveRedemption = useRewardStore(s => s.approveRedemption);
  const denyRedemption = useRewardStore(s => s.denyRedemption);
  const markRedemptionDelivered = useRewardStore(s => s.markRedemptionDelivered);
  const loadRewardsFromApi = useRewardStore(s => s.loadFromApi);
  const rewards = useRewardStore(s => s.rewards);
  const checkLimit = useRewardStore(s => s.checkLimit);
  const profiles = useProfileStore(s => s.profiles);
  const activeProfile = useProfileStore(s => s.activeProfile);
  const [showApproveCheckmark, setShowApproveCheckmark] = useState(false);
  // Catch-up revision (Bryson #2, parent popup): after an approval lands,
  // offer to catch up EARLIER still-open siblings of the same (chore, kid).
  const { maybePrompt: maybePromptCatchUp, dialogProps: catchUpDialogProps } =
    useParentCatchUpPrompt();

  useEffect(() => {
    // Phase 3 hotfix 11 (Bug 2): refetch chores on every mount, not just
    // when the store is empty. Custom chores created earlier in the
    // session can carry a stale `icon` field (resolved to null at
    // mapApiInstanceToInstance time) and the 📋 fallback would mask
    // them; force-reload makes sure approvers see the real emoji.
    loadChoresFromApi();
    if (redemptions.length === 0) loadRewardsFromApi();
    // Profiles come from login/checkStoredAuth — never mock-backfill here,
    // or profile IDs won't match real backend UUIDs → "Unknown" names.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pendingChores = useMemo(
    () =>
      choreInstances.filter(
        ci => ci.status === 'awaiting_approval' || ci.status === 'pending_request'
      ),
    [choreInstances]
  );

  const pendingRedemptions = useMemo(() => redemptions.filter(isAwaitingApproval), [redemptions]);

  // Reward Delivery re-arch (decision 1): "Awaiting Delivery" = every
  // approved-but-undelivered reward (widened from the old scheduled-only
  // group). Scheduled ones render as dated entries; non-scheduled approved
  // ones render "ready now". They stay here until a parent marks them
  // delivered (status → 'fulfilled'). Non-approval rewards never appear —
  // they're auto-fulfilled at purchase.
  const awaitingDeliveryRedemptions = useMemo(
    () => redemptions.filter(isAwaitingDelivery),
    [redemptions]
  );

  // Decision 5: filter the rendered lists by name. Tab counts stay on the
  // unfiltered totals (a search shouldn't change the pending badge).
  const query = searchQuery.trim().toLowerCase();
  const filteredPendingChores = query
    ? pendingChores.filter(ci => ci.choreName.toLowerCase().includes(query))
    : pendingChores;

  // CATCHUP-BATCH Part 3: awaiting siblings of the same (chore, kid) render
  // as one group with an "Approve all N" action. pending_request rows never
  // batch (different action — accept, not approve) and stay singles. Group
  // order follows first appearance so the list order is undisturbed.
  const pendingChoreGroups = (() => {
    const map = new Map<string, typeof filteredPendingChores>();
    for (const ci of filteredPendingChores) {
      const key =
        ci.status === 'awaiting_approval' ? `${ci.choreId}:${ci.assignedTo}` : `single:${ci.id}`;
      const existing = map.get(key);
      if (existing) existing.push(ci);
      else map.set(key, [ci]);
    }
    return Array.from(map.values());
  })();
  // Perf #7: memoized so the FlatList items (and each row's rd reference)
  // stay identity-stable across unrelated re-renders — that identity is
  // what lets RedemptionRow's memo skip untouched rows on each keystroke.
  const filteredPendingRedemptions = useMemo(
    () =>
      query
        ? pendingRedemptions.filter(r => r.rewardName.toLowerCase().includes(query))
        : pendingRedemptions,
    [pendingRedemptions, query]
  );
  const filteredAwaitingDelivery = useMemo(
    () =>
      query
        ? awaitingDeliveryRedemptions.filter(r => r.rewardName.toLowerCase().includes(query))
        : awaitingDeliveryRedemptions,
    [awaitingDeliveryRedemptions, query]
  );

  // Bryson QA-B #1 section headers, flattened into one list: pending
  // requests first, then approved-but-undelivered ("Awaiting Delivery").
  const rewardListItems = useMemo<RewardListItem[]>(() => {
    const items: RewardListItem[] = [];
    if (filteredPendingRedemptions.length > 0) {
      items.push({ kind: 'header', title: 'Awaiting Approval' });
      for (const rd of filteredPendingRedemptions)
        items.push({ kind: 'redemption', redemption: rd });
    }
    if (filteredAwaitingDelivery.length > 0) {
      items.push({ kind: 'header', title: 'Awaiting Delivery' });
      for (const rd of filteredAwaitingDelivery) items.push({ kind: 'redemption', redemption: rd });
    }
    return items;
  }, [filteredPendingRedemptions, filteredAwaitingDelivery]);

  const getProfile = (profileId: string) => profiles.find(p => p.id === profileId);

  const showToast = (message: string) => {
    setToastMessage(message);
    setToastVisible(true);
  };

  const markInFlight = useCallback((id: string) => {
    setInFlight(prev => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const clearInFlight = useCallback((id: string) => {
    setInFlight(prev => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  // Returns whether the approve/accept actually LANDED. The caller needs
  // this: the errors here are swallowed (apiErrorAlert reports and moves on),
  // and a void return let the popup play its success ceremony over a failed
  // approve — see handleChoreApproveFromPopup. Both silent early-returns are
  // failures too, not no-ops.
  const handleApproveChore = useCallback(
    async (instanceId: string): Promise<boolean> => {
      const instance = choreInstances.find(ci => ci.id === instanceId);
      if (!instance) return false;
      if (inFlight.has(instanceId)) return false;
      markInFlight(instanceId);
      try {
        if (instance.status === 'pending_request') {
          await acceptKidRequest(instanceId, null);
          showToast('Request accepted');
        } else {
          await approveChore(instanceId);
          showToast('Chore approved');
        }
        return true;
      } catch (err) {
        apiErrorAlert(err, 'Could not approve');
        return false;
      } finally {
        clearInFlight(instanceId);
      }
    },
    [
      choreInstances,
      approveChore,
      acceptKidRequest,
      activeProfile,
      inFlight,
      markInFlight,
      clearInFlight,
    ]
  );

  // CATCHUP-BATCH Part 3: approve a whole (chore, kid) group in one call.
  // Server-side the batch is partial-failure tolerant (per-instance
  // savepoints); on any failure we toast the split and force a refetch so
  // the surviving rows reflect reality. Approver XP is +5 ONCE per batch —
  const handleApproveAll = useCallback(
    async (group: (typeof choreInstances)[0][]) => {
      const ids = group.map(ci => ci.id);
      if (ids.some(id => inFlight.has(id))) return;
      ids.forEach(markInFlight);
      try {
        const result = await bulkApproveChores(ids);
        if (result.failed > 0) {
          showToast(`${result.approved} approved — ${result.failed} could not be approved`);
          await loadChoresFromApi();
        } else {
          showToast(`${result.approved} chores approved`);
        }
        // Catch-up revision (Bryson #2): the awaiting group is now approved,
        // but EARLIER incomplete siblings (never submitted) may remain —
        // offer to catch those up. Anchor on the group's latest-due member
        // so every open sibling before it is picked up.
        if (result.approved > 0) {
          const latest = group.reduce((a, b) => (a.dueDate >= b.dueDate ? a : b));
          maybePromptCatchUp(latest);
        }
      } catch (err) {
        apiErrorAlert(err, 'Could not approve all');
        // ★ Re-sync on a THROWN error too, not only on a response that
        // reports failures. The refetch above needs a response to read
        // `result.failed` from, so it never ran in the one case that most
        // needs it: the server committed the batch and we lost the reply (an
        // H12 at Heroku's 30s router returns 503 with the approvals already
        // durable). Those rows then sat in the list still marked awaiting,
        // and the next tap hit the server's stale-entry guard — exactly the
        // shape #700 fixed one handler over, on the single-approve path.
        //
        // Safe when the batch genuinely failed: the refetch just restores the
        // same awaiting rows. Errors are still reported either way — this
        // only corrects what the list shows.
        await loadChoresFromApi();
      } finally {
        ids.forEach(clearInFlight);
      }
    },
    [
      bulkApproveChores,
      activeProfile,
      loadChoresFromApi,
      maybePromptCatchUp,
      inFlight,
      markInFlight,
      clearInFlight,
    ]
  );

  const handleApproveRedemption = useCallback(
    async (redemptionId: string) => {
      if (inFlight.has(redemptionId)) return;
      markInFlight(redemptionId);
      try {
        await approveRedemption(redemptionId);
        showToast('Reward approved!');
      } catch (err) {
        apiErrorAlert(err, 'Could not approve reward');
      } finally {
        clearInFlight(redemptionId);
      }
    },
    [approveRedemption, inFlight, markInFlight, clearInFlight]
  );

  const getChecklistProgress = (ci: (typeof choreInstances)[0]) => {
    if (!ci.checklist || ci.checklist.length === 0) return null;
    const total = ci.checklist.length;
    const completed = ci.checklistCompleted
      ? Object.values(ci.checklistCompleted).filter(Boolean).length
      : 0;
    return { completed, total };
  };

  const renderEffortDots = (level: number) => (
    <View style={styles.effortRow}>
      {[1, 2, 3].map(i => (
        <View key={i} style={[styles.effortDot, i <= level && styles.effortDotActive]} />
      ))}
    </View>
  );

  const handleChoreApproveFromPopup = async () => {
    if (!selectedChore) return;
    const approvedId = selectedChore.id;
    const landed = await handleApproveChore(approvedId);
    // A failed approve must NOT get the success ceremony. The store is only
    // updated from the mutation RESPONSE (choreStore.approveChore), so when
    // the request errors the row keeps its awaiting status — and the old
    // unconditional checkmark below then reported success for an action that
    // hadn't happened. Worse, the error toast is unreachable while this popup
    // is up: apiErrorAlert fires the ROOT GlobalToast and iOS draws it behind
    // the native modal window (same reason SetupRewardEditor carries a local
    // toast). So the parent saw a green tick and a row that never left.
    //
    // Close and re-sync instead, mirroring handleApproveAll's
    // `if (result.failed > 0) await loadChoresFromApi()`: if the server did
    // commit and we merely lost the response, the refetch retires the row, so
    // the next tap can't hit the server's status guard on a stale entry. If it
    // genuinely failed, the row stays and is honestly still awaiting approval.
    if (!landed) {
      closeChorePopup();
      await loadChoresFromApi();
      return;
    }
    // Approve-ceremony: play the checkmark over the popup for
    // APPROVE_CHECKMARK_MS, then dismiss. Keeps the popup mounted while
    // the animation plays so it has a surface to render on.
    setShowApproveCheckmark(true);
    setTimeout(() => {
      setShowApproveCheckmark(false);
      setSelectedChore(null);
      setChoreRejectMode(false);
      setChoreRejectFeedback('');
      // Catch-up revision (Bryson #2): offer to catch up EARLIER open
      // siblings — only after the chore popup has closed (never a nested
      // modal), and only if the approve actually landed (handleApproveChore
      // swallows its errors, so the store status is the success signal;
      // this also skips the pending_request accept path).
      const approved = useChoreStore.getState().choreInstances.find(ci => ci.id === approvedId);
      if (approved?.status === 'approved') {
        maybePromptCatchUp(approved);
      }
    }, APPROVE_CHECKMARK_MS);
  };

  const handleChoreRejectFromPopup = async () => {
    if (!selectedChore) return;
    const id = selectedChore.id;
    if (inFlight.has(id)) return;
    markInFlight(id);
    try {
      if (selectedChore.status === 'pending_request') {
        await declineKidRequest(id, choreRejectFeedback);
        showToast('Request declined');
      } else {
        await rejectChore(id, choreRejectFeedback);
        showToast('Chore rejected');
      }
      setSelectedChore(null);
      setChoreRejectMode(false);
      setChoreRejectFeedback('');
    } catch (err) {
      apiErrorAlert(err, 'Could not reject');
    } finally {
      clearInFlight(id);
    }
  };

  const closeChorePopup = () => {
    setSelectedChore(null);
    setChoreRejectMode(false);
    setChoreRejectFeedback('');
  };

  // Bryson QA-B #1: shared row for both reward groups (RedemptionRow at
  // module scope, memo'd — Perf #7). Stable press handler so the memo holds.
  const handleRedemptionPress = useCallback((rd: Redemption) => {
    setSelectedReward(rd);
    setRewardDenyMode(false);
    setDenyFeedback('');
    setDeliverConfirmMode(false);
  }, []);

  const rewardKeyExtractor = useCallback(
    (item: RewardListItem) =>
      item.kind === 'header' ? `header:${item.title}` : item.redemption.id,
    []
  );

  const renderRewardItem = useCallback(
    ({ item }: { item: RewardListItem }) => {
      if (item.kind === 'header') {
        return <Text style={styles.groupHeader}>{item.title}</Text>;
      }
      const rd = item.redemption;
      const profile = profiles.find(p => p.id === rd.profileId);
      const rwd = rewards.find(r => r.id === rd.rewardId);
      return (
        <RedemptionRow
          redemption={rd}
          profileName={profile?.name ?? 'Unknown'}
          rewardImageUrl={rwd?.imageUrl ?? null}
          rewardIcon={rwd?.icon ?? null}
          onPress={handleRedemptionPress}
        />
      );
    },
    [profiles, rewards, handleRedemptionPress]
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle} maxFontSizeMultiplier={Layout.headerTitleMaxFontScale}>
          Approvals
        </Text>
        {/* AdminLockButton removed in Phase 3 hotfix 9 Item 6/9 sweep. */}
        <View style={styles.headerSpacer} />
      </View>

      {/* Segmented control */}
      <View style={styles.segmentedControl}>
        {(['chores', 'rewards'] as Tab[]).map(tab => {
          const count =
            tab === 'chores'
              ? pendingChores.length
              : pendingRedemptions.length + awaitingDeliveryRedemptions.length;
          const isActive = activeTab === tab;
          return (
            <Pressable
              key={tab}
              style={[styles.segment, isActive && styles.segmentActive]}
              onPress={() => setActiveTab(tab)}
            >
              <Text style={[styles.segmentText, isActive && styles.segmentTextActive]}>
                {tab === 'chores' ? 'Chores' : 'Rewards'} ({count})
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Decision 5: search over the active tab's pending lists (by name). */}
      <SearchBar
        value={searchQuery}
        onChangeText={setSearchQuery}
        placeholder={activeTab === 'chores' ? 'Search chores…' : 'Search rewards…'}
        containerStyle={styles.searchContainer}
        inputStyle={styles.searchInput}
        autoCapitalize="none"
        autoCorrect={false}
      />

      {/* Perf #7: the rewards tab is a FlatList with memo'd rows (headers
          flattened as items); the grouped chores tab keeps its ScrollView —
          only one renders at a time, so scroll behavior is unchanged. */}
      {activeTab === 'chores' ? (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {filteredPendingChores.length === 0 ? (
            <EmptyState
              icon="checkmark-circle-outline"
              title={query ? 'No matches' : 'No pending chores'}
              message={query ? 'Try a different search.' : 'All chores have been reviewed'}
            />
          ) : (
            // CATCHUP-BATCH Part 3: awaiting siblings of the same (chore,
            // kid) render inside one group card with an "Approve all N"
            // header; singles render exactly as before.
            pendingChoreGroups.map(group => {
              const rows = group.map(ci => {
                const profile = getProfile(ci.assignedTo);
                return (
                  <Pressable
                    key={ci.id}
                    style={styles.listRow}
                    onPress={() => {
                      setSelectedChore(ci);
                      setChoreRejectMode(false);
                    }}
                  >
                    <View style={styles.listRowIcon}>
                      {/* Phase 3 hotfix 11 (Bug 2): emoji fallback matches
                          home + ChoreCard pattern. The previous Ionicons
                          checkbox-outline made any null-icon chore look
                          broken vs the 📋 clipboard glyph the rest of the
                          app shows. */}
                      <Text style={styles.listRowEmoji}>{ci.icon || '📋'}</Text>
                    </View>
                    <View style={styles.listRowInfo}>
                      <Text style={styles.listRowTitle} numberOfLines={1}>
                        {ci.choreName}
                      </Text>
                      <Text style={styles.listRowSub} numberOfLines={1} ellipsizeMode="tail">
                        {profile?.name ?? 'Unknown'} · {formatTime(ci.completedAt)}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
                  </Pressable>
                );
              });
              if (group.length < 2) return rows;
              const first = group[0];
              const groupBusy = group.some(ci => inFlight.has(ci.id));
              return (
                <View
                  key={`group:${first.choreId}:${first.assignedTo}`}
                  style={styles.approveAllGroup}
                >
                  <View style={styles.approveAllHeader}>
                    <Text style={styles.approveAllTitle} numberOfLines={1}>
                      {group.length} × {first.choreName}
                    </Text>
                    <Pressable
                      style={[styles.approveAllButton, groupBusy && styles.actionButtonDisabled]}
                      disabled={groupBusy}
                      onPress={() => handleApproveAll(group)}
                      accessibilityRole="button"
                      accessibilityLabel={`Approve all ${group.length} ${first.choreName}`}
                    >
                      <Ionicons name="checkmark-done" size={14} color={Colors.white} />
                      <Text style={styles.approveAllButtonText}>Approve all {group.length}</Text>
                    </Pressable>
                  </View>
                  {rows}
                </View>
              );
            })
          )}
        </ScrollView>
      ) : (
        // Rewards tab: a Delivery History link (decision 4) sits above the
        // two live groups — pending requests, then approved-but-undelivered
        // ("Awaiting Delivery"), which persist until a parent marks them
        // delivered. Headers are flattened into the FlatList data; the link
        // and empty state keep their old positions via ListHeaderComponent /
        // ListEmptyComponent.
        <FlatList
          data={rewardListItems}
          keyExtractor={rewardKeyExtractor}
          renderItem={renderRewardItem}
          contentContainerStyle={styles.scrollContent}
          ListHeaderComponent={
            <Pressable
              style={styles.historyLink}
              onPress={() => router.push('/(admin)/rewards/delivery-history' as Href)}
              accessibilityRole="button"
              accessibilityLabel="Delivery history"
            >
              <Ionicons name="cube-outline" size={18} color={Colors.primary} />
              <Text style={styles.historyLinkText}>Delivery History</Text>
              <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
            </Pressable>
          }
          ListEmptyComponent={
            <EmptyState
              icon="gift-outline"
              title={query ? 'No matches' : 'No pending rewards'}
              message={query ? 'Try a different search.' : 'All redemptions have been reviewed'}
            />
          }
        />
      )}

      {/* Chore Detail Popup */}
      {selectedChore &&
        (() => {
          const ci = selectedChore;
          const profile = getProfile(ci.assignedTo);
          const checklistProgress = getChecklistProgress(ci);
          const dollarValue = (ci.rewardPoints * 0.1).toFixed(2);
          return (
            <PortalSafeModal visible onRequestClose={closeChorePopup} animationType="slide">
              <KeyboardAvoidingView
                style={[styles.popupOverlay, { paddingBottom: androidKeyboardInset }]}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
              >
                <View style={styles.popupContainer}>
                  {/* Popup header */}
                  <View style={styles.popupHeader}>
                    <Text style={styles.popupTitle} numberOfLines={1}>
                      {ci.choreName}
                    </Text>
                    <Pressable onPress={closeChorePopup} style={styles.popupCloseBtn}>
                      <Ionicons name="close" size={22} color={Colors.textSecondary} />
                    </Pressable>
                  </View>

                  <ScrollView
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                  >
                    {/* Large emoji — Phase 3 hotfix 11 (Bug 2): same
                        📋 fallback as the row above. */}
                    <View style={styles.popupEmojiWrapper}>
                      <Text style={styles.popupEmoji}>{ci.icon || '📋'}</Text>
                    </View>

                    {/* Detail rows */}
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Completed by</Text>
                      <View style={styles.detailValueRow}>
                        <Avatar
                          name={profile?.name ?? '?'}
                          size="xs"
                          backgroundColor={profile?.avatarColor ?? undefined}
                        />
                        <Text style={styles.detailValue}>{profile?.name ?? 'Unknown'}</Text>
                      </View>
                    </View>

                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Submitted</Text>
                      <Text style={styles.detailValue}>{formatTime(ci.completedAt)}</Text>
                    </View>

                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Due</Text>
                      <Text style={styles.detailValue}>
                        {formatScheduledDateTime(ci.dueDate, ci.dueTime)}
                      </Text>
                    </View>

                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Effort</Text>
                      <View style={styles.detailValueRow}>
                        {renderEffortDots(ci.effortLevel)}
                        <Text style={styles.detailValue}>{EFFORT_LABELS[ci.effortLevel]}</Text>
                      </View>
                    </View>

                    <View style={[styles.detailRow, styles.detailRowLast]}>
                      <Text style={styles.detailLabel}>Reward Points</Text>
                      <Text style={styles.detailValue}>
                        {ci.rewardPoints} pts (${dollarValue})
                      </Text>
                    </View>

                    {/* Checklist progress */}
                    {checklistProgress && (
                      <View style={styles.popupChecklistRow}>
                        <Ionicons
                          name={
                            checklistProgress.completed === checklistProgress.total
                              ? 'checkmark-circle'
                              : 'warning-outline'
                          }
                          size={16}
                          color={
                            checklistProgress.completed === checklistProgress.total
                              ? Colors.success
                              : Colors.warning
                          }
                        />
                        <Text style={styles.popupChecklistText}>
                          {checklistProgress.completed}/{checklistProgress.total} items completed
                        </Text>
                      </View>
                    )}

                    {/* Photo thumbnails */}
                    {ci.photos && ci.photos.length > 0 && (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        style={styles.photoRow}
                      >
                        {ci.photos.map((uri, idx) => (
                          <Pressable
                            key={idx}
                            onPress={() => {
                              // QA-9 #5a: keep the chore popup open; the viewer
                              // overlays it (closing it returns to the detail).
                              setPhotoIndex(idx);
                              setViewerOpen(true);
                            }}
                          >
                            <View style={styles.photoThumbContainer}>
                              {/* Sprint B 1.0.5: expo-image disk cache (guarded)
                                  so the per-read signed-URL churn stops forcing
                                  a re-download on every remount. Falls back to
                                  RN Image on the 1.0.4 binary. */}
                              <CachedImage
                                source={{ uri }}
                                style={styles.photoThumb}
                                onLoadStart={() =>
                                  setImageLoading(prev => ({ ...prev, [uri]: true }))
                                }
                                onLoadEnd={() =>
                                  setImageLoading(prev => ({ ...prev, [uri]: false }))
                                }
                              />
                              {imageLoading[uri] && (
                                <View
                                  style={styles.photoLoadingOverlay}
                                  testID={`photo-thumb-loading-${idx}`}
                                >
                                  <ActivityIndicator size="small" color={Colors.primary} />
                                </View>
                              )}
                            </View>
                          </Pressable>
                        ))}
                      </ScrollView>
                    )}

                    {/* XP info */}
                    <View style={styles.popupXpRow}>
                      <Ionicons name="star" size={16} color={Colors.secondary} />
                      {/* `rewardPoints` is the chore's reward POINTS, not XP.
                          Labelled "XP" it only looked right while the two
                          were numerically identical. */}
                      <Text style={styles.popupXpText}>+{ci.rewardPoints} pts on approval</Text>
                    </View>

                    {/* Action buttons */}
                    {choreRejectMode ? (
                      <View style={styles.rejectModeContainer}>
                        <TextInput
                          label=""
                          value={choreRejectFeedback}
                          onChangeText={setChoreRejectFeedback}
                          placeholder="Reason for rejection (optional)..."
                          multiline
                        />
                        <Pressable
                          style={[
                            styles.submitRejectionButton,
                            inFlight.has(selectedChore.id) && styles.actionButtonDisabled,
                          ]}
                          disabled={inFlight.has(selectedChore.id)}
                          onPress={handleChoreRejectFromPopup}
                        >
                          <Text style={styles.actionButtonText}>Submit Rejection</Text>
                        </Pressable>
                        <Pressable
                          style={styles.cancelLink}
                          onPress={() => setChoreRejectMode(false)}
                        >
                          <Text style={styles.cancelLinkText}>Cancel</Text>
                        </Pressable>
                      </View>
                    ) : (
                      <View style={styles.popupActions}>
                        <Pressable
                          style={[
                            styles.rejectButton,
                            inFlight.has(selectedChore.id) && styles.actionButtonDisabled,
                          ]}
                          disabled={inFlight.has(selectedChore.id)}
                          onPress={() => setChoreRejectMode(true)}
                        >
                          <Text style={styles.actionButtonText}>Reject</Text>
                        </Pressable>
                        <Pressable
                          style={[
                            styles.approveButton,
                            inFlight.has(selectedChore.id) && styles.actionButtonDisabled,
                          ]}
                          disabled={inFlight.has(selectedChore.id)}
                          onPress={handleChoreApproveFromPopup}
                        >
                          <Text style={styles.actionButtonText}>Approve</Text>
                        </Pressable>
                      </View>
                    )}
                  </ScrollView>
                  {showApproveCheckmark && (
                    <View
                      style={styles.approveCheckmarkOverlay}
                      pointerEvents="none"
                      // Decorative, so it stays out of the a11y tree — but the
                      // "no ceremony on a failed approve" test needs something
                      // to assert the ABSENCE of, and an absent testID would
                      // make that assertion vacuous either way.
                      testID="approve-checkmark"
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                    >
                      <CheckmarkAnimation />
                    </View>
                  )}
                </View>
              </KeyboardAvoidingView>
              {/* QA-9 #5a/#5b: proof-photo viewer overlays the popup (inside
                  this modal) so the chore detail is never closed; multi-photo
                  prev/next. */}
              {viewerOpen && (
                <ProofPhotoViewer
                  photos={ci.photos ?? []}
                  initialIndex={photoIndex}
                  onClose={() => setViewerOpen(false)}
                />
              )}
            </PortalSafeModal>
          );
        })()}

      {/* Reward Detail Popup */}
      {selectedReward &&
        (() => {
          const rd = selectedReward;
          const profile = getProfile(rd.profileId);
          const reward = rewards.find(r => r.id === rd.rewardId);
          const limitInfo = reward ? checkLimit(reward.id, rd.profileId) : null;
          const dollarValue = (rd.pointsSpent * 0.1).toFixed(2);

          const closeRewardPopup = () => {
            setSelectedReward(null);
            setRewardDenyMode(false);
            setDenyFeedback('');
            setDeliverConfirmMode(false);
          };

          const handleRewardApprove = async () => {
            await handleApproveRedemption(rd.id);
            closeRewardPopup();
          };

          // Bryson QA-B #1: mark a scheduled (approved) redemption
          // delivered. Tracking only — no points move; the redemption
          // simply leaves the Scheduled group.
          const handleRewardMarkDelivered = async () => {
            if (inFlight.has(rd.id)) return;
            markInFlight(rd.id);
            try {
              await markRedemptionDelivered(rd.id);
              closeRewardPopup();
              showToast('Reward marked delivered');
            } catch (err) {
              apiErrorAlert(err, 'Could not mark delivered');
            } finally {
              clearInFlight(rd.id);
            }
          };

          const handleRewardDenySubmit = async () => {
            if (inFlight.has(rd.id)) return;
            markInFlight(rd.id);
            try {
              await denyRedemption(rd.id, denyFeedback);
              closeRewardPopup();
              showToast('Reward denied. Points refunded.');
            } catch (err) {
              apiErrorAlert(err, 'Could not deny reward');
            } finally {
              clearInFlight(rd.id);
            }
          };

          return (
            <PortalSafeModal visible onRequestClose={closeRewardPopup} animationType="slide">
              <KeyboardAvoidingView
                style={[styles.popupOverlay, { paddingBottom: androidKeyboardInset }]}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
              >
                <View style={styles.popupContainer}>
                  {/* Popup header */}
                  <View style={styles.popupHeader}>
                    <Text style={styles.popupTitle} numberOfLines={1}>
                      {rd.rewardName}
                    </Text>
                    <Pressable onPress={closeRewardPopup} style={styles.popupCloseBtn}>
                      <Ionicons name="close" size={22} color={Colors.textSecondary} />
                    </Pressable>
                  </View>

                  <ScrollView
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                  >
                    {/* Large image / emoji / icon (QA-7 PR-C: show the
                        uploaded reward image when present) */}
                    <View style={styles.popupEmojiWrapper}>
                      {reward?.imageUrl ? (
                        <Image
                          source={{ uri: reward.imageUrl }}
                          style={styles.popupRewardImage}
                          resizeMode="cover"
                          accessibilityIgnoresInvertColors
                        />
                      ) : rd.rewardIcon || reward?.icon ? (
                        <Text style={styles.popupEmoji}>{rd.rewardIcon || reward?.icon}</Text>
                      ) : (
                        <Ionicons name="gift" size={48} color={Colors.primary} />
                      )}
                    </View>

                    {/* Detail rows */}
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Redeemed by</Text>
                      <View style={styles.detailValueRow}>
                        <Avatar
                          name={profile?.name ?? '?'}
                          size="xs"
                          backgroundColor={profile?.avatarColor ?? undefined}
                        />
                        <Text style={styles.detailValue}>{profile?.name ?? 'Unknown'}</Text>
                      </View>
                    </View>

                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Cost</Text>
                      <Text style={styles.detailValue}>
                        {rd.pointsSpent} pts (${dollarValue})
                      </Text>
                    </View>

                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Purchase Date</Text>
                      <Text style={styles.detailValue}>{formatScheduledIso(rd.createdAt)}</Text>
                    </View>

                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Scheduled For</Text>
                      <Text style={styles.detailValue}>
                        {rd.scheduledDate
                          ? formatLongDateTime(rd.scheduledDate, rd.scheduledTime ?? '')
                          : 'Immediate'}
                      </Text>
                    </View>

                    {limitInfo && (
                      <View style={[styles.detailRow, styles.detailRowLast]}>
                        <Text style={styles.detailLabel}>Limit</Text>
                        <Text style={styles.detailValue}>{limitInfo.message}</Text>
                      </View>
                    )}
                    {!limitInfo && <View style={styles.detailRowLast} />}

                    {/* Bryson QA-B #2: optional note the kid attached when
                        redeeming — full-width block, not a detail row, so
                        longer notes wrap. */}
                    {rd.kidComment ? (
                      <View style={styles.kidCommentBox}>
                        <Text style={styles.kidCommentLabel}>
                          Note from {profile?.name ?? 'kid'}
                        </Text>
                        <Text style={styles.kidCommentText}>{rd.kidComment}</Text>
                      </View>
                    ) : null}

                    {/* Action buttons. Bryson QA-B #1: approved (scheduled)
                        redemptions get a Mark Delivered action with an
                        inline confirm step; pending ones keep Deny/Approve. */}
                    {rd.status === 'approved' ? (
                      deliverConfirmMode ? (
                        <View style={styles.rejectModeContainer}>
                          <Text style={styles.deliverConfirmText}>
                            Mark this reward as delivered to {profile?.name ?? 'this member'}? It
                            will leave the Scheduled list.
                          </Text>
                          <Pressable
                            style={[
                              styles.deliverConfirmButton,
                              inFlight.has(rd.id) && styles.actionButtonDisabled,
                            ]}
                            disabled={inFlight.has(rd.id)}
                            onPress={handleRewardMarkDelivered}
                          >
                            <Text style={styles.actionButtonText}>Confirm Delivered</Text>
                          </Pressable>
                          <Pressable
                            style={styles.cancelLink}
                            onPress={() => setDeliverConfirmMode(false)}
                          >
                            <Text style={styles.cancelLinkText}>Cancel</Text>
                          </Pressable>
                        </View>
                      ) : (
                        <View style={styles.popupActions}>
                          <Pressable
                            style={[
                              styles.approveButton,
                              inFlight.has(rd.id) && styles.actionButtonDisabled,
                            ]}
                            disabled={inFlight.has(rd.id)}
                            onPress={() => setDeliverConfirmMode(true)}
                            accessibilityRole="button"
                            accessibilityLabel="Mark reward delivered"
                          >
                            <Text style={styles.actionButtonText}>Mark Delivered</Text>
                          </Pressable>
                        </View>
                      )
                    ) : rewardDenyMode ? (
                      <View style={styles.rejectModeContainer}>
                        <TextInput
                          label=""
                          value={denyFeedback}
                          onChangeText={setDenyFeedback}
                          placeholder="Reason for denial (optional)..."
                          multiline
                        />
                        <Pressable
                          style={[
                            styles.submitRejectionButton,
                            inFlight.has(rd.id) && styles.actionButtonDisabled,
                          ]}
                          disabled={inFlight.has(rd.id)}
                          onPress={handleRewardDenySubmit}
                        >
                          <Text style={styles.actionButtonText}>Submit Denial</Text>
                        </Pressable>
                        <Pressable
                          style={styles.cancelLink}
                          onPress={() => setRewardDenyMode(false)}
                        >
                          <Text style={styles.cancelLinkText}>Cancel</Text>
                        </Pressable>
                      </View>
                    ) : (
                      <View style={styles.popupActions}>
                        <Pressable
                          style={[
                            styles.rejectButton,
                            inFlight.has(rd.id) && styles.actionButtonDisabled,
                          ]}
                          disabled={inFlight.has(rd.id)}
                          onPress={() => setRewardDenyMode(true)}
                        >
                          <Text style={styles.actionButtonText}>Deny</Text>
                        </Pressable>
                        <Pressable
                          style={[
                            styles.approveButton,
                            inFlight.has(rd.id) && styles.actionButtonDisabled,
                          ]}
                          disabled={inFlight.has(rd.id)}
                          onPress={handleRewardApprove}
                        >
                          <Text style={styles.actionButtonText}>Approve</Text>
                        </Pressable>
                      </View>
                    )}
                  </ScrollView>
                </View>
              </KeyboardAvoidingView>
            </PortalSafeModal>
          );
        })()}

      {/* QA-9 #5: the full-screen proof-photo viewer moved INSIDE the chore
          popup modal (ProofPhotoViewer overlay) so the chore detail isn't
          closed and multi-photo nav works. The old root-level modal is gone. */}

      {/* Catch-up revision (Bryson #2): screen-root confirm — offers to
          bulk-complete EARLIER open siblings after an approval. Rendered as
          a sibling of the detail popups, never nested inside them. */}
      <ConfirmDialog {...catchUpDialogProps} />

      <Toast
        message={toastMessage}
        type="success"
        visible={toastVisible}
        onHide={() => setToastVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Mirrors backButton width so the header title stays centered after
  // the AdminLockButton removal (Phase 3 hotfix 9 Item 6).
  headerSpacer: {
    width: 44,
    height: 44,
  },
  headerTitle: {
    fontSize: 24,
    lineHeight: 32,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
  },
  segmentedControl: {
    flexDirection: 'row',
    marginHorizontal: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.full,
    padding: 4,
    gap: 4,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: BorderRadius.full,
    minHeight: 44,
  },
  segmentActive: {
    backgroundColor: Colors.primary,
  },
  segmentText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.white,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  // Bryson QA-B #1: section headers for the two reward groups.
  groupHeader: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  historyLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.sm,
    ...Shadows.sm,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginHorizontal: Spacing.md,
    marginTop: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    // minHeight: grows with large text instead of clipping the placeholder.
    minHeight: 44,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textPrimary,
    paddingVertical: 0,
  },
  historyLinkText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.primary,
  },

  // List rows (chore tab)
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    ...Shadows.sm,
  },
  listRowIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.xs,
  },
  listRowEmoji: {
    fontSize: 22,
    // iOS emoji glyphs need lineHeight ≈ 1.2× fontSize to avoid the top/
    // bottom of the glyph being clipped by the line box (same fix the
    // shared EmojiIcon component applies — see src/components/ui/EmojiIcon.tsx).
    lineHeight: 27,
    textAlign: 'center',
  },
  listRowInfo: {
    flex: 1,
    marginRight: Spacing.xs,
  },
  listRowTitle: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
  },
  listRowSub: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textSecondary,
    marginTop: 2,
    // Phase 3 hotfix 9 Item 8 (tentative): allow the text to shrink
    // inside the listRowInfo flex parent. numberOfLines={1} +
    // ellipsizeMode="tail" are set on the Text components themselves
    // — this rule just ensures flexbox lets the text yield space to
    // sibling content. If smoke still shows overflow we'll get a
    // screenshot and dig deeper.
    flexShrink: 1,
  },

  // CATCHUP-BATCH Part 3: (chore, kid) group with "Approve all N".
  approveAllGroup: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.md,
    padding: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  approveAllHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    paddingBottom: Spacing.xs,
  },
  approveAllTitle: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textSecondary,
  },
  approveAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.success,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.sm,
    minHeight: 32,
  },
  approveAllButtonText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.white,
  },

  // Rewards tab — keep existing card styles
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    ...Shadows.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  cardAssignee: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textSecondary,
  },
  cardTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  cardMetaText: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textSecondary,
  },
  cardPoints: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.secondary,
  },
  checklistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: Spacing.xs,
  },
  checklistText: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textSecondary,
  },
  photoRow: {
    flexDirection: 'row',
    marginBottom: Spacing.sm,
  },
  photoThumbContainer: {
    width: 56,
    height: 56,
    marginRight: Spacing.xs,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    overflow: 'hidden',
    position: 'relative',
  },
  photoThumb: {
    width: 56,
    height: 56,
    borderRadius: BorderRadius.sm,
  },
  photoLoadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardActionsWrapper: {
    position: 'relative',
    marginTop: Spacing.md,
  },
  cardActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  effortRow: {
    flexDirection: 'row',
    gap: 3,
  },
  effortDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.border,
  },
  effortDotActive: {
    backgroundColor: Colors.secondary,
  },
  modalActions: {
    marginTop: Spacing.md,
  },

  // Photo full-screen modal
  // (QA-9 #5: the full-screen photo-modal styles moved into ProofPhotoViewer.)

  // Chore detail popup
  popupOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  popupContainer: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: BorderRadius.lg,
    borderTopRightRadius: BorderRadius.lg,
    maxHeight: '85%',
    padding: Spacing.md,
  },
  approveCheckmarkOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(255,255,255,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    borderTopLeftRadius: BorderRadius.lg,
    borderTopRightRadius: BorderRadius.lg,
  },
  popupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  popupTitle: {
    fontSize: 20,
    lineHeight: 28,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
    flex: 1,
    marginRight: Spacing.xs,
  },
  popupCloseBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  popupEmojiWrapper: {
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  popupEmoji: {
    fontSize: 48,
    lineHeight: 58,
    textAlign: 'center',
  },
  popupRewardImage: {
    width: 96,
    height: 96,
    borderRadius: BorderRadius.md,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // Large text / narrow phones: the value wraps below its label instead of
    // running off the right edge.
    flexWrap: 'wrap',
    columnGap: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  detailRowLast: {
    borderBottomWidth: 0,
    marginBottom: Spacing.sm,
  },
  detailLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textSecondary,
  },
  detailValue: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textPrimary,
  },
  detailValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  popupChecklistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  popupChecklistText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textSecondary,
  },
  popupXpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: Spacing.xs,
    marginBottom: Spacing.md,
  },
  popupXpText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.secondary,
  },
  popupActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  rejectButton: {
    flex: 1,
    height: 48,
    backgroundColor: Colors.error,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  approveButton: {
    flex: 1,
    height: 48,
    backgroundColor: Colors.success,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonDisabled: {
    opacity: 0.5,
  },
  actionButtonText: {
    fontSize: 16,
    lineHeight: 20,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.white,
  },
  rejectModeContainer: {
    marginBottom: Spacing.sm,
  },
  // Bryson QA-B #2: kid note block on the approval card.
  kidCommentBox: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.sm,
    gap: 4,
  },
  kidCommentLabel: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  kidCommentText: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textPrimary,
  },
  // Bryson QA-B #1: inline mark-delivered confirmation.
  deliverConfirmText: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textPrimary,
  },
  deliverConfirmButton: {
    height: 48,
    backgroundColor: Colors.success,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.sm,
  },
  submitRejectionButton: {
    height: 48,
    backgroundColor: Colors.error,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.sm,
  },
  cancelLink: {
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    marginTop: 4,
  },
  cancelLinkText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textSecondary,
  },
});
