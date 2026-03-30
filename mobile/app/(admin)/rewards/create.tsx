import { useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  ScrollView,
  StatusBar,
  Pressable,
  Switch,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import {
  Colors,
  Typography,
  Spacing,
  BorderRadius,
  REWARD_ICON_CATEGORIES,
} from '../../../src/constants';
import { useRewardStore } from '../../../src/stores';
import { Button, PointStepper, TextInput, EmojiPicker } from '../../../src/components/ui';
import { LimitPeriod, LimitType } from '../../../src/mocks/rewards';

const LIMIT_TYPES: { value: LimitType; label: string }[] = [
  { value: 'per_user', label: 'Per User' },
  { value: 'per_household', label: 'Per Household' },
];

const LIMIT_PERIODS: { value: LimitPeriod; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'unlimited', label: 'Unlimited' },
];

export default function CreateReward() {
  const router = useRouter();
  const { createReward } = useRewardStore();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState<string | null>(null);
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [pointCost, setPointCost] = useState(50);
  const [limitType, setLimitType] = useState<LimitType>('per_user');
  const [limitPeriod, setLimitPeriod] = useState<LimitPeriod>('weekly');
  const [limitCount, setLimitCount] = useState(1);
  const [requiresScheduling, setRequiresScheduling] = useState(true);
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [imageUri, setImageUri] = useState<string | null>(null);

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
        setImageUri(result.assets[0].uri);
      }
    } catch {
      Alert.alert('Error', 'Could not open the image picker. Please try again.');
    }
  };

  const handleImagePress = () => {
    Alert.alert('Reward Image', 'Choose a source', [
      { text: 'Take Photo', onPress: pickImage('camera') },
      { text: 'Choose from Gallery', onPress: pickImage('library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const handleSave = () => {
    if (!name.trim()) {
      Alert.alert('Required', 'Please enter a reward name');
      return;
    }
    if (pointCost <= 0) {
      Alert.alert('Required', 'Point cost must be greater than 0');
      return;
    }
    createReward({
      name: name.trim(),
      icon,
      description: description.trim(),
      pointCost,
      imageUrl: imageUri,
      limitType,
      limitPeriod,
      limitCount: limitPeriod === 'unlimited' ? 0 : limitCount,
      requiresScheduling,
      requiresApproval,
      isActive: true,
    });
    router.back();
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.headerButton}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Create Reward</Text>
        <View style={{ width: 60 }} />
      </View>

      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        {/* Basic Info */}
        <Text style={styles.sectionTitle}>Basic Info</Text>
        <TextInput
          label="Name"
          value={name}
          onChangeText={setName}
          placeholder="e.g., Movie Night"
        />
        <TextInput
          label="Description"
          value={description}
          onChangeText={setDescription}
          placeholder="What is this reward?"
          multiline
        />

        {/* Icon */}
        <Text style={styles.label}>Icon</Text>
        <Pressable onPress={() => setEmojiPickerVisible(true)} style={styles.iconSelector}>
          {icon ? (
            <Text style={styles.iconDisplay}>{icon}</Text>
          ) : (
            <View style={styles.iconPlaceholder}>
              <Ionicons name="add" size={24} color={Colors.textTertiary} />
              <Text style={styles.iconPlaceholderText}>Choose Icon</Text>
            </View>
          )}
        </Pressable>
        {icon && (
          <Pressable onPress={() => setIcon(null)}>
            <Text style={styles.removeIconText}>Remove</Text>
          </Pressable>
        )}

        {/* Image picker */}
        <Pressable style={styles.imagePicker} onPress={handleImagePress}>
          {imageUri ? (
            <Image source={{ uri: imageUri }} style={styles.imagePreview} />
          ) : (
            <>
              <Ionicons name="camera-outline" size={32} color={Colors.textTertiary} />
              <Text style={styles.imagePickerText}>Add Image</Text>
            </>
          )}
        </Pressable>

        {/* Point Cost */}
        <Text style={styles.sectionTitle}>Point Cost</Text>
        <PointStepper value={pointCost} onChange={setPointCost} step={10} />
        <Text style={styles.helperText}>10 points = $1.00</Text>

        {/* Redemption Limits */}
        <Text style={styles.sectionTitle}>Redemption Limits</Text>

        <Text style={styles.label}>Limit Type</Text>
        <View style={styles.segmentedControl}>
          {LIMIT_TYPES.map(opt => (
            <Pressable
              key={opt.value}
              style={[styles.segment, limitType === opt.value && styles.segmentActive]}
              onPress={() => setLimitType(opt.value)}
            >
              <Text
                style={[styles.segmentText, limitType === opt.value && styles.segmentTextActive]}
              >
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Limit Period</Text>
        <View style={styles.segmentedControl}>
          {LIMIT_PERIODS.map(opt => (
            <Pressable
              key={opt.value}
              style={[styles.segment, limitPeriod === opt.value && styles.segmentActive]}
              onPress={() => setLimitPeriod(opt.value)}
            >
              <Text
                style={[styles.segmentText, limitPeriod === opt.value && styles.segmentTextActive]}
              >
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {limitPeriod !== 'unlimited' && (
          <>
            <Text style={styles.label}>Limit Count</Text>
            <View style={styles.stepperRow}>
              <Pressable
                style={styles.stepperButton}
                onPress={() => setLimitCount(Math.max(1, limitCount - 1))}
              >
                <Ionicons name="remove" size={20} color={Colors.textPrimary} />
              </Pressable>
              <Text style={styles.stepperValueText}>{limitCount}</Text>
              <Pressable style={styles.stepperButton} onPress={() => setLimitCount(limitCount + 1)}>
                <Ionicons name="add" size={20} color={Colors.textPrimary} />
              </Pressable>
            </View>
            <Text style={styles.helperText}>
              Limits reset at the start of each{' '}
              {limitPeriod === 'daily'
                ? 'day'
                : limitPeriod === 'weekly'
                  ? 'week'
                  : limitPeriod === 'monthly'
                    ? 'month'
                    : 'year'}
            </Text>
          </>
        )}

        {/* Options */}
        <Text style={styles.sectionTitle}>Options</Text>

        <View style={styles.toggleRow}>
          <View style={styles.toggleInfo}>
            <Text style={styles.toggleLabel}>Require scheduling</Text>
            <Text style={styles.toggleHelper}>Users must pick a date/time when redeeming</Text>
          </View>
          <Switch
            value={requiresScheduling}
            onValueChange={setRequiresScheduling}
            trackColor={{ true: Colors.primary }}
          />
        </View>

        <View style={styles.toggleRow}>
          <View style={styles.toggleInfo}>
            <Text style={styles.toggleLabel}>Require approval</Text>
            <Text style={styles.toggleHelper}>Redemption requires parent approval</Text>
          </View>
          <Switch
            value={requiresApproval}
            onValueChange={setRequiresApproval}
            trackColor={{ true: Colors.primary }}
          />
        </View>
        <Text style={styles.noteText}>All admins are notified on any redemption.</Text>

        <Button title="Create Reward" onPress={handleSave} fullWidth />
      </ScrollView>
      <EmojiPicker
        visible={emojiPickerVisible}
        onClose={() => setEmojiPickerVisible(false)}
        onSelect={setIcon}
        categories={REWARD_ICON_CATEGORIES}
        title="Choose a Reward Icon"
        selectedEmoji={icon ?? undefined}
      />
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
  headerButton: {
    width: 60,
    minHeight: 44,
    justifyContent: 'center',
  },
  cancelText: {
    ...Typography.body,
    color: Colors.textSecondary,
  },
  headerTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  form: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  sectionTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
  },
  label: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textSecondary,
    marginTop: Spacing.sm,
    marginBottom: 4,
  },
  imagePicker: {
    borderWidth: 2,
    borderColor: Colors.border,
    borderStyle: 'dashed',
    borderRadius: BorderRadius.md,
    height: 120,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: Spacing.xs,
    overflow: 'hidden',
  },
  imagePickerText: {
    ...Typography.bodySmall,
    color: Colors.textTertiary,
    marginTop: 4,
  },
  imagePreview: {
    width: '100%',
    height: '100%',
    borderRadius: BorderRadius.md,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
    marginVertical: Spacing.xs,
  },
  stepperButton: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.surfaceSecondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepperValueText: {
    ...Typography.h3,
    color: Colors.textPrimary,
  },
  helperText: {
    ...Typography.caption,
    color: Colors.textTertiary,
    textAlign: 'center',
    marginBottom: Spacing.xs,
  },
  segmentedControl: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: 2,
  },
  segment: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: BorderRadius.md - 2,
    alignItems: 'center',
    minHeight: 44,
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: Colors.primary,
  },
  segmentText: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 52,
  },
  toggleInfo: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  toggleLabel: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  toggleHelper: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
  noteText: {
    ...Typography.caption,
    color: Colors.textTertiary,
    fontStyle: 'italic',
    marginBottom: Spacing.md,
  },
  iconSelector: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
  },
  iconDisplay: {
    fontSize: 32,
  },
  iconPlaceholder: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconPlaceholderText: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
  removeIconText: {
    ...Typography.caption,
    color: Colors.error,
  },
});
