import { useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useProfileStore, useAllowanceStore, useToastStore } from '../../../src/stores';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import {
  Avatar,
  Button,
  ConfirmDialog,
  PointStepper,
  ScreenHero,
  Text,
  TextInput,
} from '../../../src/components/ui';

type AdjustType = 'add' | 'remove';

export default function ManualPointAdjustment() {
  const router = useRouter();
  const profiles = useProfileStore(s => s.profiles);
  const { adjustPoints } = useAllowanceStore();

  const members = profiles.filter(p => p.role === 'member');

  const [selectedProfileId, setSelectedProfileId] = useState(members[0]?.id ?? '');
  const [adjustType, setAdjustType] = useState<AdjustType>('add');
  const [amount, setAmount] = useState(10);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);

  const selectedProfile = profiles.find(p => p.id === selectedProfileId);
  const currentBalance = selectedProfile?.pointsBalance ?? 0;
  const delta = adjustType === 'add' ? amount : -amount;
  const newBalance = Math.max(0, currentBalance + delta);

  const handleConfirm = () => {
    setConfirmVisible(true);
  };

  const performAdjustment = async () => {
    setConfirmVisible(false);
    setSubmitting(true);
    try {
      await adjustPoints(selectedProfileId, selectedProfile?.name ?? '', delta, reason);
      // Toast survives the back-navigation thanks to GlobalToast
      // being mounted at app root — was previously a showAlert that
      // briefly rendered before the screen unmounted.
      useToastStore
        .getState()
        .show(`Points adjusted — ${selectedProfile?.name} notified`, 'success');
      router.back();
    } catch (err) {
      apiErrorAlert(err, 'Could not adjust points');
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero title="Adjust Points" onBack={() => router.back()} />

      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <Text variant="h4" style={styles.sectionTitleSpacing}>
          Select User
        </Text>
        <View style={styles.userList}>
          {members.map(member => (
            <Pressable
              key={member.id}
              style={[
                styles.userOption,
                selectedProfileId === member.id && styles.userOptionActive,
              ]}
              onPress={() => setSelectedProfileId(member.id)}
              accessibilityRole="button"
            >
              <Avatar
                name={member.name}
                imageUrl={member.avatarUrl}
                size="sm"
                backgroundColor={member.avatarColor ?? undefined}
              />
              <Text
                variant="caption"
                weight={selectedProfileId === member.id ? 'semiBold' : 'regular'}
                color={selectedProfileId === member.id ? Colors.primary : Colors.textSecondary}
                style={styles.userOptionName}
              >
                {member.name}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text variant="h4" style={styles.sectionTitleSpacing}>
          Adjustment Type
        </Text>
        <View style={styles.segmentedControl}>
          <Pressable
            style={[styles.segment, adjustType === 'add' && { backgroundColor: Colors.success }]}
            onPress={() => setAdjustType('add')}
            accessibilityRole="button"
          >
            <Text
              variant="buttonSmall"
              color={adjustType === 'add' ? Colors.white : Colors.textSecondary}
            >
              Add Points
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segment, adjustType === 'remove' && { backgroundColor: Colors.error }]}
            onPress={() => setAdjustType('remove')}
            accessibilityRole="button"
          >
            <Text
              variant="buttonSmall"
              color={adjustType === 'remove' ? Colors.white : Colors.textSecondary}
            >
              Remove Points
            </Text>
          </Pressable>
        </View>

        <Text variant="h4" style={styles.sectionTitleSpacing}>
          Amount
        </Text>
        <PointStepper value={amount} onChange={setAmount} step={10} />

        <TextInput
          label="Reason (optional)"
          value={reason}
          onChangeText={setReason}
          placeholder="Why are you adjusting?"
        />

        <View style={styles.previewCard}>
          <Text variant="bodySmall" color={Colors.textSecondary}>
            {selectedProfile?.name}&apos;s balance:
          </Text>
          <Text variant="h4" style={styles.previewChangeSpacing}>
            {currentBalance} pts → {newBalance} pts
          </Text>
        </View>

        <Button
          title={
            submitting
              ? 'Adjusting…'
              : `${adjustType === 'add' ? 'Add' : 'Remove'} ${amount} Points`
          }
          onPress={handleConfirm}
          // Disable when a household has no members yet — the
          // `selectedProfileId` falls back to '' which would post a
          // 400 with no useful surface for the admin to recover from.
          disabled={submitting || members.length === 0 || !selectedProfileId}
          fullWidth
          variant={adjustType === 'add' ? 'primary' : 'secondary'}
        />
      </ScrollView>
      <ConfirmDialog
        visible={confirmVisible}
        title={`${adjustType === 'add' ? 'Add' : 'Remove'} ${amount} points?`}
        message={`${selectedProfile?.name}'s balance: ${currentBalance} → ${newBalance} pts`}
        confirmLabel="Confirm"
        destructive={adjustType === 'remove'}
        onConfirm={performAdjustment}
        onCancel={() => setConfirmVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  form: { padding: Spacing.md, paddingBottom: Spacing.xl },
  sectionTitleSpacing: {
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
  },
  userList: { flexDirection: 'row', gap: Spacing.xs, flexWrap: 'wrap' },
  userOption: {
    alignItems: 'center',
    padding: Spacing.sm,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surface,
    minWidth: 80,
    ...Shadows.sm,
  },
  userOptionActive: { borderWidth: 2, borderColor: Colors.primary },
  userOptionName: { marginTop: 4 },
  segmentedControl: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: 2,
  },
  segment: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: BorderRadius.md - 2,
    alignItems: 'center',
    minHeight: 44,
    justifyContent: 'center',
  },
  previewCard: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginVertical: Spacing.md,
    alignItems: 'center',
  },
  previewChangeSpacing: {
    marginTop: 4,
  },
});
