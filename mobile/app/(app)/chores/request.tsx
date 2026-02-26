import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, Alert, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import {
  Card,
  Button,
  Modal,
  EmptyState,
  Badge,
  Toast,
  TextInput,
} from '../../../src/components/ui';
import { EffortDots } from '../../../src/components/chores';
import { useChoreStore, useProfileStore } from '../../../src/stores';
import type { Chore } from '../../../src/types';

// ---------------------------------------------------------------------------
// Request Chore Item
// ---------------------------------------------------------------------------

const RequestChoreItem: React.FC<{
  chore: Chore;
  onRequest: (chore: Chore) => void;
}> = ({ chore, onRequest }) => (
  <Card style={itemStyles.card}>
    <View style={itemStyles.row}>
      <View style={itemStyles.left}>
        <Text style={itemStyles.name} numberOfLines={1}>
          {chore.name}
        </Text>
        {chore.description ? (
          <Text style={itemStyles.description} numberOfLines={2}>
            {chore.description}
          </Text>
        ) : null}
        <View style={itemStyles.metaRow}>
          <EffortDots level={chore.effortLevel} />
          <Badge label={chore.room} variant="neutral" size="sm" />
        </View>
      </View>
      <View style={itemStyles.right}>
        <View style={itemStyles.pointsBadge}>
          <Text style={itemStyles.pointsText}>+{chore.rewardPoints} pts</Text>
        </View>
        <Pressable
          onPress={() => onRequest(chore)}
          style={({ pressed }) => [itemStyles.requestButton, pressed && itemStyles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Request ${chore.name}`}
        >
          <Text style={itemStyles.requestButtonText}>Request</Text>
        </Pressable>
      </View>
    </View>
  </Card>
);

const itemStyles = StyleSheet.create({
  card: {
    marginBottom: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  left: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  name: {
    ...Typography.bodyLarge,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  description: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginBottom: Spacing.xs,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  right: {
    alignItems: 'flex-end',
    gap: Spacing.xs,
  },
  pointsBadge: {
    backgroundColor: `${Colors.secondary}26`,
    borderRadius: BorderRadius.circle,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  pointsText: {
    ...Typography.caption,
    color: Colors.secondary,
    fontFamily: Typography.fontFamily.semiBold,
  },
  requestButton: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    minWidth: 80,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  requestButtonText: {
    ...Typography.buttonSmall,
    color: Colors.white,
  },
  pressed: {
    opacity: 0.7,
  },
});

// ---------------------------------------------------------------------------
// Main Screen
// ---------------------------------------------------------------------------

export default function RequestChoresScreen() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const loadMockData = useChoreStore(s => s.loadMockData);
  const chores = useChoreStore(s => s.chores);
  const getOnRequestChores = useChoreStore(s => s.getOnRequestChores);
  const requestChore = useChoreStore(s => s.requestChore);

  // Custom request modal
  const [customModalVisible, setCustomModalVisible] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customDescription, setCustomDescription] = useState('');

  // Toast
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  useEffect(() => {
    if (chores.length === 0) {
      loadMockData();
    }
  }, [chores.length, loadMockData]);

  const onRequestChores = getOnRequestChores();

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    setToastVisible(true);
  }, []);

  const handleRequest = useCallback(
    (chore: Chore) => {
      Alert.alert(
        'Request Chore',
        `Do you want to request "${chore.name}" for +${chore.rewardPoints} pts?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Request',
            onPress: () => {
              if (activeProfile) {
                requestChore(chore.id, activeProfile.id);
              }
              showToast('Request sent to parents!');
            },
          },
        ]
      );
    },
    [activeProfile, requestChore, showToast]
  );

  const handleCustomSubmit = useCallback(() => {
    if (!customName.trim()) return;
    // Mock custom request — just show a toast
    setCustomModalVisible(false);
    showToast('Custom request sent to parents!');
    setCustomName('');
    setCustomDescription('');
  }, [customName, showToast]);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
          </Pressable>
          <View style={styles.headerText}>
            <Text style={styles.headerTitle}>Request Chores</Text>
            <Text style={styles.headerSubtitle}>Earn extra points by doing bonus tasks!</Text>
          </View>
        </View>

        {/* Available Chores Section */}
        {onRequestChores.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Available Chores</Text>
            {onRequestChores.map(chore => (
              <RequestChoreItem key={chore.id} chore={chore} onRequest={handleRequest} />
            ))}
          </View>
        ) : (
          <View style={styles.emptyWrapper}>
            <EmptyState
              icon="sparkles-outline"
              title="No Bonus Chores"
              message="No bonus chores available right now. Check back later!"
            />
          </View>
        )}

        {/* Custom Request Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Custom Request</Text>
          <Text style={styles.sectionSubtitle}>
            Want to do something not on the list? Request it here!
          </Text>
          <Pressable
            onPress={() => setCustomModalVisible(true)}
            style={({ pressed }) => [styles.dashedButton, pressed && styles.dashedButtonPressed]}
            accessibilityRole="button"
            accessibilityLabel="Make Custom Request"
          >
            <Ionicons name="add-circle-outline" size={22} color={Colors.primary} />
            <Text style={styles.dashedButtonText}>+ Make Custom Request</Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* Custom Request Modal */}
      <Modal
        visible={customModalVisible}
        onClose={() => setCustomModalVisible(false)}
        title="Custom Request"
      >
        <View style={styles.modalContent}>
          <TextInput
            label="Chore Name"
            value={customName}
            onChangeText={setCustomName}
            placeholder="e.g. Mow the lawn"
          />
          <View style={styles.modalSpacer} />
          <TextInput
            label="Description (optional)"
            value={customDescription}
            onChangeText={setCustomDescription}
            placeholder="Add any details..."
          />
          <View style={styles.modalButtonWrap}>
            <Button
              title="Submit Request"
              onPress={handleCustomSubmit}
              variant="primary"
              fullWidth
              disabled={!customName.trim()}
            />
          </View>
        </View>
      </Modal>

      {/* Toast */}
      <Toast
        message={toastMessage}
        type="success"
        visible={toastVisible}
        onHide={() => setToastVisible(false)}
      />
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: Spacing.sm,
    gap: Spacing.sm,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: BorderRadius.circle,
  },
  headerText: {
    flex: 1,
    paddingTop: 2,
  },
  headerTitle: {
    ...Typography.h2,
    color: Colors.textPrimary,
  },
  headerSubtitle: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginTop: 2,
  },

  // Sections
  section: {
    marginTop: Spacing.md,
  },
  sectionTitle: {
    ...Typography.h3,
    color: Colors.textPrimary,
    marginBottom: Spacing.xs,
  },
  sectionSubtitle: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginBottom: Spacing.sm,
  },

  // Empty wrapper
  emptyWrapper: {
    marginTop: Spacing.xl,
    minHeight: 200,
  },

  // Dashed custom request button
  dashedButton: {
    borderWidth: 2,
    borderColor: Colors.primary,
    borderStyle: 'dashed',
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    minHeight: 56,
  },
  dashedButtonPressed: {
    backgroundColor: `${Colors.primary}10`,
  },
  dashedButtonText: {
    ...Typography.buttonSmall,
    color: Colors.primary,
  },

  // Modal content
  modalContent: {
    paddingTop: Spacing.xs,
  },
  modalSpacer: {
    height: Spacing.sm,
  },
  modalButtonWrap: {
    marginTop: Spacing.md,
  },
});
