import React from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { Colors, Spacing, BorderRadius, Shadows } from '../../src/constants';
import { Avatar, ScreenHero, Text, ToggleSwitch } from '../../src/components/ui';
import { AdminLockButton } from '../../src/components/AdminLockButton';
import { useProfileStore } from '../../src/stores';
import { sortProfilesParentsFirst } from '../../src/utils/sortProfiles';
import { apiErrorAlert } from '../../src/utils/apiErrorAlert';

export default function NotificationSettings() {
  const router = useRouter();
  const rawProfiles = useProfileStore(s => s.profiles);
  const profiles = sortProfilesParentsFirst(rawProfiles);
  const setNotificationsEnabled = useProfileStore(s => s.setNotificationsEnabled);

  const handleToggle = async (profileId: string, next: boolean) => {
    try {
      await setNotificationsEnabled(profileId, next);
    } catch (err) {
      apiErrorAlert(err, 'Could not save');
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero
        title="Notification Settings"
        subtitle="Enable or disable notifications per user"
        trailing={<AdminLockButton />}
        onBack={() => router.back()}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {profiles.map(profile => (
          <View key={profile.id} style={styles.row}>
            <Avatar
              name={profile.name}
              imageUrl={profile.avatarUrl}
              size="sm"
              backgroundColor={profile.avatarColor ?? undefined}
            />
            <View style={styles.middle}>
              <Text variant="body" weight="semiBold">
                {profile.name}
              </Text>
              <Text variant="bodySmall" color={Colors.textSecondary}>
                {profile.role === 'admin' ? 'Parent' : 'Child'}
              </Text>
            </View>
            <ToggleSwitch
              value={profile.notificationsEnabled}
              onValueChange={next => handleToggle(profile.id, next)}
              accessibilityLabel={`Notifications for ${profile.name}`}
            />
          </View>
        ))}

        <Text variant="caption" color={Colors.textTertiary} style={styles.helper}>
          Disabled profiles will not receive any notifications. Existing notifications stay in their
          history.
        </Text>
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
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    minHeight: 64,
    ...Shadows.sm,
  },
  middle: {
    flex: 1,
    minWidth: 0,
  },
  helper: {
    textAlign: 'center',
    paddingTop: Spacing.md,
    paddingHorizontal: Spacing.md,
  },
});
