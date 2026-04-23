import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { View, StyleSheet } from 'react-native';
import { Colors, Typography } from '../../src/constants';
import { Avatar } from '../../src/components/ui';
import { useProfileStore } from '../../src/stores';

export default function AppLayout() {
  const activeProfile = useProfileStore(s => s.activeProfile);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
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
        name="chores/daily-overview"
        options={{ href: null, tabBarStyle: { display: 'none' } }}
      />
      <Tabs.Screen
        name="chores/request"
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
