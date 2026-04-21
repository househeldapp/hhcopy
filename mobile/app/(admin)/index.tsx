import { useEffect, useState } from 'react';
import { ScrollView, View, Text, StyleSheet, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing } from '../../src/constants';
import {
  useProfileStore,
  useChoreStore,
  useRewardStore,
  useAllowanceStore,
} from '../../src/stores';
import { Card, Button, PinInput, Toast } from '../../src/components/ui';
import * as auth from '../../src/services/auth';

import type { Href } from 'expo-router';

type IoniconsName = React.ComponentProps<typeof Ionicons>['name'];

interface AdminSection {
  title: string;
  icon: IoniconsName;
  sprint: string;
}

const ADMIN_SECTIONS: AdminSection[] = [
  { title: 'Manage Profiles', icon: 'people', sprint: 'M1' },
  { title: 'Manage Chores', icon: 'list', sprint: 'M2' },
  { title: 'Assign Chores', icon: 'person-add', sprint: 'M2' },
  { title: 'Requests', icon: 'hand-left', sprint: 'M2' },
  { title: 'Manage Rewards', icon: 'gift', sprint: 'M3' },
  { title: 'Points & Allowance', icon: 'wallet', sprint: 'M3' },
  { title: 'Approvals', icon: 'checkmark-circle', sprint: 'M4' },
  { title: 'Send Notification', icon: 'notifications', sprint: 'M4' },
  { title: 'Subscription', icon: 'card', sprint: 'M4' },
];

export default function AdminHome() {
  const router = useRouter();
  const { household, changeMasterPin, validateMasterPin } = useProfileStore();
  const [changePinStep, setChangePinStep] = useState<'idle' | 'current' | 'new' | 'confirm'>(
    'idle'
  );
  const [newPin, setNewPin] = useState('');
  const [pinError, setPinError] = useState<string | undefined>(undefined);
  const [toastVisible, setToastVisible] = useState(false);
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
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pendingCount =
    choreInstances.filter(ci => ci.status === 'awaiting_approval').length +
    redemptions.filter(r => r.status === 'pending').length;

  const handleSectionPress = (item: AdminSection) => {
    if (item.title === 'Manage Profiles') {
      router.push('/(admin)/profiles' as Href);
      return;
    }
    if (item.title === 'Manage Chores') {
      router.push('/(admin)/chores' as Href);
      return;
    }
    if (item.title === 'Assign Chores') {
      router.push('/(admin)/chores/assign' as Href);
      return;
    }
    if (item.title === 'Requests') {
      router.push('/(admin)/requests' as Href);
      return;
    }
    if (item.title === 'Manage Rewards') {
      router.push('/(admin)/rewards' as Href);
      return;
    }
    if (item.title === 'Points & Allowance') {
      router.push('/(admin)/allowance' as Href);
      return;
    }
    if (item.title === 'Approvals') {
      router.push('/(admin)/approvals' as Href);
      return;
    }
    if (item.title === 'Send Notification') {
      router.push('/(admin)/notifications/compose' as Href);
      return;
    }
    if (item.title === 'Subscription') {
      router.push('/(admin)/subscription' as Href);
      return;
    }
    router.push({
      pathname: '/(admin)/placeholder',
      params: { title: item.title, sprint: item.sprint },
    } as Href);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <Text style={styles.heading}>Household Settings</Text>
          <Text style={styles.subtitle}>{household?.name ?? 'My Household'}</Text>
        </View>

        <View style={styles.grid}>
          {ADMIN_SECTIONS.map(item => (
            <Card key={item.title} style={styles.card} onPress={() => handleSectionPress(item)}>
              <View style={styles.cardContent}>
                <View style={styles.iconWrapper}>
                  <Ionicons name={item.icon} size={32} color={Colors.primary} />
                  {item.title === 'Approvals' && pendingCount > 0 && (
                    <View style={styles.pendingBadge}>
                      <Text style={styles.pendingBadgeText}>
                        {pendingCount > 9 ? '9+' : pendingCount}
                      </Text>
                    </View>
                  )}
                  {item.title === 'Points & Allowance' && allowancePendingCount > 0 && (
                    <View style={styles.allowanceBadge}>
                      <Text style={styles.pendingBadgeText}>
                        {allowancePendingCount > 9 ? '9+' : allowancePendingCount}
                      </Text>
                    </View>
                  )}
                </View>
                <Text style={styles.cardTitle}>{item.title}</Text>
              </View>
            </Card>
          ))}
        </View>

        {/* Change Master PIN */}
        {changePinStep === 'idle' ? (
          <Pressable style={styles.changePinRow} onPress={() => setChangePinStep('current')}>
            <Ionicons name="key" size={20} color={Colors.primary} />
            <Text style={styles.changePinText}>Change Master PIN</Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
          </Pressable>
        ) : (
          <View style={styles.changePinSection}>
            <Text style={styles.changePinHeading}>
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
                    ok = await auth.verifyMasterPin(pin);
                  } catch {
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
                    await changeMasterPin(pin);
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
            <Pressable
              onPress={() => {
                setChangePinStep('idle');
                setNewPin('');
                setPinError(undefined);
              }}
            >
              <Text style={styles.changePinCancel}>Cancel</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.backButtonWrapper}>
          <Button
            title="Back to App"
            variant="secondary"
            fullWidth
            onPress={() => router.replace('/(app)' as Href)}
          />
        </View>
      </ScrollView>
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
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  header: {
    marginTop: Spacing.md,
    marginBottom: Spacing.lg,
  },
  heading: {
    ...Typography.h2,
    color: Colors.textPrimary,
  },
  subtitle: {
    ...Typography.bodyLarge,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  card: {
    width: '48%',
    padding: Spacing.md,
    marginBottom: 0,
  },
  cardContent: {
    alignItems: 'center',
  },
  cardTitle: {
    ...Typography.bodySmall,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.semiBold,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
  changePinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginTop: Spacing.md,
    minHeight: 44,
  },
  changePinText: {
    ...Typography.body,
    color: Colors.primary,
    flex: 1,
  },
  changePinSection: {
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    marginTop: Spacing.md,
    gap: Spacing.sm,
  },
  changePinHeading: {
    ...Typography.h4,
    color: Colors.textPrimary,
  },
  changePinCancel: {
    ...Typography.body,
    color: Colors.textTertiary,
    marginTop: Spacing.xs,
  },
  backButtonWrapper: {
    marginTop: Spacing.lg,
  },
  iconWrapper: {
    position: 'relative',
  },
  pendingBadge: {
    position: 'absolute',
    top: -4,
    right: -8,
    backgroundColor: Colors.error,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  allowanceBadge: {
    position: 'absolute',
    top: -4,
    right: -8,
    backgroundColor: Colors.accent,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  pendingBadgeText: {
    color: Colors.white,
    fontSize: 10,
    fontFamily: Typography.fontFamily.bold,
  },
});
