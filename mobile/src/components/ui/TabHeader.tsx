import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { format } from 'date-fns';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Layout, Spacing } from '../../constants';
import { Avatar } from './Avatar';
import { IconButton } from './IconButton';
import { Text } from './Text';
import { useProfileStore, useNotificationStore } from '../../stores';

// Right-side cluster: bell + gear. Streak chip removed in PR #153 (S1
// pre-meeting polish) — streak now lives inline in the hero summary row
// (mobile/app/(app)/index.tsx). Gear was also removed in #153 on the
// assumption that avatar tap routes to Settings, but avatar tap opens
// /profile-select (the profile switcher, per δ-2 QA #2), so that
// removal left no path to Household Settings from home. Gear restored
// here adjacent to the bell.
export function TabHeader() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const unreadCount = useNotificationStore(s => s.unreadCount);

  const isAdmin = activeProfile?.role === 'admin';
  const greetingName = activeProfile?.name ?? 'there';
  const todayLabel = format(new Date(), 'EEEE, MMMM d');

  const handleSettings = () => {
    router.push((isAdmin ? '/(admin)' : '/(app)/profile') as Href);
  };

  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => router.push('/profile-select' as Href)}
        style={styles.left}
        accessibilityRole="button"
        accessibilityLabel="Switch profile"
      >
        <View style={styles.avatarWrap}>
          <Avatar
            name={greetingName}
            imageUrl={activeProfile?.avatarUrl}
            size="sm"
            backgroundColor={activeProfile?.avatarColor ?? undefined}
          />
          {/* Switch-profile affordance — the avatar's been tappable since
              ship, but without an icon overlay users didn't know they could
              switch from here. Sits bottom-right of the avatar in a small
              circular badge. */}
          <View style={styles.switchBadge}>
            <Ionicons name="swap-horizontal" size={10} color={Colors.white} />
          </View>
        </View>
        <View style={styles.text}>
          <Text variant="h3" maxFontSizeMultiplier={Layout.headerTitleMaxFontScale}>
            Hi, {greetingName}
          </Text>
          <Text variant="bodySmall" color={Colors.textSecondary}>
            {todayLabel}
          </Text>
        </View>
      </Pressable>

      <View style={styles.right}>
        <View style={styles.bellWrap}>
          <IconButton
            icon="notifications-outline"
            size={40}
            color={Colors.textPrimary}
            onPress={() => router.push('/(app)/notifications' as Href)}
            accessibilityLabel={
              unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'
            }
          />
          {unreadCount > 0 && <View style={styles.bellDot} />}
        </View>
        <IconButton
          icon="settings-outline"
          size={40}
          color={Colors.textPrimary}
          onPress={handleSettings}
          accessibilityLabel={isAdmin ? 'Household settings' : 'Profile'}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // Opaque so the ScrollView's stickyHeaderIndices keeps scrolled
    // content from bleeding through the header while pinned.
    backgroundColor: Colors.background,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flexShrink: 1,
  },
  avatarWrap: {
    position: 'relative',
  },
  switchBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: Colors.background,
  },
  text: {
    flexShrink: 1,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  bellWrap: {
    position: 'relative',
  },
  bellDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.accent,
    borderWidth: 2,
    borderColor: Colors.background,
  },
});
