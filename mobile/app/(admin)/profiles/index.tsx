import { View, Text, StyleSheet, ScrollView, StatusBar, Pressable } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useProfileStore } from '../../../src/stores';
import { Avatar, Badge, EmptyState } from '../../../src/components/ui';
import { Profile } from '../../../src/types';

export default function ManageProfiles() {
  const router = useRouter();
  const { profiles } = useProfileStore();

  const handleProfilePress = (profile: Profile) => {
    router.push({
      pathname: '/(admin)/profiles/edit',
      params: { id: profile.id },
    } as unknown as Href);
  };

  const handleAddProfile = () => {
    router.push('/(auth)/create-profile' as Href);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Manage Profiles</Text>
        <Pressable onPress={handleAddProfile} style={styles.addButton}>
          <Ionicons name="add" size={24} color={Colors.primary} />
        </Pressable>
      </View>

      {profiles.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title="No profiles yet"
          message="Tap + to add your first family member!"
        />
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {profiles.map(profile => (
            <Pressable
              key={profile.id}
              style={styles.profileItem}
              onPress={() => handleProfilePress(profile)}
            >
              <Avatar
                name={profile.name}
                imageUrl={profile.avatarUrl}
                size="md"
                backgroundColor={profile.avatarColor}
              />
              <View style={styles.profileInfo}>
                <Text style={styles.profileName}>{profile.name}</Text>
                <Badge
                  label={profile.role === 'admin' ? 'Parent' : 'Child'}
                  size="sm"
                />
              </View>
              <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
            </Pressable>
          ))}
        </ScrollView>
      )}

      <View style={styles.bottomButton}>
        <Pressable style={styles.addProfileButton} onPress={handleAddProfile}>
          <Ionicons name="person-add" size={20} color={Colors.white} />
          <Text style={styles.addProfileButtonText}>Add Profile</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
  },
  headerTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  addButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  list: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  profileItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    ...Shadows.sm,
  },
  profileInfo: {
    flex: 1,
    marginLeft: Spacing.sm,
  },
  profileName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  bottomButton: {
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  addProfileButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    minHeight: 48,
    paddingHorizontal: Spacing.md,
    gap: Spacing.xs,
  },
  addProfileButtonText: {
    ...Typography.button,
    color: Colors.white,
  },
});
