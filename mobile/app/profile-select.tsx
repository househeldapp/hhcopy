import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  Image,
  FlatList,
  Pressable,
  StyleSheet,
  Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Colors, Typography, Spacing } from '../src/constants';
import { useAuthStore, useProfileStore, useNotificationStore } from '../src/stores';
import { ProfileAvatar } from '../src/components/profile/ProfileAvatar';
import { PushPermissionPrompt } from '../src/components/notifications/PushPermissionPrompt';
import type { Profile } from '../src/types';

const ITEM_WIDTH = 140;
const { width: SCREEN_WIDTH } = Dimensions.get('window');

export default function ProfileSelect() {
  const router = useRouter();
  const authStore = useAuthStore();
  const profileStore = useProfileStore();
  const notificationStore = useNotificationStore();

  const [showNotificationPrompt, setShowNotificationPrompt] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState<Profile | null>(null);
  // Track which profiles have seen the notification prompt locally
  const [seenPromptIds, setSeenPromptIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    profileStore.loadMockData();
    notificationStore.loadMockData();
  }, []);

  const navigateToApp = useCallback(() => {
    router.replace('/(app)' as Href);
  }, [router]);

  const handleProfilePress = useCallback(
    (profile: Profile) => {
      profileStore.setActiveProfile(profile);
      setSelectedProfile(profile);

      const hasSeenPrompt =
        profile.hasSeenNotificationPrompt || seenPromptIds.has(profile.id);

      if (!hasSeenPrompt) {
        setShowNotificationPrompt(true);
      } else {
        router.replace('/(app)' as Href);
      }
    },
    [profileStore, seenPromptIds, router],
  );

  const handleEnableNotifications = useCallback(() => {
    if (selectedProfile) {
      setSeenPromptIds((prev) => new Set(prev).add(selectedProfile.id));
    }
    setShowNotificationPrompt(false);
    navigateToApp();
  }, [selectedProfile, navigateToApp]);

  const handleDismissNotifications = useCallback(() => {
    if (selectedProfile) {
      setSeenPromptIds((prev) => new Set(prev).add(selectedProfile.id));
    }
    setShowNotificationPrompt(false);
    navigateToApp();
  }, [selectedProfile, navigateToApp]);

  const handleManageProfiles = useCallback(() => {
    router.push('/(admin)' as Href);
  }, [router]);

  const handleLogout = useCallback(() => {
    authStore.logout();
    router.replace('/(auth)/login' as Href);
  }, [authStore, router]);

  const renderProfileItem = useCallback(
    ({ item }: { item: Profile }) => (
      <View style={styles.profileItem}>
        <ProfileAvatar
          profile={item}
          size="lg"
          onPress={() => handleProfilePress(item)}
        />
      </View>
    ),
    [handleProfilePress],
  );

  const keyExtractor = useCallback((item: Profile) => item.id, []);

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Logo */}
        <Image
          source={require('../assets/images/househeld-logo.png')}
          style={styles.logo}
          resizeMode="contain"
        />

        {/* Heading */}
        <Text style={styles.heading}>Who's using HouseHeld?</Text>

        {/* Profile Grid */}
        <FlatList
          data={profileStore.profiles}
          renderItem={renderProfileItem}
          keyExtractor={keyExtractor}
          numColumns={2}
          scrollEnabled={false}
          columnWrapperStyle={styles.columnWrapper}
          contentContainerStyle={styles.listContent}
          style={styles.list}
        />

        {/* Bottom Links */}
        <View style={styles.bottomSection}>
          <Pressable onPress={handleManageProfiles}>
            <Text style={styles.manageProfilesText}>Manage Profiles</Text>
          </Pressable>

          <Pressable onPress={handleLogout} style={styles.logoutButton}>
            <Text style={styles.logoutText}>Log Out</Text>
          </Pressable>
        </View>
      </View>

      {/* Notification Prompt Modal */}
      <PushPermissionPrompt
        visible={showNotificationPrompt}
        onEnable={handleEnableNotifications}
        onDismiss={handleDismissNotifications}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
  },
  logo: {
    width: 80,
    height: 80,
    marginBottom: Spacing.md,
  },
  heading: {
    ...Typography.h2,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  list: {
    marginTop: Spacing.lg,
    flexGrow: 0,
  },
  columnWrapper: {
    gap: Spacing.md,
    justifyContent: 'center',
  },
  listContent: {
    gap: Spacing.md,
  },
  profileItem: {
    width: ITEM_WIDTH,
    alignItems: 'center',
  },
  bottomSection: {
    marginTop: Spacing.xl,
    alignItems: 'center',
  },
  manageProfilesText: {
    ...Typography.body,
    color: Colors.primary,
    textAlign: 'center',
  },
  logoutButton: {
    marginTop: Spacing.sm,
  },
  logoutText: {
    ...Typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
});
