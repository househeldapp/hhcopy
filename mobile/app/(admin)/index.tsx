import React, { useEffect, useState } from 'react';
import { ScrollView, View, StyleSheet, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Layout, Spacing, BorderRadius, Shadows } from '../../src/constants';
import {
  useProfileStore,
  useChoreStore,
  useRewardStore,
  useAllowanceStore,
  useAuthStore,
} from '../../src/stores';
import {
  Button,
  ConfirmDialog,
  IconButton,
  Modal,
  PinInput,
  ScreenHero,
  Text,
  TextInput,
  Toast,
} from '../../src/components/ui';
import * as auth from '../../src/services/auth';
import { deleteAccount } from '../../src/services/compliance';
import { getMySubscription } from '../../src/services/subscriptions';
import { accountDeletionBillingNote } from '../../src/utils/accountDeletionBillingNote';
import { apiErrorAlert, extractApiErrorMessage } from '../../src/utils/apiErrorAlert';
import { PinLockoutError, formatLockoutMessage } from '../../src/utils/pinLockout';

import type { Href } from 'expo-router';

type IoniconsName = React.ComponentProps<typeof Ionicons>['name'];

interface AdminSection {
  title: string;
  icon: IoniconsName;
  sprint: string;
}

// Exported for AdminSectionRoutes.test.tsx, which presses every entry and fails
// the build if one falls through to /(admin)/placeholder ("Coming Soon · Coming
// in Sprint ??"). Add a section here and you must add its route below.
export const ADMIN_SECTIONS: AdminSection[] = [
  { title: 'Manage Profiles', icon: 'people', sprint: 'M1' },
  { title: 'Manage Chores', icon: 'list', sprint: 'M2' },
  { title: 'Assign Chores', icon: 'person-add', sprint: 'M2' },
  { title: 'Requests', icon: 'hand-left', sprint: 'M2' },
  { title: 'Manage Rewards', icon: 'gift', sprint: 'M3' },
  { title: 'Points & Allowance', icon: 'wallet', sprint: 'M3' },
  { title: 'Approvals', icon: 'checkmark-circle', sprint: 'M4' },
  { title: 'Send Notification', icon: 'notifications', sprint: 'M4' },
  { title: 'Notification Settings', icon: 'notifications-outline', sprint: 'M4' },
  { title: 'Subscription', icon: 'card', sprint: 'M4' },
  // Bryson #4: the Settings → Privacy surface the COPPA consent email
  // promises (review/withdraw consent per child).
  { title: 'Privacy', icon: 'shield-checkmark', sprint: 'M4' },
];

function masterPinChangeErrorMessage(err: unknown): string {
  const status = (err as { response?: { status?: number } } | null)?.response?.status;
  if (status === 400) {
    return extractApiErrorMessage(err, "That PIN can't be used. Choose a different one.");
  }
  return typeof status === 'number'
    ? 'Could not change the master PIN. Please try again.'
    : 'Could not change the master PIN. Check your connection and try again.';
}

