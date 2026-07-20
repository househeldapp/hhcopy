import { useEffect } from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { View, StyleSheet } from 'react-native';
import { Colors } from '../../src/constants';
import { Avatar, CustomTabBar } from '../../src/components/ui';
import { useProfileStore } from '../../src/stores';
import { registerActiveProfileForPush } from '../../src/services/push';

export default function AppLayout() {
  const activeProfile = useProfileStore(s => s.activeProfile);

  // Register this device for push on every authenticated entry — decoupled
  // from the notifications_enabled preference (registration is a device
  // capability, not a preference). Session-deduped inside the helper, so this
  // effect re-running on profile switch / re-render is safe.
  useEffect(() => {
    if (activeProfile?.id) {
      void registerActiveProfileForPush(activeProfile.id);
    }
  }, [activeProfile?.id]);

  return (
    // backBehavior="fullHistory": every (app) screen is a (mostly hidden) tab
    // of this ONE flat Tabs navigator, so tab history IS screen history.
    // Without it, GO_BACK degrades to TabRouter's default 'firstRoute' and
    // every back inside the member app jumps to Home/Dashboard
    // (docs/sweeps/BACK_NAV_HOLISTIC_RECON.md). fullHistory retraces the
    // actual visited sequence and bubbles to the root stack when exhausted
    // (e.g. notification-settings entered from profile-select).
    <Tabs
      backBehavior="fullHistory"
      tabBar={props => <CustomTabBar {...props} />}
      screenOptions={{
        headerShown: false,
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
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'checkmark-done' : 'checkmark-done-outline'}
              size={24}
              color={color}
            />
          ),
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
      <Tabs.Screen name="profile/edit" options={{ href: null, tabBarStyle: { display: 'none' } }} />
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
      <Tabs.Screen
        name="notification-settings"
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
