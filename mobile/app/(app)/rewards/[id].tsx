import { useState, useRef } from 'react';
import { View, StyleSheet, ScrollView, StatusBar, Pressable } from 'react-native';
import { useLocalSearchParams, useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useProfileStore, useRewardStore } from '../../../src/stores';
import { getRewardPrice } from '../../../src/stores/rewardStore';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import { formatScheduledDate } from '../../../src/utils/formatScheduledDateTime';
import {
  Button,
  CachedImage,
  DateWheelPicker,
  CalendarDatePicker,
  Text,
  TextInput,
  ScreenHero,
} from '../../../src/components/ui';

type Step = 'details' | 'schedule' | 'confirm' | 'done';

export default function RewardDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const { rewards, checkLimit, redeemReward, refreshRedemptions } = useRewardStore();
  const reward = rewards.find(r => r.id === id);

  const [step, setStep] = useState<Step>('details');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  // Bryson QA-B #2: optional note for the parent (special requests /
  // extra info), shown on the approval card. Capped to match the
  // backend's 500-char serializer limit.
  const [comment, setComment] = useState('');

  // null = "not picked yet" → CalendarDatePicker renders the placeholder
  // "Select Date" instead of pre-populating with today. Continue stays
  // disabled until a real selection lands, which was Bryson's complaint
  // (#15): pre-populated date forced a redundant reselect.
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedTime, setSelectedTime] = useState<Date>(new Date());
  const isRedeeming = useRef(false);

  if (!reward) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <Text variant="body" color={Colors.error} style={styles.errorText}>
          Reward not found
        </Text>
      </SafeAreaView>
    );
  }

  // Decision 3: scheduling is a delivery-step concept, so it only applies to
  // approval-requiring rewards. A non-approval reward auto-fulfils at purchase
  // (backend), so its schedule step is moot — skip it entirely.
  const usesScheduling = reward.requiresApproval && reward.requiresScheduling;

  const pointsBalance = activeProfile?.pointsBalance ?? 0;
  const price = getRewardPrice(reward, activeProfile?.id ?? '');
  const canAfford = pointsBalance >= price;
  const deficit = price - pointsBalance;
  const limitCheck = checkLimit(reward.id, activeProfile?.id ?? '');
  const dollarValue = (price / 10).toFixed(2);
  const balanceAfter = pointsBalance - price;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const handleProceed = async () => {
    if (!canAfford || !limitCheck.allowed) return;
    // Smoke #2: refresh the redemptions cache so the limit gate isn't
    // acting on stale data from another device, then re-check. The backend
    // now rejects over-limit purchases regardless — this just surfaces the
    // block before the confirm step instead of as a redeem error.
    await refreshRedemptions();
    if (!checkLimit(reward.id, activeProfile?.id ?? '').allowed) return;
    if (usesScheduling && step === 'details') {
      setStep('schedule');
    } else if (step === 'details' || step === 'schedule') {
      setStep('confirm');
    }
  };

  const handleConfirm = async () => {
    if (step !== 'confirm' || isRedeeming.current) return;
    isRedeeming.current = true;
    try {
      await redeemReward(
        reward.id,
        activeProfile?.id ?? '',
        scheduledDate || undefined,
        scheduledTime || undefined,
        comment.trim() || undefined
      );
      // Only advance to the success screen after the backend actually
      // booked the redemption. Previously we set 'done' eagerly even
      // when the backend returned "Insufficient points" — kid saw a
      // confirmation that wasn't true.
      setStep('done');
    } catch (err) {
      apiErrorAlert(err, 'Could not redeem reward');
      isRedeeming.current = false;
    }
  };

  const goBack = () => router.navigate('/(app)/rewards' as Href);

  const renderDetails = () => (
    <>
      <View style={styles.imageSection}>
        <View style={styles.imagePlaceholder}>
          {reward.imageUrl ? (
            <CachedImage
              source={{ uri: reward.imageUrl }}
              style={styles.detailImage}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
            />
          ) : reward.icon ? (
            <Text style={styles.iconLarge}>{reward.icon}</Text>
          ) : (
            <Ionicons name="gift" size={64} color={Colors.primary} />
          )}
        </View>
      </View>

      <View style={styles.detailCard}>
        <Text variant="h3" style={styles.rewardNameSpacing}>
          {reward.name}
        </Text>
        <Text variant="body" color={Colors.textSecondary} style={styles.descriptionSpacing}>
          {reward.description}
        </Text>

        <View style={styles.costSection}>
          <Ionicons name="cash" size={20} color={Colors.secondary} />
          <Text variant="h4" color={Colors.secondary}>
            {price} pts
          </Text>
          <Text variant="body" color={Colors.textTertiary}>
            (${dollarValue})
          </Text>
        </View>

        <View style={styles.infoRow}>
          <Ionicons name="repeat" size={16} color={Colors.textSecondary} />
          <Text variant="body" color={Colors.textSecondary}>
            {limitCheck.message}
          </Text>
        </View>

        <View style={styles.infoRow}>
          <Ionicons name="calendar" size={16} color={Colors.textSecondary} />
          <Text variant="body" color={Colors.textSecondary}>
            {usesScheduling ? 'Scheduling required' : 'Instant redemption'}
          </Text>
        </View>

        {reward.requiresApproval && (
          <View style={styles.infoRow}>
            <Ionicons name="shield-checkmark" size={16} color={Colors.warning} />
            <Text variant="body" color={Colors.textSecondary}>
              Requires parent approval
            </Text>
          </View>
        )}
      </View>

      <View style={styles.redeemSection}>
        <View style={styles.balanceCheck}>
          <Text variant="body" color={Colors.textSecondary}>
            Your balance:
          </Text>
          <Text variant="body" weight="bold" color={canAfford ? Colors.textPrimary : Colors.error}>
            {pointsBalance} pts
          </Text>
        </View>

        {!canAfford && (
          <Text variant="bodySmall" color={Colors.error} style={styles.deficitSpacing}>
            You need {deficit} more points
          </Text>
        )}

        {!limitCheck.allowed && (
          <Text variant="bodySmall" color={Colors.error} style={styles.deficitSpacing}>
            {limitCheck.message}
          </Text>
        )}

        <Button
          title={usesScheduling ? 'Schedule & Redeem' : 'Redeem Now'}
          onPress={handleProceed}
          disabled={!canAfford || !limitCheck.allowed}
          fullWidth
        />
      </View>
    </>
  );

  const renderSchedule = () => (
    <View style={styles.stepSection}>
      <Text variant="h4" style={styles.stepTitleSpacing}>
        When would you like this reward?
      </Text>

      <CalendarDatePicker
        value={selectedDate}
        onChange={date => {
          setSelectedDate(date);
          setScheduledDate(date.toISOString().split('T')[0]);
        }}
        label="Date"
        placeholder="Select Date"
        minimumDate={today}
      />

      <DateWheelPicker
        value={selectedTime}
        onChange={date => {
          setSelectedTime(date);
          const h = date.getHours();
          const m = date.getMinutes().toString().padStart(2, '0');
          const ampm = h >= 12 ? 'PM' : 'AM';
          const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
          setScheduledTime(`${h12}:${m} ${ampm}`);
        }}
        mode="time"
        label="Time"
      />

      <Button title="Continue" onPress={handleProceed} disabled={!scheduledDate} fullWidth />
    </View>
  );

  const renderConfirm = () => (
    <View style={styles.stepSection}>
      <Text variant="h4" style={styles.stepTitleSpacing}>
        Confirm Redemption
      </Text>

      <View style={styles.summaryCard}>
        <Text variant="caption" color={Colors.textTertiary} style={styles.summaryLabelSpacing}>
          Reward
        </Text>
        <Text variant="body" weight="semiBold">
          {reward.name}
        </Text>

        <Text variant="caption" color={Colors.textTertiary} style={styles.summaryLabelSpacing}>
          Cost
        </Text>
        <Text variant="body" weight="semiBold">
          {price} pts (${dollarValue})
        </Text>

        {scheduledDate && (
          <>
            <Text variant="caption" color={Colors.textTertiary} style={styles.summaryLabelSpacing}>
              Scheduled
            </Text>
            <Text variant="body" weight="semiBold">
              {formatScheduledDate(scheduledDate)}
              {scheduledTime ? ` • ${scheduledTime}` : ''}
            </Text>
          </>
        )}

        <View style={styles.summaryDivider} />
        <Text variant="caption" color={Colors.textTertiary} style={styles.summaryLabelSpacing}>
          Your balance after
        </Text>
        <Text variant="body" weight="semiBold" color={Colors.primary}>
          {balanceAfter} pts
        </Text>
      </View>

      {/* Bryson QA-B #2: optional note shown to the parent on the
          approval card (special requests / extra info). */}
      <View style={styles.commentSpacing}>
        <TextInput
          label="Note for your parents (optional)"
          value={comment}
          onChangeText={setComment}
          placeholder="Anything they should know?"
          multiline
          maxLength={500}
        />
      </View>

      <Button title="Confirm Redemption" onPress={handleConfirm} fullWidth />
      <Pressable
        onPress={() => setStep('details')}
        style={styles.cancelButton}
        accessibilityRole="button"
      >
        <Text variant="body" color={Colors.textSecondary}>
          Cancel
        </Text>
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
      <Text variant="h3" style={styles.doneTitleSpacing}>
        {reward.requiresApproval ? 'Sent for approval!' : 'Redeemed!'}
      </Text>
      <Text variant="body" color={Colors.textSecondary} style={styles.doneSubtitleSpacing}>
        {reward.requiresApproval ? 'Your parents will review it.' : 'Enjoy your reward!'}
      </Text>
      <Button title="Back to Rewards" onPress={goBack} fullWidth />
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />
      <ScreenHero title={reward.name} onBack={goBack} />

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
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  errorText: {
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
  iconLarge: {
    fontSize: 64,
    // Bryson QA #6: no explicit lineHeight — a tight line box clips emoji
    // tops; the centered container owns vertical placement.
    textAlign: 'center',
  },
  detailImage: {
    width: 160,
    height: 160,
    borderRadius: BorderRadius.lg,
  },
  detailCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    ...Shadows.md,
  },
  rewardNameSpacing: {
    marginBottom: 4,
  },
  descriptionSpacing: {
    marginBottom: Spacing.sm,
  },
  costSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.xs,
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
  deficitSpacing: {
    marginBottom: Spacing.sm,
  },
  stepSection: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    ...Shadows.md,
  },
  stepTitleSpacing: {
    marginBottom: Spacing.sm,
  },
  summaryCard: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.md,
  },
  summaryLabelSpacing: {
    marginTop: Spacing.xs,
  },
  summaryDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: Spacing.xs,
  },
  commentSpacing: {
    marginBottom: Spacing.sm,
  },
  cancelButton: {
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    minHeight: 44,
  },
  doneSection: {
    alignItems: 'center',
    paddingTop: Spacing.xl,
  },
  doneIcon: {
    marginBottom: Spacing.md,
  },
  doneTitleSpacing: {
    marginBottom: 4,
  },
  doneSubtitleSpacing: {
    marginBottom: Spacing.lg,
  },
});
