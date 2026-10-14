import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  StatusBar,
  Pressable,
  FlatList,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useRouter, useLocalSearchParams, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Spacing, BorderRadius } from '../../../src/constants';
import { useProfileStore } from '../../../src/stores';
import { apiErrorAlert, showAlert } from '../../../src/utils/apiErrorAlert';
import { pickImage } from '../../../src/utils/pickImage';
import {
  Button,
  ConfirmDialog,
  TextInput,
  PinInput,
  Toast,
  CachedImage,
} from '../../../src/components/ui';
import { Role } from '../../../src/types';
import { AVATAR_PALETTE } from '../../../src/constants/avatarPalette';
import { useUnsavedChangesGuard } from '../../../src/hooks';
import * as auth from '../../../src/services/auth';
import { refreshProfilesFromServer } from '../../../src/stores/profileRefresh';
import { PinLockoutError, formatLockoutMessage } from '../../../src/utils/pinLockout';
import { goBackOrFallback } from '../../../src/utils/backNav';

const AVATAR_COLORS = AVATAR_PALETTE;

export default function EditProfile() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  // History-back with a Profile-tab fallback (deep link / cold start) —
  // also the post-save/post-delete return path.
  const goBack = () => goBackOrFallback(router, '/(app)/profile' as Href);
  const { profiles, updateProfile, deleteProfile } = useProfileStore();

  const profile = profiles.find(p => p.id === id);
  // Sweep S-06/S-10: a kid's session never offers role changes or profile
  // deletion. The server refuses both anyway; this keeps the controls out of
  // reach instead of ending in a refusal.
  const kidSession = useProfileStore(s => s.activeProfile?.role === 'member');

  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('admin');
  const [avatarImageUri, setAvatarImageUri] = useState<string | null>(null);
  const [selectedAvatarColor, setSelectedAvatarColor] = useState<string | null>(null);
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [pinAction, setPinAction] = useState<'idle' | 'verify' | 'new' | 'confirm'>('idle');
  const [newPinValue, setNewPinValue] = useState('');
  const [pinError, setPinError] = useState<string | undefined>(undefined);
  const [pinToastVisible, setPinToastVisible] = useState(false);
  const [pinToastMessage, setPinToastMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);

  useEffect(() => {
    if (profile) {
      setName(profile.name);
      setRole(profile.role);
      setAvatarImageUri(profile.avatarUrl);
      setSelectedAvatarColor(profile.avatarColor ?? null);
      setDateOfBirth(profile.dateOfBirth);
    }
  }, [profile]);

  // Editable fields shallow-compared to the original profile prop. The
  // hook intercepts back-navigation while isDirty is true.
  const isDirty =
    !!profile &&
    !saving &&
    (name !== profile.name ||
      role !== profile.role ||
      avatarImageUri !== profile.avatarUrl ||
      (selectedAvatarColor ?? null) !== (profile.avatarColor ?? null));
  useUnsavedChangesGuard(isDirty);

  if (!profile) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.header}>
          <Pressable
            onPress={goBack}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
          </Pressable>
          <Text style={styles.headerTitle}>Edit Profile</Text>
          <View style={styles.headerSpacer} />
        </View>
        <View style={styles.notFound}>
          <Text style={styles.notFoundText}>Profile not found</Text>
        </View>
      </SafeAreaView>
    );
  }

  const formattedDob = (() => {
    if (!dateOfBirth) return '';
    const date = new Date(dateOfBirth);
    if (isNaN(date.getTime())) return dateOfBirth;
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const day = String(date.getUTCDate()).padStart(2, '0');
    const year = date.getUTCFullYear();
    return `${month}/${day}/${year}`;
  })();

  // Both sources go through the shared picker util, which keeps
  // `allowsEditing` off the library branch (iOS legacy-picker trigger — the
  // "Choose from Gallery does nothing" bug). Launched from DIRECT buttons,
  // never an ActionSheet action: the modal dismiss races the iOS picker
  // presentation and the library picker fails silently.
  const handlePickImage = (source: 'camera' | 'library') => async () => {
    let uri: string | null = null;
    try {
      uri = await pickImage(source, { telemetryCategory: 'profile.avatar', quality: 0.8 });
    } catch {
      showAlert('Error', 'Could not open the image picker. Please try again.');
      return;
    }
    if (!uri) return;
    setAvatarImageUri(uri);
    setSelectedAvatarColor(null);
  };

  const handleColorSelect = (color: string) => {
    setSelectedAvatarColor(color);
    setAvatarImageUri(null);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      showAlert('Validation Error', 'Name is required.');
      return;
    }

    // Last-admin guard: prevent demoting the only remaining parent.
    if (role === 'member' && profile.role === 'admin') {
      const remainingAdmins = profiles.filter(p => p.role === 'admin' && p.id !== profile.id);
      if (remainingAdmins.length === 0) {
        showAlert(
          'Cannot demote last admin',
          'There must be at least one parent in the household. Add another parent first.'
        );
        return;
      }
    }

    setSaving(true);
    try {
      // Upload BEFORE the save, and only touch the avatar when it actually
      // changed — same three-way as the reward editor (rewards/edit/[id].tsx):
      //   - fresh local pick (not an http URL) → upload → send the new key
      //   - existing avatar removed (color chosen) → send "" to clear
      //   - unchanged (still the server-signed URL) → omit avatarKey entirely
      // Sending the picker's file:// uri straight to the save is the bug this
      // replaces: Profile.avatar_url is a URLField → 400 "Enter a valid URL."
      let avatarKey: string | undefined;
      if (avatarImageUri && !avatarImageUri.startsWith('http')) {
        avatarKey = await auth.uploadProfileAvatar(avatarImageUri);
      } else if (avatarImageUri === null && profile.avatarUrl !== null) {
        avatarKey = '';
      }
      await updateProfile(profile.id, {
        name: name.trim(),
        role,
        // Local preview uri for the optimistic store update; the KEY above is
        // what actually persists.
        avatarUrl: avatarImageUri,
        ...(avatarKey !== undefined ? { avatarKey } : {}),
        avatarColor: selectedAvatarColor ?? undefined,
      });
      goBack();
    } catch (err) {
      apiErrorAlert(err, 'Could not save profile');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => setDeleteConfirmVisible(true);

  const handleDeleteConfirm = async () => {
    setDeleteConfirmVisible(false);
    setDeleting(true);
    try {
      // Server-first compliance deletion (delete_profile_data: guards, S3
      // photo sweep, audited cascade). Throws on rejection — e.g. the
      // backend's last-admin guard — so we never locally remove a profile
      // the server still has.
      const wasActive = useProfileStore.getState().activeProfile?.id === profile.id;
      await deleteProfile(profile.id);
      // Sweep S-11: deleting the profile in use left the app running as a
      // ghost ("Hi, there", the deleted avatar, its actions). Nobody is using
      // the app any more — back to choosing a profile.
      if (wasActive) {
        router.replace('/profile-select' as Href);
      } else {
        goBack();
      }
      // Symmetric refresh: re-sync household profiles from the server so
      // profile-select and parent surfaces reflect the confirmed deletion.
      void refreshProfilesFromServer();
    } catch (err) {
      setDeleting(false);
      apiErrorAlert(err, 'Could not delete profile');
    }
  };

  // Labelled because these are the ONLY affordance that clears a photo avatar
  // (handleColorSelect nulls the image) — an unlabelled swatch leaves that
  // action unreachable with a screen reader. The palette has no colour names,
  // so the 1-based position is what a user can actually act on.
  const renderAvatarItem = ({ item, index }: { item: string; index: number }) => {
    const isSelected = selectedAvatarColor === item;
    return (
      <Pressable
        onPress={() => handleColorSelect(item)}
        accessibilityRole="button"
        accessibilityLabel={`Avatar color ${index + 1}`}
        accessibilityState={{ selected: isSelected }}
        style={[
          styles.avatarCircle,
          { backgroundColor: item },
          isSelected && styles.avatarSelected,
        ]}
      >
        {isSelected && <Ionicons name="checkmark" size={20} color={Colors.white} />}
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable
          onPress={goBack}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Edit Profile</Text>
        <View style={styles.headerSpacer} />
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Avatar preview. The photo/fallback lives inside a dedicated
              clipping circle (overflow hidden — same discipline as
              ui/Avatar.tsx) so the crop edge is clean; the camera badge
              stays a sibling so the clip can't cut it off. */}
          <View style={styles.avatarPreviewWrapper}>
            <View style={styles.avatarPreviewClip}>
              {avatarImageUri ? (
                // CachedImage keys its disk cache on the S3 path with the
                // query stripped, so the rotating `X-Amz-*` on each freshly
                // signed avatar URL doesn't miss the cache on every remount.
                // No resizeMode: it's deprecated on expo-image and both
                // backends already default to cover (matches every other
                // CachedImage call site).
                <CachedImage source={{ uri: avatarImageUri }} style={styles.avatarPreviewImage} />
              ) : (
                <View
                  style={[
                    styles.avatarPreviewFallback,
                    {
                      backgroundColor: selectedAvatarColor ?? Colors.surfaceSecondary,
                    },
                  ]}
                >
                  {name.trim() ? (
                    <Text style={styles.avatarPreviewInitial}>
                      {name.trim().charAt(0).toUpperCase()}
                    </Text>
                  ) : (
                    <Ionicons name="person" size={40} color={Colors.textTertiary} />
                  )}
                </View>
              )}
            </View>
            <View style={styles.cameraOverlay} importantForAccessibility="no-hide-descendants">
              <Ionicons name="camera" size={16} color={Colors.white} />
            </View>
          </View>

          {/* Direct source buttons — NOT an ActionSheet. Launching the picker
              from an ActionSheet action races the iOS modal dismiss and the
              gallery fails silently; matches the working reward surfaces. */}
          <View style={styles.imageButtonRow}>
            <Pressable
              style={styles.imageButton}
              onPress={handlePickImage('camera')}
              accessibilityRole="button"
              accessibilityLabel="Take photo"
            >
              <Ionicons name="camera-outline" size={18} color={Colors.primary} />
              <Text style={styles.imageButtonText}>Take Photo</Text>
            </Pressable>
            <Pressable
              style={styles.imageButton}
              onPress={handlePickImage('library')}
              accessibilityRole="button"
              accessibilityLabel="Choose from gallery"
            >
              <Ionicons name="images-outline" size={18} color={Colors.primary} />
              <Text style={styles.imageButtonText}>Choose from Gallery</Text>
            </Pressable>
          </View>

          {/* Name input */}
          <TextInput label="Name" value={name} onChangeText={setName} placeholder="Enter name" />

          {/* Avatar color picker */}
          <View style={styles.sectionGap}>
            <Text style={styles.fieldLabel}>Avatar Color</Text>
            <FlatList
              data={AVATAR_COLORS}
              renderItem={renderAvatarItem}
              keyExtractor={item => item}
              numColumns={4}
              columnWrapperStyle={styles.avatarRow}
              scrollEnabled={false}
              contentContainerStyle={styles.avatarGrid}
            />
          </View>

          {/* Role selector */}
          {!kidSession && (
            <View style={styles.sectionGap}>
              <Text style={styles.fieldLabel}>Role</Text>
              <View style={styles.roleRow}>
                <Pressable
                  onPress={() => setRole('admin')}
                  style={[
                    styles.roleButton,
                    role === 'admin' ? styles.roleButtonSelected : styles.roleButtonUnselected,
                  ]}
                >
                  <Text
                    style={[
                      styles.roleText,
                      role === 'admin' ? styles.roleTextSelected : styles.roleTextUnselected,
                    ]}
                  >
                    Parent
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    // Last-admin guard: surface immediately on tap, don't flip the toggle.
                    if (profile.role === 'admin') {
                      const remainingAdmins = profiles.filter(
                        p => p.role === 'admin' && p.id !== profile.id
                      );
                      if (remainingAdmins.length === 0) {
                        showAlert(
                          'Cannot change role',
                          'There must be at least one parent in your household.'
                        );
                        return;
                      }
                    }
                    setRole('member');
                  }}
                  style={[
                    styles.roleButton,
                    role === 'member' ? styles.roleButtonSelected : styles.roleButtonUnselected,
                  ]}
                >
                  <Text
                    style={[
                      styles.roleText,
                      role === 'member' ? styles.roleTextSelected : styles.roleTextUnselected,
                    ]}
                  >
                    Child
                  </Text>
                </Pressable>
              </View>
            </View>
          )}

          {/* Date of Birth (read-only) */}
          <View style={styles.sectionGap}>
            <Text style={styles.fieldLabel}>Date of Birth</Text>
            <View style={styles.readOnlyField}>
              <Text style={styles.readOnlyText}>{formattedDob || 'Not set'}</Text>
            </View>
          </View>

          {/* PIN Protection */}
          <View style={styles.sectionGap}>
            <Text style={styles.fieldLabel}>PIN Protection</Text>
            {pinAction === 'idle' ? (
              <View style={styles.pinStatusRow}>
                <Text style={styles.pinStatusText}>{profile.hasPinSet ? 'ON ✓' : 'OFF'}</Text>
                {profile.hasPinSet ? (
                  <View style={styles.pinActions}>
                    <Pressable
                      onPress={() => {
                        setPinAction('verify');
                        setNewPinValue('change');
                        setPinError(undefined);
                      }}
                    >
                      <Text style={styles.pinActionText}>Change PIN</Text>
                    </Pressable>
                    {profile.role !== 'admin' && (
                      <Pressable
                        onPress={() => {
                          setPinAction('verify');
                          setNewPinValue('remove');
                          setPinError(undefined);
                        }}
                      >
                        <Text style={styles.pinRemoveText}>Remove PIN</Text>
                      </Pressable>
                    )}
                  </View>
                ) : (
                  <Pressable
                    onPress={() => {
                      setPinAction('new');
                      setPinError(undefined);
                    }}
                  >
                    <Text style={styles.pinActionText}>Set a PIN</Text>
                  </Pressable>
                )}
              </View>
            ) : (
              <View style={styles.pinFlowSection}>
                <Text style={styles.pinFlowHeading}>
                  {pinAction === 'verify'
                    ? 'Enter current PIN (or master PIN)'
                    : pinAction === 'new'
                      ? 'Enter new PIN'
                      : 'Confirm new PIN'}
                </Text>
                <PinInput
                  key={`pin-${pinAction}`}
                  onComplete={async pin => {
                    if (pinAction === 'verify') {
                      // Backend verify accepts profile PIN OR master PIN as override.
                      let ok = false;
                      try {
                        ok = await auth.verifyProfilePin(profile.id, pin);
                      } catch (e) {
                        if (e instanceof PinLockoutError) {
                          setPinError(formatLockoutMessage(e.retryAfterSeconds));
                          return;
                        }
                        // Offline / dev fallback only — local validators have no
                        // master_pin / pin in production (backend never returns them).
                        ok =
                          useProfileStore.getState().validateProfilePin(profile.id, pin) ||
                          useProfileStore.getState().validateMasterPin(pin);
                      }
                      // Bryson #7 (additive): the signed-in admin's PERSONAL
                      // PIN also passes this gate — tried only after the
                      // target/master check failed, same lockout discipline.
                      if (!ok) {
                        const active = useProfileStore.getState().activeProfile;
                        if (
                          active &&
                          active.role === 'admin' &&
                          active.hasPinSet &&
                          active.id !== profile.id
                        ) {
                          try {
                            ok = await auth.verifyProfilePin(active.id, pin);
                          } catch (e) {
                            if (e instanceof PinLockoutError) {
                              setPinError(formatLockoutMessage(e.retryAfterSeconds));
                              return;
                            }
                            ok = false;
                          }
                        }
                      }
                      if (ok) {
                        setPinError(undefined);
                        if (newPinValue === 'remove') {
                          try {
                            await useProfileStore.getState().removeProfilePin(profile.id);
                            setPinAction('idle');
                            setPinToastMessage('PIN removed');
                            setPinToastVisible(true);
                          } catch (err) {
                            apiErrorAlert(err, 'Could not remove PIN');
                          }
                        } else {
                          setNewPinValue('');
                          setPinAction('new');
                        }
                      } else {
                        setPinError('Incorrect PIN');
                      }
                    } else if (pinAction === 'new') {
                      setNewPinValue(pin);
                      setPinError(undefined);
                      setPinAction('confirm');
                    } else if (pinAction === 'confirm') {
                      if (pin === newPinValue) {
                        try {
                          await useProfileStore.getState().setProfilePin(profile.id, pin);
                          setPinAction('idle');
                          setNewPinValue('');
                          setPinToastMessage('PIN updated');
                          setPinToastVisible(true);
                        } catch (err) {
                          apiErrorAlert(err, 'Could not save PIN');
                        }
                      } else {
                        setPinError('PINs do not match');
                      }
                    }
                  }}
                  error={pinError}
                />
                <Pressable
                  onPress={() => {
                    setPinAction('idle');
                    setNewPinValue('');
                    setPinError(undefined);
                  }}
                >
                  <Text style={styles.pinCancelText}>Cancel</Text>
                </Pressable>
              </View>
            )}
          </View>

          {/* Save button */}
          <View style={styles.buttonWrapper}>
            <Button
              title={saving ? 'Saving…' : 'Save Changes'}
              onPress={handleSave}
              variant="primary"
              fullWidth
              disabled={saving}
            />
          </View>

          {/* Delete button */}
          {!kidSession && (
            <View style={styles.deleteWrapper}>
              <Pressable
                onPress={handleDelete}
                style={styles.deleteButton}
                disabled={deleting}
                accessibilityLabel="Delete Profile"
                accessibilityState={{ disabled: deleting }}
              >
                <Ionicons name="trash-outline" size={18} color={Colors.error} />
                <Text style={styles.deleteText}>{deleting ? 'Deleting…' : 'Delete Profile'}</Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <Toast
        message={pinToastMessage}
        type="success"
        visible={pinToastVisible}
        onHide={() => setPinToastVisible(false)}
      />
      <ConfirmDialog
        visible={deleteConfirmVisible}
        title="Delete Profile"
        message={`Are you sure you want to delete "${profile.name}"? This permanently removes their profile and all of their data — chores, points, rewards, and photos. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteConfirmVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  flex: {
    flex: 1,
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
    fontSize: 18,
    lineHeight: 24,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 44,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.lg,
  },
  notFound: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  notFoundText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textSecondary,
  },
  // Avatar preview
  avatarPreviewWrapper: {
    alignSelf: 'center',
    marginBottom: Spacing.md,
  },
  // Mirrors the reward surfaces' image button row (rewards/create.tsx).
  imageButtonRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  imageButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  imageButtonText: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.primary,
  },
  avatarPreviewClip: {
    width: 96,
    height: 96,
    borderRadius: BorderRadius.circle,
    overflow: 'hidden',
  },
  avatarPreviewImage: {
    width: '100%',
    height: '100%',
  },
  avatarPreviewFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarPreviewInitial: {
    fontSize: 36,
    color: Colors.white,
    fontFamily: 'Nunito_700Bold',
  },
  cameraOverlay: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: Colors.background,
  },
  sectionGap: {
    marginTop: Spacing.md,
  },
  fieldLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textSecondary,
    marginBottom: Spacing.xs,
  },
  // Avatar grid. The FlatList is a UIScrollView, which clips to its bounds;
  // the selected swatch scales 1.1× (52 → 57.2px, ±2.6px past its cell), so
  // edge cells need this inset or the black selection ring gets flat-cut at
  // the grid boundary. Keep padding > the scale overflow.
  avatarGrid: {
    gap: Spacing.xs,
    padding: Spacing.xxs,
  },
  avatarRow: {
    gap: Spacing.xs,
  },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    maxWidth: 52,
  },
  avatarSelected: {
    borderWidth: 3,
    borderColor: Colors.textPrimary,
    transform: [{ scale: 1.1 }],
  },
  // Role selector
  roleRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  roleButton: {
    flex: 1,
    height: 44,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleButtonSelected: {
    backgroundColor: Colors.primary,
  },
  roleButtonUnselected: {
    backgroundColor: Colors.surfaceSecondary,
  },
  roleText: {
    fontSize: 16,
    lineHeight: 20,
    fontFamily: 'Nunito_600SemiBold',
  },
  roleTextSelected: {
    color: Colors.white,
  },
  roleTextUnselected: {
    color: Colors.textSecondary,
  },
  // Read-only field
  readOnlyField: {
    height: 48,
    backgroundColor: Colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
    justifyContent: 'center',
  },
  readOnlyText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textSecondary,
  },
  // Buttons
  buttonWrapper: {
    marginTop: Spacing.lg,
  },
  deleteWrapper: {
    marginTop: Spacing.md,
    alignItems: 'center',
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    gap: Spacing.xs,
  },
  deleteText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.error,
  },
  pinStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  pinStatusText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
  },
  pinActions: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  pinActionText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.primary,
  },
  pinRemoveText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.error,
  },
  pinFlowSection: {
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
  },
  pinFlowHeading: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textSecondary,
  },
  pinCancelText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textTertiary,
  },
});
