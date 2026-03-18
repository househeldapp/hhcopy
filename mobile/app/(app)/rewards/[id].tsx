import { useState, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, StatusBar, Pressable, Alert, Platform } from 'react-native';
import { useLocalSearchParams, useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useProfileStore, useRewardStore } from '../../../src/stores';
import { Button } from '../../../src/components/ui';

type Step = 'details' | 'schedule' | 'confirm' | 'done';

export default function RewardDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const { rewards, checkLimit, redeemReward } = useRewardStore();
  const reward = rewards.find(r => r.id === id);

  const [step, setStep] = useState<Step>('details');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');

  // Picker state for real date/time selection
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [selectedTime, setSelectedTime] = useState<Date>(new Date());
  const [showDatePicker, setShowDatePicker] = useState(Platform.OS === 'ios');
  const [showTimePicker, setShowTimePicker] = useState(Platform.OS === 'ios');

  if (!reward) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <Text style={styles.errorText}>Reward not found</Text>
      </SafeAreaView>
    );
  }

  const pointsBalance = activeProfile?.pointsBalance ?? 0;
  const canAfford = pointsBalance >= reward.pointCost;
  const deficit = reward.pointCost - pointsBalance;
  const limitCheck = checkLimit(reward.id, activeProfile?.id ?? '');
  const dollarValue = (reward.pointCost / 10).toFixed(2);
  const balanceAfter = pointsBalance - reward.pointCost;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const handleDateChange = (_event: DateTimePickerEvent, date?: Date) => {
    if (Platform.OS === 'android') {
      setShowDatePicker(false);
    }
    if (date) {
      setSelectedDate(date);
      setScheduledDate(date.toISOString().split('T')[0]);
    }
  };

  const handleTimeChange = (_event: DateTimePickerEvent, date?: Date) => {
    if (Platform.OS === 'android') {
      setShowTimePicker(false);
    }
    if (date) {
      setSelectedTime(date);
      const hours = date.getHours().toString().padStart(2, '0');
      const minutes = date.getMinutes().toString().padStart(2, '0');
      setScheduledTime(`${hours}:${minutes}`);
    }
  };

  const handleProceed = () => {
    if (!canAfford || !limitCheck.allowed) return;
    if (reward.requiresScheduling && step === 'details') {
      setStep('schedule');
    } else if (step === 'details' || step === 'schedule') {
      setStep('confirm');
    }
  };

  const isRedeeming = useRef(false);
  const handleConfirm = () => {
    if (step !== 'confirm' || isRedeeming.current) return;
    isRedeeming.current = true;
    setStep('done');
    redeemReward(
      reward.id,
      activeProfile?.id ?? '',
      scheduledDate || undefined,
      scheduledTime || undefined,
    );
  };

  const goBack = () => router.navigate('/(app)/rewards' as Href);

  const renderDetails = () => (
    <>
      <View style={styles.imageSection}>
        <View style={styles.imagePlaceholder}>
          <Ionicons name="gift" size={64} color={Colors.primary} />
        </View>
      </View>

      <View style={styles.detailCard}>
        <Text style={styles.rewardName}>{reward.name}</Text>
        <Text style={styles.description}>{reward.description}</Text>

        <View style={styles.costSection}>
          <Ionicons name="cash" size={20} color={Colors.secondary} />
          <Text style={styles.costText}>{reward.pointCost} pts</Text>
          <Text style={styles.costDollar}>(${dollarValue})</Text>
        </View>

        <View style={styles.infoRow}>
          <Ionicons name="repeat" size={16} color={Colors.textSecondary} />
          <Text style={styles.infoText}>{limitCheck.message}</Text>
        </View>

        <View style={styles.infoRow}>
          <Ionicons name="calendar" size={16} color={Colors.textSecondary} />
          <Text style={styles.infoText}>
            {reward.requiresScheduling ? 'Scheduling required' : 'Instant redemption'}
          </Text>
        </View>

        {reward.requiresApproval && (
          <View style={styles.infoRow}>
            <Ionicons name="shield-checkmark" size={16} color={Colors.warning} />
            <Text style={styles.infoText}>Requires parent approval</Text>
          </View>
        )}
      </View>

      <View style={styles.redeemSection}>
        <View style={styles.balanceCheck}>
          <Text style={styles.balanceLabel}>Your balance:</Text>
          <Text style={[styles.balanceValue, !canAfford && styles.balanceInsufficient]}>
            {pointsBalance} pts
          </Text>
        </View>

        {!canAfford && (
          <Text style={styles.deficitText}>You need {deficit} more points</Text>
        )}

        {!limitCheck.allowed && (
          <Text style={styles.deficitText}>{limitCheck.message}</Text>
        )}

        <Button
          title={reward.requiresScheduling ? 'Schedule & Redeem' : 'Redeem Now'}
          onPress={handleProceed}
          disabled={!canAfford || !limitCheck.allowed}
          fullWidth
        />
      </View>
    </>
  );

  const renderSchedule = () => (
    <View style={styles.stepSection}>
      <Text style={styles.stepTitle}>When would you like this reward?</Text>

      {/* Date Picker */}
      <Pressable
        style={styles.dateInput}
        onPress={() => {
          if (Platform.OS === 'android') {
            setShowDatePicker(true);
          }
        }}
      >
        <Ionicons name="calendar-outline" size={20} color={Colors.textSecondary} />
        <Text style={styles.dateText}>
          {scheduledDate || 'Pick a date'}
        </Text>
      </Pressable>

      {showDatePicker && (
        <DateTimePicker
          value={selectedDate}
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          minimumDate={today}
          onChange={handleDateChange}
        />
      )}

      {/* Time Picker */}
      <Pressable
        style={styles.dateInput}
        onPress={() => {
          if (Platform.OS === 'android') {
            setShowTimePicker(true);
          }
        }}
      >
        <Ionicons name="time-outline" size={20} color={Colors.textSecondary} />
        <Text style={styles.dateText}>
          {scheduledTime || 'Pick a time'}
        </Text>
      </Pressable>

      {showTimePicker && (
        <DateTimePicker
          value={selectedTime}
          mode="time"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          onChange={handleTimeChange}
        />
      )}

      <Button
        title="Continue"
        onPress={handleProceed}
        disabled={!scheduledDate}
        fullWidth
      />
    </View>
  );

  const renderConfirm = () => (
    <View style={styles.stepSection}>
      <Text style={styles.stepTitle}>Confirm Redemption</Text>

      <View style={styles.summaryCard}>
        <Text style={styles.summaryLabel}>Reward</Text>
        <Text style={styles.summaryValue}>{reward.name}</Text>

        <Text style={styles.summaryLabel}>Cost</Text>
        <Text style={styles.summaryValue}>{reward.pointCost} pts (${dollarValue})</Text>

        {scheduledDate && (
          <>
            <Text style={styles.summaryLabel}>Scheduled</Text>
            <Text style={styles.summaryValue}>
              {scheduledDate}{scheduledTime ? ` at ${scheduledTime}` : ''}
            </Text>
          </>
        )}

        <View style={styles.summaryDivider} />
        <Text style={styles.summaryLabel}>Your balance after</Text>
        <Text style={[styles.summaryValue, styles.balanceAfter]}>{balanceAfter} pts</Text>
      </View>

      <Button title="Confirm Redemption" onPress={handleConfirm} fullWidth />
      <Pressable onPress={() => setStep('details')} style={styles.cancelButton}>
        <Text style={styles.cancelText}>Cancel</Text>
      </Pressable>
    </View>
  );

  const renderDone = () => (
    <View style={styles.doneSection}>
      <View style={styles.doneIcon}>
        <Ionicons
          name={reward.requiresApproval ? 'hourglass' : 'checkmark-circle'}
          size={64}
          color={reward.requiresApproval ? Colors.warning : Colors.success}
        />
      </View>
      <Text style={styles.doneTitle}>
        {reward.requiresApproval ? 'Sent for approval!' : 'Redeemed!'}
      </Text>
      <Text style={styles.doneSubtitle}>
        {reward.requiresApproval
          ? 'Your parents will review it.'
          : 'Enjoy your reward!'}
      </Text>
      <Button title="Back to Rewards" onPress={goBack} fullWidth />
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable onPress={goBack} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>{reward.name}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {step === 'details' && renderDetails()}
        {step === 'schedule' && renderSchedule()}
        {step === 'confirm' && renderConfirm()}
        {step === 'done' && renderDone()}
      </ScrollView>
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
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
  },
  headerTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  errorText: {
    ...Typography.body,
    color: Colors.error,
    textAlign: 'center',
    marginTop: Spacing.xl,
  },
  imageSection: {
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  imagePlaceholder: {
    width: 160,
    height: 160,
    borderRadius: BorderRadius.lg,
    backgroundColor: Colors.surfaceSecondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  detailCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    ...Shadows.md,
  },
  rewardName: {
    ...Typography.h3,
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  description: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginBottom: Spacing.sm,
  },
  costSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: Spacing.sm,
  },
  costText: {
    ...Typography.h4,
    color: Colors.secondary,
  },
  costDollar: {
    ...Typography.body,
    color: Colors.textTertiary,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  infoText: {
    ...Typography.body,
    color: Colors.textSecondary,
  },
  redeemSection: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    ...Shadows.md,
  },
  balanceCheck: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: Spacing.xs,
  },
  balanceLabel: {
    ...Typography.body,
    color: Colors.textSecondary,
  },
  balanceValue: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.bold,
    color: Colors.textPrimary,
  },
  balanceInsufficient: {
    color: Colors.error,
  },
  deficitText: {
    ...Typography.bodySmall,
    color: Colors.error,
    marginBottom: Spacing.sm,
  },
  stepSection: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    ...Shadows.md,
  },
  stepTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
  },
  dateInput: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.sm,
    minHeight: 44,
  },
  dateText: {
    ...Typography.body,
    color: Colors.textSecondary,
  },
  summaryCard: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.md,
  },
  summaryLabel: {
    ...Typography.caption,
    color: Colors.textTertiary,
    marginTop: 8,
  },
  summaryValue: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  summaryDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 8,
  },
  balanceAfter: {
    color: Colors.primary,
  },
  cancelButton: {
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    minHeight: 44,
  },
  cancelText: {
    ...Typography.body,
    color: Colors.textSecondary,
  },
  doneSection: {
    alignItems: 'center',
    paddingTop: Spacing.xl,
  },
  doneIcon: {
    marginBottom: Spacing.md,
  },
  doneTitle: {
    ...Typography.h3,
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  doneSubtitle: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginBottom: Spacing.lg,
  },
});
