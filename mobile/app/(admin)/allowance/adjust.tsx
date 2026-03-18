import { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, StatusBar, Pressable, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useProfileStore, useAllowanceStore } from '../../../src/stores';
import { Avatar, Button, TextInput } from '../../../src/components/ui';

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

  const selectedProfile = profiles.find(p => p.id === selectedProfileId);
  const currentBalance = selectedProfile?.pointsBalance ?? 0;
  const delta = adjustType === 'add' ? amount : -amount;
  const newBalance = Math.max(0, currentBalance + delta);
  const dollarValue = (amount / 10).toFixed(2);

  const handleConfirm = () => {
    Alert.alert(
      `${adjustType === 'add' ? 'Add' : 'Remove'} ${amount} points?`,
      `${selectedProfile?.name}'s balance: ${currentBalance} → ${newBalance} pts`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          onPress: () => {
            adjustPoints(selectedProfileId, selectedProfile?.name ?? '', delta, reason);
            Alert.alert('Done', `Points adjusted! ${selectedProfile?.name} has been notified.`);
            router.back();
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Adjust Points</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={styles.form}>
        {/* User selector */}
        <Text style={styles.sectionTitle}>Select User</Text>
        <View style={styles.userList}>
          {members.map(member => (
            <Pressable
              key={member.id}
              style={[
                styles.userOption,
                selectedProfileId === member.id && styles.userOptionActive,
              ]}
              onPress={() => setSelectedProfileId(member.id)}
            >
              <Avatar
                name={member.name}
                imageUrl={member.avatarUrl}
                size="sm"
                backgroundColor={member.avatarColor ?? undefined}
              />
              <Text
                style={[
                  styles.userOptionName,
                  selectedProfileId === member.id && styles.userOptionNameActive,
                ]}
              >
                {member.name}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Adjustment type */}
        <Text style={styles.sectionTitle}>Adjustment Type</Text>
        <View style={styles.segmentedControl}>
          <Pressable
            style={[styles.segment, adjustType === 'add' && styles.segmentAdd]}
            onPress={() => setAdjustType('add')}
          >
            <Text style={[styles.segmentText, adjustType === 'add' && styles.segmentTextActive]}>
              Add Points
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segment, adjustType === 'remove' && styles.segmentRemove]}
            onPress={() => setAdjustType('remove')}
          >
            <Text style={[styles.segmentText, adjustType === 'remove' && styles.segmentTextActive]}>
              Remove Points
            </Text>
          </Pressable>
        </View>

        {/* Amount */}
        <Text style={styles.sectionTitle}>Amount</Text>
        <View style={styles.stepperRow}>
          <Pressable
            style={styles.stepperButton}
            onPress={() => setAmount(Math.max(1, amount - 10))}
          >
            <Ionicons name="remove" size={20} color={Colors.textPrimary} />
          </Pressable>
          <View style={styles.stepperValue}>
            <Text style={styles.stepperValueText}>{amount} pts</Text>
            <Text style={styles.dollarEquiv}>(= ${dollarValue})</Text>
          </View>
          <Pressable style={styles.stepperButton} onPress={() => setAmount(amount + 10)}>
            <Ionicons name="add" size={20} color={Colors.textPrimary} />
          </Pressable>
        </View>

        {/* Reason */}
        <TextInput
          label="Reason (optional)"
          value={reason}
          onChangeText={setReason}
          placeholder="Why are you adjusting?"
        />

        {/* Preview */}
        <View style={styles.previewCard}>
          <Text style={styles.previewLabel}>{selectedProfile?.name}&apos;s balance:</Text>
          <Text style={styles.previewChange}>
            {currentBalance} pts → {newBalance} pts
          </Text>
        </View>

        <Button
          title={`${adjustType === 'add' ? 'Add' : 'Remove'} ${amount} Points`}
          onPress={handleConfirm}
          fullWidth
          variant={adjustType === 'add' ? 'primary' : 'secondary'}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backButton: { width: 44, height: 44, justifyContent: 'center' },
  headerTitle: { ...Typography.h4, color: Colors.textPrimary, flex: 1, textAlign: 'center' },
  form: { padding: Spacing.md, paddingBottom: Spacing.xl },
  sectionTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
  },
  userList: { flexDirection: 'row', gap: Spacing.xs },
  userOption: {
    alignItems: 'center',
    padding: Spacing.sm,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surface,
    minWidth: 80,
    ...Shadows.sm,
  },
  userOptionActive: { borderWidth: 2, borderColor: Colors.primary },
  userOptionName: { ...Typography.caption, color: Colors.textSecondary, marginTop: 4 },
  userOptionNameActive: { color: Colors.primary, fontFamily: Typography.fontFamily.semiBold },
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
  segmentAdd: { backgroundColor: Colors.success },
  segmentRemove: { backgroundColor: Colors.error },
  segmentText: { ...Typography.buttonSmall, color: Colors.textSecondary },
  segmentTextActive: { color: Colors.white },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
    marginVertical: Spacing.xs,
  },
  stepperButton: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.surfaceSecondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepperValue: { alignItems: 'center' },
  stepperValueText: { ...Typography.h3, color: Colors.textPrimary },
  dollarEquiv: { ...Typography.caption, color: Colors.secondary },
  previewCard: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginVertical: Spacing.md,
    alignItems: 'center',
  },
  previewLabel: { ...Typography.bodySmall, color: Colors.textSecondary },
  previewChange: { ...Typography.h4, color: Colors.textPrimary, marginTop: 4 },
});
