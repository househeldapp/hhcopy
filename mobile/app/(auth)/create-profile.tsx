import React, { useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  ScrollView,
  Pressable,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, Href } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Colors, Typography, Spacing, BorderRadius } from '../../src/constants';
import { Button, TextInput, PinInput, DateWheelPicker } from '../../src/components/ui';
import { useAuthStore, useProfileStore } from '../../src/stores';
import { pendingRegistration } from '../../src/services/pendingRegistration';
import { Profile, Role } from '../../src/types';

const AVATAR_COLORS = [
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#84CC16',
  '#22C55E',
  '#06B6D4',
  '#3B82F6',
  '#6366F1',
  '#8B5CF6',
  '#EC4899',
  '#F43F5E',
  '#14B8A6',
  '#0EA5E9',
  '#A855F7',
  '#D946EF',
  '#FB923C',
];

function isUnder13(dobString: string): boolean {
  const dob = new Date(dobString);
  if (isNaN(dob.getTime())) return false;
  const today = new Date();
  const age = today.getFullYear() - dob.getFullYear();
  const monthDiff = today.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
    return age - 1 < 13;
  }
  return age < 13;
}

function parseDateString(input: string): Date | null {
  // Expect MM/DD/YYYY
  const parts = input.split('/');
  if (parts.length !== 3) return null;
  const month = parseInt(parts[0], 10);
  const day = parseInt(parts[1], 10);
  const year = parseInt(parts[2], 10);
  if (
    isNaN(month) ||
    isNaN(day) ||
    isNaN(year) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    year < 1900 ||
    year > new Date().getFullYear()
  ) {
    return null;
  }
  const date = new Date(year, month - 1, day);
  // Verify the date is valid (handles things like Feb 30)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

export default function CreateProfile() {
  const router = useRouter();
  const addProfile = useProfileStore(s => s.addProfile);

  const [name, setName] = useState('');
  const [selectedAvatarIndex, setSelectedAvatarIndex] = useState<number | null>(null);
  const [avatarImageUri, setAvatarImageUri] = useState<string | null>(null);
  const [dobText, setDobText] = useState('');
  const [dobDate, setDobDate] = useState<Date>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 10);
    return d;
  });

  const pickImage = (source: 'camera' | 'library') => async () => {
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Permission Needed', 'Camera access is required to take a photo.');
          return;
        }
      }
      const picker =
        source === 'camera' ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
      const result = await picker({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        setAvatarImageUri(result.assets[0].uri);
      }
    } catch {
      Alert.alert('Error', 'Could not open the image picker. Please try again.');
    }
  };

  const handleAvatarPress = () => {
    Alert.alert('Profile Photo', 'Choose a source', [
      { text: 'Take Photo', onPress: pickImage('camera') },
      { text: 'Choose from Gallery', onPress: pickImage('library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const [role, setRole] = useState<Role>('admin');
  const [pinEnabled, setPinEnabled] = useState(false);
  const [profilePin, setProfilePin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [coppaConsent, setCoppaConsent] = useState(false);
  const [addedProfiles, setAddedProfiles] = useState<Profile[]>([]);
  const [showSuccess, setShowSuccess] = useState(false);
  const [lastAddedName, setLastAddedName] = useState('');
  const [attempted, setAttempted] = useState(false);

  const parsedDate = parseDateString(dobText);
  const dobIso = parsedDate ? parsedDate.toISOString().split('T')[0] : null;
  const under13 = dobIso ? isUnder13(dobIso) : false;

  const nameError = attempted && name.trim().length === 0 ? 'Name is required' : undefined;

  const hasAvatar = avatarImageUri !== null || selectedAvatarIndex !== null;
  const avatarError = attempted && !hasAvatar ? 'Please choose an avatar' : undefined;

  const dobError = attempted && !parsedDate ? 'Please enter a valid date (MM/DD/YYYY)' : undefined;

  const pinRequired = pinEnabled || role === 'admin';
  const pinMismatch =
    attempted &&
    pinRequired &&
    profilePin.length === 4 &&
    confirmPin.length === 4 &&
    profilePin !== confirmPin;
  const pinLengthError =
    attempted && pinRequired && (profilePin.length !== 4 || confirmPin.length !== 4)
      ? 'PIN must be 4 digits'
      : undefined;

  const coppaError =
    attempted && under13 && !coppaConsent
      ? 'Parental consent is required for users under 13'
      : undefined;

  const handleAddMember = () => {
    setAttempted(true);

    const isNameValid = name.trim().length > 0;
    const isAvatarValid = hasAvatar;
    const isDobValid = parsedDate !== null;
    const isCoppaValid = !under13 || coppaConsent;
    const pinRequired = pinEnabled || role === 'admin';
    const isPinValid = !pinRequired || (profilePin.length === 4 && profilePin === confirmPin);

    if (isNameValid && isAvatarValid && isDobValid && isCoppaValid && isPinValid) {
      const profile: Profile = {
        id: `p-new-${Date.now()}`,
        name: name.trim(),
        role,
        avatarUrl: avatarImageUri,
        avatarIndex: selectedAvatarIndex ?? undefined,
        avatarColor: selectedAvatarIndex !== null ? AVATAR_COLORS[selectedAvatarIndex] : undefined,
        dateOfBirth: dobIso as string,
        totalXp: 0,
        currentLevel: 1,
        pointsBalance: 0,
        isActive: true,
        coppaConsentGiven: coppaConsent,
        notificationsEnabled: false,
        hasSeenNotificationPrompt: false,
        pin: pinRequired && profilePin.length === 4 ? profilePin : null,
        hasPinSet: pinRequired && profilePin.length === 4,
      };

      addProfile(profile);
      setAddedProfiles(prev => [...prev, profile]);
      setLastAddedName(name.trim());
      setShowSuccess(true);
    }
  };

  const handleAddAnother = () => {
    setName('');
    setSelectedAvatarIndex(null);
    setAvatarImageUri(null);
    setDobText('');
    setRole('admin');
    setPinEnabled(false);
    setProfilePin('');
    setConfirmPin('');
    setCoppaConsent(false);
    setAttempted(false);
    setShowSuccess(false);
  };

  const handleDone = async () => {
    const pending = pendingRegistration.get();
    if (pendingRegistration.isComplete() && addedProfiles.length > 0) {
      const firstAdmin = addedProfiles.find(p => p.role === 'admin') ?? addedProfiles[0];
      try {
        await useAuthStore.getState().register({
          email: pending.email!,
          password: pending.password!,
          householdName: pending.householdName!,
          masterPin: pending.masterPin!,
          adminProfileName: firstAdmin.name,
        });
        pendingRegistration.clear();
      } catch {
        // Fall through to local-only flow on error
      }
    }
    router.replace('/profile-select' as Href);
  };

  const renderAvatarItem = ({ item, index }: { item: string; index: number }) => {
    const isSelected = selectedAvatarIndex === index;
    return (
      <Pressable
        onPress={() => setSelectedAvatarIndex(index)}
        style={[
          styles.avatarCircle,
          { backgroundColor: item },
          isSelected && styles.avatarSelected,
        ]}
      >
        <Text style={styles.avatarText}>{index + 1}</Text>
      </Pressable>
    );
  };

  if (showSuccess) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.successContainer}>
          <Ionicons name="checkmark-circle" size={80} color={Colors.success} />
          <Text style={styles.successHeading}>Profile Added!</Text>
          <Text style={styles.successSubtext}>
            {lastAddedName} has been added to your household
          </Text>

          <View style={styles.successButtons}>
            <Button
              title="Add Another Member"
              onPress={handleAddAnother}
              variant="secondary"
              fullWidth
            />
            {addedProfiles.length >= 1 ? (
              <View style={styles.doneButtonGap}>
                <Button
                  title="Done — Start Using HouseHeld"
                  onPress={handleDone}
                  variant="primary"
                  fullWidth
                />
              </View>
            ) : null}
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Progress indicator */}
          <View style={styles.progressSection}>
            <Text style={styles.stepText}>Step 2 of 2</Text>
            <View style={styles.progressBar}>
              <View style={styles.progressFillFull} />
            </View>
          </View>

          {/* Heading */}
          <Text style={styles.heading}>Add Family Member</Text>

          {/* Name input */}
          <TextInput
            label="Name"
            value={name}
            onChangeText={setName}
            placeholder="Enter name"
            error={nameError}
          />

          {/* Avatar picker */}
          <View style={styles.sectionGap}>
            <Text style={styles.fieldLabel}>Profile Photo</Text>

            {/* Avatar preview with camera overlay */}
            <Pressable onPress={handleAvatarPress} style={styles.avatarPreviewWrapper}>
              {avatarImageUri ? (
                <Image source={{ uri: avatarImageUri }} style={styles.avatarPreviewImage} />
              ) : (
                <View
                  style={[
                    styles.avatarPreviewFallback,
                    {
                      backgroundColor:
                        selectedAvatarIndex !== null
                          ? AVATAR_COLORS[selectedAvatarIndex]
                          : Colors.surfaceSecondary,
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
              <View style={styles.cameraOverlay}>
                <Ionicons name="camera" size={16} color={Colors.white} />
              </View>
            </Pressable>

            {/* Color picker fallback */}
            <Text style={[styles.fieldLabel, { marginTop: Spacing.sm }]}>Or choose a color</Text>
            <FlatList
              data={AVATAR_COLORS}
              renderItem={renderAvatarItem}
              keyExtractor={(_, index) => index.toString()}
              numColumns={4}
              columnWrapperStyle={styles.avatarRow}
              scrollEnabled={false}
              contentContainerStyle={styles.avatarGrid}
            />
            {avatarError ? <Text style={styles.errorText}>{avatarError}</Text> : null}
          </View>

          {/* Date of Birth */}
          <View style={styles.sectionGap}>
            <DateWheelPicker
              label="Date of Birth"
              value={dobDate}
              onChange={(date: Date) => {
                setDobDate(date);
                const mm = String(date.getMonth() + 1).padStart(2, '0');
                const dd = String(date.getDate()).padStart(2, '0');
                const yyyy = date.getFullYear();
                setDobText(`${mm}/${dd}/${yyyy}`);
              }}
              mode="date"
            />
            {dobError ? <Text style={styles.errorText}>{dobError}</Text> : null}
          </View>

          {/* Role selector */}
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
                onPress={() => setRole('member')}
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

          {/* COPPA consent (conditional) */}
          {under13 ? (
            <View style={styles.coppaSection}>
              <View style={styles.coppaBox}>
                <Text style={styles.coppaHeading}>Parental Consent Required</Text>
                <Text style={styles.coppaBody}>
                  This user is under 13. Federal law (COPPA) requires parental consent for data
                  collection.
                </Text>
                <Pressable
                  onPress={() => setCoppaConsent(prev => !prev)}
                  style={styles.coppaCheckRow}
                >
                  <Ionicons
                    name={coppaConsent ? 'checkbox' : 'square-outline'}
                    size={24}
                    color={coppaConsent ? Colors.primary : Colors.textSecondary}
                  />
                  <Text style={styles.coppaCheckText}>I am the parent/guardian and I consent</Text>
                </Pressable>
              </View>
              {coppaError ? <Text style={styles.errorText}>{coppaError}</Text> : null}
            </View>
          ) : null}

          {/* Profile PIN — required for parents, optional for children */}
          <View style={styles.pinSection}>
            <View style={styles.pinToggleRow}>
              <Text style={styles.pinToggleLabel}>Protect this profile with a PIN</Text>
              <Switch
                value={pinEnabled || role === 'admin'}
                onValueChange={val => {
                  if (role === 'admin') return; // admins must have PIN
                  setPinEnabled(val);
                }}
                disabled={role === 'admin'}
                trackColor={{ false: Colors.border, true: Colors.primary }}
                thumbColor={Colors.white}
              />
            </View>
            {role === 'admin' && (
              <Text style={styles.pinRequiredNote}>Parent accounts require a PIN</Text>
            )}
            {pinEnabled || role === 'admin' ? (
              <View style={styles.pinInputsWrapper}>
                <Text style={styles.pinSubLabel}>Enter PIN</Text>
                <PinInput onComplete={value => setProfilePin(value)} error={pinLengthError} />
                <Text style={styles.pinSubLabel}>Confirm PIN</Text>
                <PinInput onComplete={value => setConfirmPin(value)} />
                {pinMismatch ? (
                  <Text style={styles.pinMismatchError}>PINs do not match</Text>
                ) : null}
                <Text style={styles.pinExplanation}>
                  This PIN will be required to log into this profile. The household master PIN can
                  also be used.
                </Text>
              </View>
            ) : null}
          </View>

          {/* Add Member button */}
          <View style={styles.buttonWrapper}>
            <Button title="Add Member" onPress={handleAddMember} variant="primary" fullWidth />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  progressSection: {
    marginBottom: Spacing.lg,
  },
  stepText: {
    ...Typography.caption,
    color: Colors.textSecondary,
    marginBottom: Spacing.xs,
  },
  progressBar: {
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
  },
  progressFillFull: {
    width: '100%',
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.primary,
  },
  heading: {
    ...Typography.h2,
    color: Colors.textPrimary,
    marginBottom: Spacing.md,
  },
  sectionGap: {
    marginTop: Spacing.md,
  },
  fieldLabel: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginBottom: Spacing.xs,
  },
  // Avatar preview
  avatarPreviewWrapper: {
    alignSelf: 'center',
    marginBottom: Spacing.sm,
  },
  avatarPreviewImage: {
    width: 96,
    height: 96,
    borderRadius: 48,
  },
  avatarPreviewFallback: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarPreviewInitial: {
    fontSize: 36,
    color: Colors.white,
    fontFamily: Typography.fontFamily.bold,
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
  // Avatar grid
  avatarGrid: {
    gap: Spacing.xs,
  },
  avatarRow: {
    gap: Spacing.xs,
  },
  avatarCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    maxWidth: 60,
  },
  avatarSelected: {
    borderWidth: 3,
    borderColor: Colors.primary,
    transform: [{ scale: 1.1 }],
  },
  avatarText: {
    ...Typography.body,
    color: Colors.white,
    fontFamily: Typography.fontFamily.bold,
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
    ...Typography.button,
  },
  roleTextSelected: {
    color: Colors.white,
  },
  roleTextUnselected: {
    color: Colors.textSecondary,
  },
  // COPPA
  coppaSection: {
    marginTop: Spacing.md,
  },
  coppaBox: {
    backgroundColor: '#FEF3C7',
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  coppaHeading: {
    ...Typography.h4,
    color: Colors.textPrimary,
  },
  coppaBody: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginTop: Spacing.xs,
  },
  coppaCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: Spacing.sm,
    gap: Spacing.xs,
  },
  coppaCheckText: {
    ...Typography.body,
    color: Colors.textPrimary,
    flex: 1,
  },
  // PIN section
  pinSection: {
    marginTop: Spacing.md,
  },
  pinToggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pinToggleLabel: {
    ...Typography.body,
    color: Colors.textPrimary,
    flex: 1,
  },
  pinInputsWrapper: {
    marginTop: Spacing.sm,
  },
  pinSubLabel: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginBottom: Spacing.xs,
  },
  pinMismatchError: {
    ...Typography.bodySmall,
    color: Colors.error,
    textAlign: 'center',
  },
  pinRequiredNote: {
    ...Typography.bodySmall,
    color: Colors.warning,
    fontFamily: Typography.fontFamily.semiBold,
    marginTop: 4,
  },
  pinExplanation: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginTop: Spacing.sm,
    textAlign: 'center',
  },
  // Errors
  errorText: {
    ...Typography.bodySmall,
    color: Colors.error,
    marginTop: 4,
  },
  // Button
  buttonWrapper: {
    marginTop: Spacing.lg,
  },
  // Success state
  successContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
  },
  successHeading: {
    ...Typography.h2,
    color: Colors.textPrimary,
    textAlign: 'center',
    marginTop: Spacing.md,
  },
  successSubtext: {
    ...Typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
  successButtons: {
    width: '100%',
    marginTop: Spacing.lg,
  },
  doneButtonGap: {
    marginTop: Spacing.sm,
  },
});
