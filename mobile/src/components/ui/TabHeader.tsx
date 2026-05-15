import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { format } from 'date-fns';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing } from '../../constants';
import { Avatar } from './Avatar';
import { Chip } from './Chip';
import { IconButton } from './IconButton';
import { Text } from './Text';
import { useProfileStore, useGamificationStore, useNotificationStore } from '../../stores';

export function TabHeader() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const familyStreak = useGamificationStore(s => s.familyStreak);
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
          <Text variant="h3">Hi, {greetingName}</Text>
          <Text variant="bodySmall" color={Colors.textSecondary}>
            {todayLabel}
          </Text>
        </View>
      </Pressable>

      <View style={styles.right}>
        {/* Match the 40px circular IconButton height so the flame is
            vertically centered against the bell + settings icons. */}
        <View style={styles.flameWrap}>
          <Chip variant="warning" size="sm" label={`${familyStreak.currentStreak} 🔥`} />
        </View>
        <View style={styles.bellWrap}>
          <IconButton
            icon="notifications-outline"
            size={40}
            color={Colors.textPrimary}
            onPress={() => router.push('/(app)/notifications' as Href)}
          />
          {unreadCount > 0 && <View style={styles.bellDot} />}
        </View>
        <IconButton
          icon="settings-outline"
          size={40}
          color={Colors.textPrimary}
          onPress={handleSettings}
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
  flameWrap: {
    height: 40,
    justifyContent: 'center',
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
