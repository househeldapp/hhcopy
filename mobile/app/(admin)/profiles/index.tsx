import { View, StyleSheet, ScrollView, Pressable } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useProfileStore } from '../../../src/stores';
import { Avatar, Badge, Button, EmptyState, ScreenHero, Text } from '../../../src/components/ui';
import { AdminLockButton } from '../../../src/components/AdminLockButton';
import { Profile } from '../../../src/types';
import { sortProfilesParentsFirst } from '../../../src/utils/sortProfiles';

export default function ManageProfiles() {
  const router = useRouter();
  const { profiles: rawProfiles } = useProfileStore();
  const profiles = sortProfilesParentsFirst(rawProfiles);

  const handleProfilePress = (profile: Profile) => {
    router.push({
      pathname: '/(app)/profile/edit',
      params: { id: profile.id },
    } as unknown as Href);
  };

  const handleAddProfile = () => {
    router.push('/(auth)/create-profile' as Href);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScreenHero
        title="Manage Profiles"
        onBack={() => router.back()}
        trailing={
          <>
            <Pressable
              onPress={handleAddProfile}
              accessibilityRole="button"
              accessibilityLabel="Add profile"
              style={styles.headerAddButton}
            >
              <Ionicons name="add" size={24} color={Colors.primary} />
            </Pressable>
            <AdminLockButton />
          </>
        }
      />

      {profiles.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title="No profiles yet"
          message="Tap + to add your first family member!"
        />
      ) : (
        <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
          {profiles.map(profile => (
            <Pressable
              key={profile.id}
              style={({ pressed }) => [styles.profileItem, pressed && styles.profileItemPressed]}
              onPress={() => handleProfilePress(profile)}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${profile.name}`}
            >
              <Avatar
                name={profile.name}
                imageUrl={profile.avatarUrl}
                size="md"
                backgroundColor={profile.avatarColor}
              />
              <View style={styles.profileInfo}>
                <Text variant="body" weight="semiBold">
                  {profile.name}
                </Text>
                <Badge label={profile.role === 'admin' ? 'Parent' : 'Child'} size="sm" />
              </View>
              <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
            </Pressable>
          ))}
        </ScrollView>
      )}

      <View style={styles.bottomButton}>
        <Button title="Add Profile" variant="primary" fullWidth onPress={handleAddProfile} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  headerAddButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
    gap: Spacing.xs,
  },
  profileItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    gap: Spacing.sm,
    ...Shadows.sm,
  },
  profileItemPressed: {
    opacity: 0.85,
  },
  profileInfo: {
    flex: 1,
    gap: 2,
  },
  bottomButton: {
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
  },
});
