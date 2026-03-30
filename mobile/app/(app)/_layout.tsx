import { Tabs, useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Colors, Typography } from '../../src/constants';
import { Avatar } from '../../src/components/ui';
import { useProfileStore, useNotificationStore } from '../../src/stores';

export default function AppLayout() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const unreadCount = useNotificationStore(s => s.unreadCount);

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: Colors.primary,
        tabBarInactiveTintColor: Colors.textTertiary,
        tabBarStyle: {
          backgroundColor: Colors.surface,
          borderTopColor: Colors.border,
          borderTopWidth: 1,
        },
        tabBarLabelStyle: {
          fontFamily: Typography.fontFamily.medium,
          fontSize: 11,
        },
        headerStyle: {
          backgroundColor: Colors.surface,
        },
        headerShadowVisible: false,
        headerTitle: () => (
          <Pressable
            onPress={() => router.push('/profile-select' as Href)}
            style={styles.headerLeft}
          >
            <Avatar
              name={activeProfile?.name || '?'}
              imageUrl={activeProfile?.avatarUrl}
              size="sm"
              backgroundColor={activeProfile?.avatarColor ?? undefined}
            />
            <Text style={styles.greeting}>Hi, {activeProfile?.name || 'there'}!</Text>
            <Ionicons name="swap-horizontal" size={16} color={Colors.textTertiary} />
          </Pressable>
        ),
        headerRight: () => (
          <Pressable
            onPress={() => router.push('/(app)/notifications' as Href)}
            style={styles.headerRight}
          >
            <Ionicons name="notifications-outline" size={24} color={Colors.textPrimary} />
            {unreadCount > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            )}
          </Pressable>
        ),
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color }) => <Ionicons name="home" size={24} color={color} />,
        }}
      />
      <Tabs.Screen
        name="chores/index"
        options={{
          tabBarLabel: 'My Chores',
          title: 'My Chores',
          tabBarIcon: ({ color }) => <Ionicons name="checkmark-done" size={24} color={color} />,
        }}
      />
      <Tabs.Screen
        name="calendar/index"
        options={{ href: null, tabBarStyle: { display: 'none' } }}
      />
      <Tabs.Screen
        name="rewards/index"
        options={{
          tabBarLabel: 'Rewards',
          title: 'Rewards',
          tabBarIcon: ({ color }) => <Ionicons name="gift" size={24} color={color} />,
        }}
      />
      <Tabs.Screen
        name="profile/index"
        options={{
          tabBarLabel: 'Profile',
          title: 'Profile',
          tabBarIcon: ({ focused }) =>
            activeProfile ? (
              <View style={[styles.tabAvatar, focused && styles.tabAvatarFocused]}>
                <Avatar
                  name={activeProfile.name}
                  imageUrl={activeProfile.avatarUrl}
                  size="xs"
                  backgroundColor={activeProfile.avatarColor ?? undefined}
                />
              </View>
            ) : (
              <Ionicons
                name="person"
                size={24}
                color={focused ? Colors.primary : Colors.textTertiary}
              />
            ),
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          href: null,
          tabBarStyle: { display: 'none' },
        }}
      />
      {/* Sub-routes: hidden from tab bar + tab bar hidden when active */}
      <Tabs.Screen name="chores/[id]" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen
        name="chores/request"
        options={{ href: null, tabBarStyle: { display: 'none' } }}
      />
      <Tabs.Screen
        name="chores/daily-overview"
        options={{ href: null, tabBarStyle: { display: 'none' } }}
      />
      <Tabs.Screen
        name="calendar/chart"
        options={{ href: null, tabBarStyle: { display: 'none' } }}
      />
      <Tabs.Screen name="rewards/[id]" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen
        name="rewards/history"
        options={{ href: null, tabBarStyle: { display: 'none' } }}
      />
      <Tabs.Screen
        name="profile/badges"
        options={{ href: null, tabBarStyle: { display: 'none' } }}
      />
      <Tabs.Screen
        name="profile/streaks"
        options={{ href: null, tabBarStyle: { display: 'none' } }}
      />
      <Tabs.Screen
        name="profile/leaderboard"
        options={{ href: null, tabBarStyle: { display: 'none' } }}
      />
      <Tabs.Screen
        name="profile/tutorials"
        options={{ href: null, tabBarStyle: { display: 'none' } }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  greeting: {
    ...Typography.h4,
    color: Colors.textPrimary,
  },
  headerRight: {
    marginRight: 16,
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    backgroundColor: Colors.accent,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    color: Colors.white,
    fontSize: 10,
    fontFamily: Typography.fontFamily.bold,
  },
  tabAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  tabAvatarFocused: {
    borderColor: Colors.primary,
  },
});