export default function AdminHome() {
  const router = useRouter();
  const { household, setHousehold, changeMasterPin, validateMasterPin } = useProfileStore();
  const logout = useAuthStore(s => s.logout);
  const [changePinStep, setChangePinStep] = useState<'idle' | 'current' | 'new' | 'confirm'>(
    'idle'
  );
  const [newPin, setNewPin] = useState('');
  const [pinError, setPinError] = useState<string | undefined>(undefined);
  const [toastVisible, setToastVisible] = useState(false);
  // Account deletion: 'idle' → 'pin' (re-verify master PIN at the point of
  // this irreversible action) → 'confirm' dialog → delete + sign out.
  const [deleteStep, setDeleteStep] = useState<'idle' | 'pin' | 'confirm'>('idle');
  const [deletePinError, setDeletePinError] = useState<string | undefined>(undefined);
  // Sweep S-31: what deletion does to billing, shown before the parent confirms.
  const [deleteBillingNote, setDeleteBillingNote] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Bryson QA #5: rename the household from the dashboard header. Reuses the
  // existing PATCH /household/ (name has always been a writable field there);
  // admin-gated by virtue of living behind the (admin) PIN gate.
  const [renameVisible, setRenameVisible] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renameSaving, setRenameSaving] = useState(false);

  const openRename = () => {
    setRenameValue(household?.name ?? '');
    setRenameVisible(true);
  };

  const handleRenameSave = async () => {
    const name = renameValue.trim();
    if (!name || name === household?.name) {
      setRenameVisible(false);
      return;
    }
    setRenameSaving(true);
    try {
      const updated = await auth.updateHouseholdSettings({ name });
      setHousehold(updated);
      setRenameVisible(false);
    } catch (err) {
      apiErrorAlert(err, 'Could not rename household');
    } finally {
      setRenameSaving(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    setDeleting(true);
    try {
      await deleteAccount();
      // Token no longer resolves to a user server-side; clear local auth and
      // return to the welcome screen.
      await logout();
      setDeleteStep('idle');
      router.replace('/(setup)/welcome' as Href);
    } catch (err) {
      setDeleteStep('idle');
      apiErrorAlert(err, 'Could not delete your account. Please try again.');
    } finally {
      setDeleting(false);
    }
  };
  const choreInstances = useChoreStore(s => s.choreInstances);
  const loadChores = useChoreStore(s => s.load);
  const redemptions = useRewardStore(s => s.redemptions);
  const loadRewards = useRewardStore(s => s.load);
  const allowancePendingCount = useAllowanceStore(s => s.pendingPayments.length);
  const loadAllowance = useAllowanceStore(s => s.load);

  useEffect(() => {
    if (choreInstances.length === 0) loadChores();
    if (redemptions.length === 0) loadRewards();
    loadAllowance();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pendingCount =
    choreInstances.filter(ci => ci.status === 'awaiting_approval').length +
    redemptions.filter(r => r.status === 'pending').length;

  const handleSectionPress = (item: AdminSection) => {
    const routes: Record<string, string> = {
      'Manage Profiles': '/(admin)/profiles',
      'Manage Chores': '/(admin)/chores',
      'Assign Chores': '/(admin)/chores/assign',
      Requests: '/(admin)/requests',
      'Manage Rewards': '/(admin)/rewards',
      'Points & Allowance': '/(admin)/allowance',
      Approvals: '/(admin)/approvals',
      'Send Notification': '/(admin)/notifications/compose',
      'Notification Settings': '/(admin)/notification-settings',
      Subscription: '/(admin)/subscription',
      Privacy: '/(admin)/privacy',
    };
    const route = routes[item.title];
    if (route) {
      router.push(route as Href);
      return;
    }
    router.push({
      pathname: '/(admin)/placeholder',
      params: { title: item.title, sprint: item.sprint },
    } as Href);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero
        title="Household Settings"
        subtitle={household?.name ?? 'My Household'}
        onBack={() => router.back()}
        trailing={
          <IconButton
            icon="pencil"
            size={40}
            color={Colors.textSecondary}
            onPress={openRename}
            accessibilityLabel="Rename household"
          />
        }
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.grid}>
          {ADMIN_SECTIONS.map(item => {
            const approvalsBadge = item.title === 'Approvals' ? pendingCount : 0;
            const allowanceBadge = item.title === 'Points & Allowance' ? allowancePendingCount : 0;
            const badgeCount = approvalsBadge || allowanceBadge;
            const badgeVariant = approvalsBadge > 0 ? 'error' : 'warning';

            return (
              <Pressable
                key={item.title}
                style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
                onPress={() => handleSectionPress(item)}
                accessibilityRole="button"
                accessibilityLabel={item.title}
              >
                <View style={styles.iconWrapper}>
                  <Ionicons name={item.icon} size={32} color={Colors.primary} />
                  {badgeCount > 0 && (
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor: badgeVariant === 'error' ? Colors.error : Colors.accent,
                        },
                      ]}
                    >
                      <Text variant="caption" weight="bold" color={Colors.white}>
                        {badgeCount > 9 ? '9+' : badgeCount}
                      </Text>
                    </View>
                  )}
                </View>
                <Text
                  variant="bodySmall"
                  weight="semiBold"
                  style={styles.cardTitle}
                  // Fixed-width grid card: uncapped, long titles broke mid-word
                  // ("Notifica / tion", "Subscri / ption") at large text.
                  maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
                >
                  {item.title}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Reward Delivery re-arch (decision 4): secondary entry to the
            delivery history (primary is the /approvals rewards tab). */}
        <Pressable
          style={({ pressed }) => [styles.changePinRow, pressed && styles.cardPressed]}
          onPress={() => router.push('/(admin)/rewards/delivery-history' as Href)}
          accessibilityRole="button"
          accessibilityLabel="Delivery history"
        >
          <Ionicons name="cube-outline" size={20} color={Colors.primary} />
          <Text variant="body" color={Colors.primary} style={styles.changePinText}>
            Delivery History
          </Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
        </Pressable>

        {/* Change Master PIN */}
        {changePinStep === 'idle' ? (
          <Pressable
            style={({ pressed }) => [styles.changePinRow, pressed && styles.cardPressed]}
            onPress={() => setChangePinStep('current')}
            accessibilityRole="button"
            accessibilityLabel="Change Master PIN"
          >
            <Ionicons name="key" size={20} color={Colors.primary} />
            <Text variant="body" color={Colors.primary} style={styles.changePinText}>
              Change Master PIN
            </Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
          </Pressable>
        ) : (
          <View style={styles.changePinSection}>
            <Text variant="h4">
              {changePinStep === 'current'
                ? 'Enter current master PIN'
                : changePinStep === 'new'
                  ? 'Enter new PIN'
                  : 'Confirm new PIN'}
            </Text>
            <PinInput
              key={`pin-${changePinStep}`}
              onComplete={async pin => {
                if (changePinStep === 'current') {
                  let ok = false;
                  try {
                    const result = await auth.verifyMasterPin(pin);
                    ok = result.valid;
                  } catch (e) {
                    if (e instanceof PinLockoutError) {
                      setPinError(formatLockoutMessage(e.retryAfterSeconds));
                      return;
                    }
                    ok = validateMasterPin(pin);
                  }
                  if (ok) {
                    setPinError(undefined);
                    setChangePinStep('new');
                  } else {
                    setPinError('Incorrect PIN');
                  }
                } else if (changePinStep === 'new') {
                  setNewPin(pin);
                  setPinError(undefined);
                  setChangePinStep('confirm');
                } else if (changePinStep === 'confirm') {
                  if (pin === newPin) {
                    try {
                      await changeMasterPin(pin);
                    } catch (err) {
                      // D-4: a master PIN equal to a parent's personal PIN is
                      // refused (400) with a reason. This used to be an
                      // unhandled rejection that left the step silent.
                      setPinError(masterPinChangeErrorMessage(err));
                      setNewPin('');
                      setChangePinStep('new');
                      return;
                    }
                    setChangePinStep('idle');
                    setNewPin('');
                    setPinError(undefined);
                    setToastVisible(true);
                  } else {
                    setPinError('PINs do not match');
                  }
                }
              }}
              error={pinError}
            />
            <View style={styles.changePinCancelWrap}>
              <Button
                title="Cancel"
                variant="ghost"
                fullWidth
                onPress={() => {
                  setChangePinStep('idle');
                  setNewPin('');
                  setPinError(undefined);
                }}
              />
            </View>
          </View>
        )}

        {/* Danger zone — full account deletion (COPPA sweep #2 / Apple 5.1.1(v)).
            Re-verifies the master PIN at the point of this irreversible action,
            then a clear confirm, then deletes + signs out. */}
        {deleteStep === 'idle' ? (
          <Pressable
            style={({ pressed }) => [styles.deleteRow, pressed && styles.cardPressed]}
            onPress={() => {
              setDeletePinError(undefined);
              setDeleteStep('pin');
            }}
            accessibilityRole="button"
            accessibilityLabel="Delete Account"
          >
            <Ionicons name="trash" size={20} color={Colors.error} />
            <Text variant="body" color={Colors.error} style={styles.changePinText}>
              Delete Account
            </Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.error} />
          </Pressable>
        ) : deleteStep === 'pin' ? (
          <View style={styles.changePinSection}>
            <Text variant="h4">Enter master PIN to delete</Text>
            <Text variant="caption" color={Colors.textSecondary} style={styles.deleteHint}>
              This permanently deletes your account, every profile, and all data.
            </Text>
            <PinInput
              key="delete-pin"
              onComplete={async pin => {
                let ok = false;
                try {
                  const result = await auth.verifyMasterPin(pin);
                  ok = result.valid;
                } catch (e) {
                  if (e instanceof PinLockoutError) {
                    setDeletePinError(formatLockoutMessage(e.retryAfterSeconds));
                    return;
                  }
                  ok = validateMasterPin(pin);
                }
                if (ok) {
                  setDeletePinError(undefined);
                  setDeleteBillingNote(null);
                  setDeleteStep('confirm');
                  // Best-effort: with no answer the dialog just omits the line.
                  getMySubscription()
                    .then(sub => setDeleteBillingNote(accountDeletionBillingNote(sub)))
                    .catch(() => undefined);
                } else {
                  setDeletePinError('Incorrect PIN');
                }
              }}
              error={deletePinError}
            />
            <View style={styles.changePinCancelWrap}>
              <Button
                title="Cancel"
                variant="ghost"
                fullWidth
                onPress={() => {
                  setDeleteStep('idle');
                  setDeletePinError(undefined);
                }}
              />
            </View>
          </View>
        ) : null}

        <View style={styles.backButtonWrapper}>
          <Button
            title="Back to App"
            variant="secondary"
            fullWidth
            onPress={() => router.replace('/(app)' as Href)}
          />
        </View>
      </ScrollView>
      <ConfirmDialog
        visible={deleteStep === 'confirm'}
        title="Delete account?"
        message={
          `This permanently deletes ${household?.name ?? 'your household'}, every profile, ` +
          'and all chores, rewards, points, photos, and history. This cannot be undone.' +
          (deleteBillingNote ? `\n\n${deleteBillingNote}` : '')
        }
        confirmLabel={deleting ? 'Deleting…' : 'Delete Everything'}
        cancelLabel="Keep Account"
        destructive
        onConfirm={handleConfirmDeleteAccount}
        onCancel={() => !deleting && setDeleteStep('idle')}
      />
      <Modal
        visible={renameVisible}
        onClose={() => !renameSaving && setRenameVisible(false)}
        title="Rename household"
      >
        <TextInput
          label="Household name"
          value={renameValue}
          onChangeText={setRenameValue}
          placeholder="e.g. The Johnson Family"
          autoCapitalize="words"
          maxLength={100}
          onSubmitEditing={handleRenameSave}
        />
        <View style={styles.renameActions}>
          <Button
            title={renameSaving ? 'Saving…' : 'Save'}
            fullWidth
            disabled={renameSaving || renameValue.trim().length === 0}
            onPress={handleRenameSave}
          />
        </View>
      </Modal>
      <Toast
        message="Master PIN updated"
        type="success"
        visible={toastVisible}
        onHide={() => setToastVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  renameActions: {
    marginTop: Spacing.md,
  },
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  card: {
    // Two per row on every width: two 48% cards plus the gap overflowed a 320pt
    // window (Display Zoom) and dropped to one column. Grow to fill the row,
    // capped at half so a lone last card stays half-width.
    flexBasis: '45%',
    flexGrow: 1,
    maxWidth: '50%',
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    alignItems: 'center',
    gap: Spacing.xs,
    ...Shadows.sm,
  },
  cardPressed: {
    opacity: 0.85,
  },
  cardTitle: {
    textAlign: 'center',
  },
  iconWrapper: {
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -8,
    borderRadius: BorderRadius.circle,
    minWidth: 18,
    height: 18,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  changePinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: 44,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    ...Shadows.sm,
  },
  changePinText: {
    flex: 1,
  },
  deleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: 44,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.error,
    ...Shadows.sm,
  },
  deleteHint: {
    textAlign: 'center',
  },
  changePinSection: {
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    ...Shadows.sm,
  },
  changePinCancelWrap: {
    width: '100%',
  },
  backButtonWrapper: {
    marginTop: Spacing.md,
  },
});
