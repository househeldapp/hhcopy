import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { Colors, Spacing, BorderRadius, Shadows } from '../../src/constants';
import { Avatar, ScreenHero, Text, ToggleSwitch } from '../../src/components/ui';
import { useProfileStore } from '../../src/stores';
import { registerForPushNotificationsAsync } from '../../src/services/push';
import { apiErrorAlert } from '../../src/utils/apiErrorAlert';

// Kid-side notification settings — a single toggle for the active profile.
// Mirror of /(admin)/notification-settings.tsx but scoped to the current
// profile so children can't toggle siblings' preferences. Parents can still
// reach the household-wide table via the admin route.
//
// Doubles as the destination for the post-login "Stay in the Loop" prompt:
// toggling ON here triggers the native OS permission request (the popup
// itself no longer kicks that off — see profile-select.tsx
// handleEnableNotifications). Toggling OFF is a pure persistence call.
export default function MyNotificationSettings() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const setNotificationsEnabled = useProfileStore(s => s.setNotificationsEnabled);
  const setNotificationPermission = useProfileStore(s => s.setNotificationPermission);

  const handleToggle = async (next: boolean) => {
    if (!activeProfile) return;
    try {
      await setNotificationsEnabled(activeProfile.id, next);
      if (next) {
        // Native permission round-trip fires only on enable. Failure here
        // is non-fatal: the persistence call already succeeded, and the
        // user sees their toggle as ON. The actual permission grant may
        // still be required at the OS level on next prompt.
        const { granted } = await registerForPushNotificationsAsync(activeProfile.id);
        setNotificationPermission(activeProfile.id, granted);
      }
    } catch (err) {
      apiErrorAlert(err, 'Could not save');
    }
  };

  if (!activeProfile) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHero title="Notification Settings" onBack={() => router.back()} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero
        title="Notification Settings"
        subtitle="Choose whether to receive notifications on this profile"
        onBack={() => router.back()}
      />

      <View style={styles.row}>
        <Avatar
          name={activeProfile.name}
          imageUrl={activeProfile.avatarUrl}
          size="sm"
          backgroundColor={activeProfile.avatarColor ?? undefined}
        />
        <View style={styles.middle}>
          <Text variant="body" weight="semiBold">
            {activeProfile.name}
          </Text>
          <Text variant="bodySmall" color={Colors.textSecondary}>
            {activeProfile.role === 'admin' ? 'Parent' : 'Child'}
          </Text>
        </View>
        <ToggleSwitch
          value={activeProfile.notificationsEnabled}
          onValueChange={handleToggle}
          accessibilityLabel={`Notifications ${activeProfile.notificationsEnabled ? 'on' : 'off'}`}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    margin: Spacing.md,
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    ...Shadows.sm,
  },
  middle: {
    flex: 1,
  },
});
