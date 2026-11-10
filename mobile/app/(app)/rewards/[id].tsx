import { useEffect, useState, useRef } from 'react';
import { View, StyleSheet, ScrollView, StatusBar, Pressable } from 'react-native';
import { useLocalSearchParams, useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useProfileStore, useRewardStore } from '../../../src/stores';
import { getRewardPrice } from '../../../src/stores/rewardStore';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import { formatScheduledDate } from '../../../src/utils/formatScheduledDateTime';
import {
  Button,
  DateWheelPicker,
  CalendarDatePicker,
  EmptyState,
  Text,
  TextInput,
  ScreenHero,
} from '../../../src/components/ui';
import { RewardVisual } from '../../../src/components/rewards/RewardVisual';

type Step = 'details' | 'schedule' | 'confirm' | 'done';

export default function RewardDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const { rewards, checkLimit, redeemReward, refreshRedemptions } = useRewardStore();
  const reward = rewards.find(r => r.id === id);

  const [step, setStep] = useState<Step>('details');
  const [scheduledDate, setScheduledDate] = useState('');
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
  // Sweep S-18: derived from the wheel, never a separate string. The server
  // takes "HH:mm" (it rejected the old "4:38 PM" with a silent 400), and an
  // untouched wheel still sends the time it shows (iOS stored NULL instead).
  const scheduledTime = format(selectedTime, 'HH:mm');
  const scheduledTimeLabel = format(selectedTime, 'h:mm a');
  const isRedeeming = useRef(false);

  // Sweep S-15: expo-router keeps this screen mounted and hands it the next
  // reward's id, so the last redemption's "Redeemed!" / "Sent for approval!"
  // step showed on rewards nobody redeemed. Every reward starts at its details.
  const resetFlow = () => {
    setStep('details');
    setScheduledDate('');
    setSelectedDate(null);
    setSelectedTime(new Date());
    setComment('');
    isRedeeming.current = false;
  };
  useEffect(resetFlow, [id]);

  if (!reward) {
    // D4 (recon B2): this early-return used to render bare text with no
    // header — with edge-swipe disabled app-wide, a push for a deleted
    // reward was a force-quit trap. ScreenHero's default onBack is
    // goBackOrFallback: real history pops, a cold deep link lands on the
    // rewards list.
    return (
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <ScreenHero title="Rewards" backFallback={'/(app)/rewards' as Href} />
        <EmptyState
          icon="gift-outline"
          title="Reward not found"
          message="This reward may have been removed."
        />
      </SafeAreaView>
    );
  }

  // ★ Sweep S-17 (supersedes "Decision 3", which skipped the schedule step on
  // a no-approval reward because the backend fulfilled it at purchase). A
  // scheduled reward now ALWAYS needs a date and a parent: the server rejects
  // it without a date and never fulfils it at purchase (Reward.needs_approval),
  // and reports requiresApproval accordingly. Derived here too, so this screen
  // agrees with the server even for a reward object that predates that.
  const usesScheduling = reward.requiresScheduling;
  const needsApproval = reward.requiresApproval || reward.requiresScheduling;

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
        scheduledDate ? scheduledTime : undefined,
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

  // Deliberate forward CTA on the done step ("Back to Rewards" button) —
  // NOT a back affordance; the hero back retraces history via the default.
  // Reset first: reopening the same reward later must not land on "done".
  const goToRewards = () => {
    resetFlow();
    router.navigate('/(app)/rewards' as Href);
  };

  const renderDetails = () => (
    <>
      <View style={styles.imageSection}>
        <RewardVisual
          imageUrl={reward.imageUrl}
          icon={reward.icon}
          size={160}
          borderRadius={BorderRadius.lg}
          containerBg={Colors.surfaceSecondary}
        />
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
          <Text variant="body" color={Colors.textSecondary} style={styles.infoText}>
            {limitCheck.message}
          </Text>
        </View>

        <View style={styles.infoRow}>
          <Ionicons name="calendar" size={16} color={Colors.textSecondary} />
          <Text variant="body" color={Colors.textSecondary} style={styles.infoText}>
            {usesScheduling ? 'Scheduling required' : 'Instant redemption'}
          </Text>
        </View>

        {needsApproval && (
          <View style={styles.infoRow}>
            <Ionicons name="shield-checkmark" size={16} color={Colors.warning} />
            <Text variant="body" color={Colors.textSecondary} style={styles.infoText}>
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
          // Local calendar day — toISOString() is UTC and slips a day east of UTC.
          setScheduledDate(format(date, 'yyyy-MM-dd'));
        }}
        label="Date"
        placeholder="Select Date"
        minimumDate={today}
      />

      <DateWheelPicker value={selectedTime} onChange={setSelectedTime} mode="time" label="Time" />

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
              {` • ${scheduledTimeLabel}`}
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
          name={needsApproval ? 'hourglass' : 'checkmark-circle'}
          size={64}
          color={needsApproval ? Colors.warning : Colors.success}
        />
      </View>
      <Text variant="h3" style={styles.doneTitleSpacing}>
        {needsApproval ? 'Sent for approval!' : 'Redeemed!'}
      </Text>
      <Text variant="body" color={Colors.textSecondary} style={styles.doneSubtitleSpacing}>
        {needsApproval ? 'Your parents will review it.' : 'Enjoy your reward!'}
      </Text>
      <Button title="Back to Rewards" onPress={goToRewards} fullWidth />
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />
      <ScreenHero title={reward.name} backFallback={'/(app)/rewards' as Href} />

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
    // "(\$x)" wraps under the price at large text instead of overflowing.
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  // Long limit messages wrap beside the icon instead of running off-screen.
  infoText: {
    flexShrink: 1,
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
