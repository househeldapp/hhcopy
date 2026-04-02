import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  Image,
  Animated,
  Modal as RNModal,
  StyleSheet,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useChoreStore, useRewardStore, useProfileStore } from '../../../src/stores';
import { Avatar, Button, Modal, Toast, EmptyState } from '../../../src/components/ui';
import { TextInput } from '../../../src/components/ui/TextInput';

type Tab = 'chores' | 'rewards';

// Floating XP animation component
const FloatingXP: React.FC<{ points: number; onDone: () => void }> = ({ points, onDone }) => {
  const opacity = useRef(new Animated.Value(1)).current;
  const translateY = useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: 1200,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: -60,
        duration: 1200,
        useNativeDriver: true,
      }),
    ]).start(() => onDone());
  }, []);

  return (
    <Animated.Text style={[styles.floatingXp, { opacity, transform: [{ translateY }] }]}>
      +{points} XP
    </Animated.Text>
  );
};

export default function ApprovalsScreen() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<Tab>('chores');
  const [rejectModalVisible, setRejectModalVisible] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<{ id: string; type: Tab } | null>(null);
  const [rejectFeedback, setRejectFeedback] = useState('');
  const [toastMessage, setToastMessage] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  const [floatingXp, setFloatingXp] = useState<{ id: string; points: number } | null>(null);
  const [photoModalUri, setPhotoModalUri] = useState<string | null>(null);

  const choreInstances = useChoreStore(s => s.choreInstances);
  const approveChore = useChoreStore(s => s.approveChore);
  const rejectChore = useChoreStore(s => s.rejectChore);
  const loadChores = useChoreStore(s => s.loadMockData);
  const redemptions = useRewardStore(s => s.redemptions);
  const approveRedemption = useRewardStore(s => s.approveRedemption);
  const denyRedemption = useRewardStore(s => s.denyRedemption);
  const loadRewards = useRewardStore(s => s.loadMockData);
  const profiles = useProfileStore(s => s.profiles);
  const updateXp = useProfileStore(s => s.updateXp);
  const loadProfiles = useProfileStore(s => s.loadMockData);

  useEffect(() => {
    if (choreInstances.length === 0) loadChores();
    if (redemptions.length === 0) loadRewards();
    if (profiles.length === 0) loadProfiles();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pendingChores = useMemo(
    () => choreInstances.filter(ci => ci.status === 'awaiting_approval'),
    [choreInstances]
  );

  const pendingRedemptions = useMemo(
    () => redemptions.filter(r => r.status === 'pending'),
    [redemptions]
  );

  const getProfile = (profileId: string) => profiles.find(p => p.id === profileId);

  const showToast = (message: string) => {
    setToastMessage(message);
    setToastVisible(true);
  };

  const handleApproveChore = useCallback(
    (instanceId: string) => {
      const instance = choreInstances.find(ci => ci.id === instanceId);
      if (instance) {
        setFloatingXp({ id: instanceId, points: instance.rewardPoints });
        approveChore(instanceId);
        updateXp(instance.assignedTo, instance.rewardPoints);
      }
      showToast('Chore approved! +5 XP for review');
    },
    [choreInstances, approveChore, updateXp]
  );

  const handleApproveRedemption = (redemptionId: string) => {
    approveRedemption(redemptionId);
    showToast('Reward approved!');
  };

  const handleOpenReject = (id: string, type: Tab) => {
    setRejectTarget({ id, type });
    setRejectFeedback('');
    setRejectModalVisible(true);
  };

  const handleConfirmReject = () => {
    if (!rejectTarget) return;
    if (rejectTarget.type === 'chores') {
      rejectChore(rejectTarget.id, rejectFeedback);
    } else {
      denyRedemption(rejectTarget.id, rejectFeedback);
    }
    setRejectModalVisible(false);
    const wasReward = rejectTarget.type === 'rewards';
    setRejectTarget(null);
    showToast(wasReward ? 'Reward denied. Points refunded.' : 'Chore rejected. +5 XP for review');
  };

  const formatTime = (iso: string | null) => {
    if (!iso) return '';
    try {
      return format(parseISO(iso), 'h:mm a');
    } catch {
      return '';
    }
  };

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

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Approvals</Text>
        <View style={styles.backButton} />
      </View>

      {/* Segmented control */}
      <View style={styles.segmentedControl}>
        {(['chores', 'rewards'] as Tab[]).map(tab => {
          const count = tab === 'chores' ? pendingChores.length : pendingRedemptions.length;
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

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {activeTab === 'chores' ? (
          pendingChores.length === 0 ? (
            <EmptyState
              icon="checkmark-circle-outline"
              title="No pending chores"
              message="All chores have been reviewed"
            />
          ) : (
            pendingChores.map(ci => {
              const profile = getProfile(ci.assignedTo);
              const checklistProgress = getChecklistProgress(ci);
              return (
                <View key={ci.id} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <Avatar
                      name={profile?.name ?? '?'}
                      size="sm"
                      backgroundColor={profile?.avatarColor ?? undefined}
                    />
                    <Text style={styles.cardAssignee}>{profile?.name ?? 'Unknown'}</Text>
                  </View>
                  <Text style={styles.cardTitle}>{ci.choreName}</Text>
                  <View style={styles.cardMeta}>
                    <Text style={styles.cardMetaText}>Completed {formatTime(ci.completedAt)}</Text>
                    {renderEffortDots(ci.effortLevel)}
                    <Text style={styles.cardPoints}>+{ci.rewardPoints} pts</Text>
                  </View>

                  {/* Checklist progress */}
                  {checklistProgress && (
                    <View style={styles.checklistRow}>
                      <Ionicons name="list" size={14} color={Colors.textSecondary} />
                      <Text style={styles.checklistText}>
                        Checklist: {checklistProgress.completed}/{checklistProgress.total}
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
                        <Pressable key={idx} onPress={() => setPhotoModalUri(uri)}>
                          <Image source={{ uri }} style={styles.photoThumb} />
                        </Pressable>
                      ))}
                    </ScrollView>
                  )}

                  <View style={styles.cardActionsWrapper}>
                    <View style={styles.cardActions}>
                      <Button
                        title="Approve"
                        onPress={() => handleApproveChore(ci.id)}
                        variant="primary"
                      />
                      <Button
                        title="Reject"
                        onPress={() => handleOpenReject(ci.id, 'chores')}
                        variant="secondary"
                      />
                    </View>
                    {floatingXp && floatingXp.id === ci.id && (
                      <FloatingXP points={floatingXp.points} onDone={() => setFloatingXp(null)} />
                    )}
                  </View>
                </View>
              );
            })
          )
        ) : pendingRedemptions.length === 0 ? (
          <EmptyState
            icon="gift-outline"
            title="No pending rewards"
            message="All redemptions have been reviewed"
          />
        ) : (
          pendingRedemptions.map(rd => {
            const profile = getProfile(rd.profileId);
            return (
              <View key={rd.id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <Avatar
                    name={profile?.name ?? '?'}
                    size="sm"
                    backgroundColor={profile?.avatarColor ?? undefined}
                  />
                  <Text style={styles.cardAssignee}>{profile?.name ?? 'Unknown'}</Text>
                </View>
                <Text style={styles.cardTitle}>{rd.rewardName}</Text>
                <Text style={styles.cardPoints}>{rd.pointsSpent} pts spent</Text>
                <View style={styles.cardActionsWrapper}>
                  <View style={styles.cardActions}>
                    <Button
                      title="Approve"
                      onPress={() => handleApproveRedemption(rd.id)}
                      variant="primary"
                    />
                    <Button
                      title="Reject"
                      onPress={() => handleOpenReject(rd.id, 'rewards')}
                      variant="secondary"
                    />
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Photo Full-Screen Modal */}
      <RNModal
        visible={photoModalUri !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPhotoModalUri(null)}
      >
        <View style={styles.photoOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPhotoModalUri(null)} />
          <Pressable style={styles.photoCloseButton} onPress={() => setPhotoModalUri(null)}>
            <View style={styles.photoCloseCircle}>
              <Ionicons name="close" size={24} color={Colors.white} />
            </View>
          </Pressable>
          {photoModalUri && (
            <Image source={{ uri: photoModalUri }} style={styles.photoFull} resizeMode="contain" />
          )}
        </View>
      </RNModal>

      {/* Reject Modal */}
      <Modal
        visible={rejectModalVisible}
        onClose={() => setRejectModalVisible(false)}
        title="Rejection Feedback"
      >
        <TextInput
          label="Reason (optional)"
          value={rejectFeedback}
          onChangeText={setRejectFeedback}
          placeholder="Why was this rejected?"
          multiline
        />
        <View style={styles.modalActions}>
          <Button
            title="Confirm Reject"
            onPress={handleConfirmReject}
            variant="primary"
            fullWidth
          />
        </View>
      </Modal>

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
  headerTitle: {
    ...Typography.h2,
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
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    fontFamily: Typography.fontFamily.semiBold,
  },
  segmentTextActive: {
    color: Colors.white,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
  },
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
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    fontFamily: Typography.fontFamily.medium,
  },
  cardTitle: {
    ...Typography.h4,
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
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  cardPoints: {
    ...Typography.bodySmall,
    color: Colors.secondary,
    fontFamily: Typography.fontFamily.semiBold,
  },
  checklistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: Spacing.xs,
  },
  checklistText: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  photoRow: {
    flexDirection: 'row',
    marginBottom: Spacing.sm,
  },
  photoThumb: {
    width: 56,
    height: 56,
    borderRadius: BorderRadius.sm,
    marginRight: Spacing.xs,
    backgroundColor: Colors.surfaceSecondary,
  },
  cardActionsWrapper: {
    position: 'relative',
    marginTop: Spacing.md,
  },
  cardActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  floatingXp: {
    position: 'absolute',
    top: -20,
    right: 0,
    ...Typography.h4,
    color: Colors.success,
    fontFamily: Typography.fontFamily.bold,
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
  photoOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.9)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoCloseButton: {
    position: 'absolute',
    top: 60,
    right: Spacing.md,
    zIndex: 10,
  },
  photoCloseCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoFull: {
    width: '90%',
    height: '70%',
  },
});
