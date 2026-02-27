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
          <View style={styles.headerLeft}>
            <Avatar name={activeProfile?.name || '?'} imageUrl={null} size="sm" />
            <Text style={styles.greeting}>Hi, {activeProfile?.name || 'there'}!</Text>
          </View>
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
        options={{
          tabBarLabel: 'Calendar',
          title: 'Calendar',
          headerShown: false,
          tabBarIcon: ({ color }) => <Ionicons name="calendar" size={24} color={color} />,
        }}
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
          tabBarIcon: ({ color }) => <Ionicons name="person" size={24} color={color} />,
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          href: null,
        }}
      />
      {/* Hide sub-routes from tab bar */}
      <Tabs.Screen name="chores/[id]" options={{ href: null }} />
      <Tabs.Screen name="chores/request" options={{ href: null }} />
      <Tabs.Screen name="chores/daily-overview" options={{ href: null }} />
      <Tabs.Screen name="calendar/chart" options={{ href: null }} />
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
});
