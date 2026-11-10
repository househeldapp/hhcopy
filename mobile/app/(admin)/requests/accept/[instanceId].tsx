/**
 * (admin)/requests/accept/[instanceId] — Item 13.
 *
 * Config screen shown when an admin accepts a kid-initiated chore
 * request. Bryson: "Accepting a chore requested by a child should pull
 * up a request form with the user already selected, so they can still
 * add point rewards."
 *
 * The requesting kid is fixed (the instance's assignee) and shown
 * read-only; the admin's only input is the reward points. Save calls
 * the existing acceptKidRequest(instanceId, points) — backend already
 * accepts a reward_points override on accept-request, so this is
 * mobile-only (no API change). Due-date/time override is intentionally
 * out of scope (Q4 locked points-only); the request keeps the due
 * date/time the kid's request was created with.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, ScrollView, Text as RNText } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';

import { Colors, Spacing, BorderRadius } from '../../../../src/constants';
import { Button, EmojiIcon, PointStepper, ScreenHero, Text } from '../../../../src/components/ui';
import { useChoreStore, useProfileStore } from '../../../../src/stores';
import { apiErrorAlert, showAlert } from '../../../../src/utils/apiErrorAlert';
import { useStackedButtonPair } from '../../../../src/hooks';

export default function AcceptRequestScreen() {
  const stackFooter = useStackedButtonPair();
  const router = useRouter();
  const { instanceId } = useLocalSearchParams<{ instanceId: string }>();
  const chores = useChoreStore(s => s.chores);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const acceptKidRequest = useChoreStore(s => s.acceptKidRequest);
  const load = useChoreStore(s => s.load);
  const profiles = useProfileStore(s => s.profiles);

  const instance = useMemo(
    () => choreInstances.find(ci => ci.id === instanceId),
    [choreInstances, instanceId]
  );
  const chore = useMemo(
    () => chores.find(c => c.id === instance?.choreId),
    [chores, instance?.choreId]
  );
  const kidName = useMemo(
    () => profiles.find(p => p.id === instance?.assignedTo)?.name ?? 'this user',
    [profiles, instance?.assignedTo]
  );

  // Seed once the chore is available. Default to the chore's last-used
  // request points, falling back to 0 — matches (admin)/requests/
  // [choreId]/new.tsx and the in-app chore-create default (both `?? 0`).
  const [points, setPoints] = useState(0);
  const [seeded, setSeeded] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (chore && !seeded) {
      setPoints(chore.defaultRequestPoints ?? 0);
      setSeeded(true);
    }
  }, [chore, seeded]);

  const handleAccept = async () => {
    if (!instance) return;
    setSubmitting(true);
    try {
      await acceptKidRequest(instance.id, points);
      router.back();
    } catch (err) {
      // Stale instance: the kid may have self-canceled (deletes the
      // instance → 404) or it's no longer pending_request (→ 400). Both
      // get the same clear message, then we resync + back out so the
      // list no longer shows the dead card.
      const status = (err as { response?: { status?: number } }).response?.status;
      if (status === 400 || status === 404) {
        showAlert(
          'Request unavailable',
          'This request is no longer pending. It may have been canceled.'
        );
      } else {
        apiErrorAlert(err, 'Could not accept this request.');
      }
      await load();
      router.back();
    } finally {
      setSubmitting(false);
    }
  };

  if (!instance || !chore) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHero title="Accept Request" onBack={() => router.back()} />
        <View style={styles.empty}>
          <Text variant="body" color={Colors.textSecondary}>
            This request is no longer available.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const description = chore.description?.trim();

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero
        title="Accept Request"
        onBack={() => router.back()}
        trailing={chore.icon ? <RNText style={styles.heroIcon}>{chore.icon}</RNText> : null}
      />

      <ScrollView contentContainerStyle={styles.content}>
        {/* Read-only context card */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            {chore.icon ? (
              <EmojiIcon
                emoji={chore.icon}
                size="md"
                containerBg={Colors.surfaceSecondary}
                containerRadius="md"
              />
            ) : null}
            <View style={styles.cardHeaderText}>
              <Text variant="body" weight="semiBold">
                {chore.name}
              </Text>
              <Text variant="caption" color={Colors.textSecondary}>
                Requested by: {kidName}
              </Text>
            </View>
          </View>
          {description ? (
            <Text variant="caption" color={Colors.textTertiary} style={styles.cardDescription}>
              {description}
            </Text>
          ) : null}
        </View>

        {/* Reward points */}
        <View style={styles.field}>
          <Text variant="caption" color={Colors.textSecondary} style={styles.fieldLabel}>
            Reward points
          </Text>
          <PointStepper value={points} onChange={setPoints} />
          <Text variant="caption" color={Colors.textTertiary} style={styles.fieldHelp}>
            Points {kidName} earns when this chore is approved.
          </Text>
        </View>
      </ScrollView>

      <View style={[styles.footer, stackFooter && styles.footerStacked]}>
        <View style={[styles.footerButton, stackFooter && styles.footerButtonStacked]}>
          <Button
            title="Cancel"
            variant="ghost"
            fullWidth
            disabled={submitting}
            onPress={() => router.back()}
          />
        </View>
        <View style={[styles.footerButton, stackFooter && styles.footerButtonStacked]}>
          <Button
            title={submitting ? 'Accepting…' : 'Accept'}
            variant="primary"
            fullWidth
            disabled={submitting}
            onPress={handleAccept}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  heroIcon: { fontSize: 22, lineHeight: 27 },
  content: { padding: Spacing.md, gap: Spacing.md, paddingBottom: Spacing.xl },
  empty: { alignItems: 'center', padding: Spacing.xl },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  cardHeaderText: { flex: 1, minWidth: 0 },
  cardDescription: {},
  field: { gap: Spacing.xs },
  fieldLabel: { textTransform: 'uppercase', letterSpacing: 0.5 },
  fieldHelp: { textAlign: 'center' },
  footer: {
    flexDirection: 'row',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  // Narrow window / large text: the two buttons stack instead of breaking
  // their labels mid-word ("Delet / e", "Save Chan…").
  footerStacked: {
    flexDirection: 'column',
  },
  // flex: 1 in a column means "zero base height, share the space": the footer
  // collapsed and the buttons overflowed below the screen. Size to content.
  footerButtonStacked: {
    flex: 0,
  },
  footerButton: { flex: 1 },
});
