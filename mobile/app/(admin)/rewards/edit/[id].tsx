import { useState, useEffect } from 'react';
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import {
  Colors,
  Typography,
  Spacing,
  BorderRadius,
  REWARD_ICON_CATEGORIES,
} from '../../../../src/constants';
import { useRewardStore } from '../../../../src/stores';
import { Button, PointStepper, TextInput, EmojiPicker } from '../../../../src/components/ui';
import { LimitPeriod, LimitType } from '../../../../src/mocks/rewards';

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

export default function EditReward() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { rewards, updateReward } = useRewardStore();
  const reward = rewards.find(r => r.id === id);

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

  useEffect(() => {
    if (reward) {
      setName(reward.name);
      setIcon(reward.icon ?? null);
      setDescription(reward.description);
      setPointCost(reward.pointCost);
      setLimitType(reward.limitType);
      setLimitPeriod(reward.limitPeriod);
      setLimitCount(reward.limitCount);
      setRequiresScheduling(reward.requiresScheduling);
      setRequiresApproval(reward.requiresApproval);
      setImageUri(reward.imageUrl ?? null);
    }
  }, [reward]);

  if (!reward) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <Text
          style={{
            ...Typography.body,
            color: Colors.error,
            textAlign: 'center',
            marginTop: Spacing.xl,
          }}
        >
          Reward not found
        </Text>
      </SafeAreaView>
    );
  }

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

  const handleRemoveImage = () => {
    setImageUri(null);
  };

  const handleSave = () => {
    if (!name.trim()) {
      Alert.alert('Required', 'Please enter a reward name');
      return;
    }
    updateReward(reward.id, {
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
    });
    router.back();
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.headerButton}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Edit Reward</Text>
        <View style={{ width: 60 }} />
      </View>

      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <Text style={styles.sectionTitle}>Basic Info</Text>
        <TextInput label="Name" value={name} onChangeText={setName} placeholder="Reward name" />
        <TextInput
          label="Description"
          value={description}
          onChangeText={setDescription}
          placeholder="Description"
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
        {imageUri && (
          <Pressable style={styles.removeImageButton} onPress={handleRemoveImage}>
            <Ionicons name="trash-outline" size={16} color={Colors.error} />
            <Text style={styles.removeImageText}>Remove Image</Text>
          </Pressable>
        )}

        <Text style={styles.sectionTitle}>Point Cost</Text>
        <PointStepper value={pointCost} onChange={setPointCost} step={10} />

        <Text style={styles.sectionTitle}>Redemption Limits</Text>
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

        <View style={[styles.segmentedControl, { marginTop: Spacing.xs }]}>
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
          <View style={[styles.stepperRow, { marginTop: Spacing.xs }]}>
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
        )}

        <Text style={styles.sectionTitle}>Options</Text>
        <View style={styles.toggleRow}>
          <View style={styles.toggleInfo}>
            <Text style={styles.toggleLabel}>Require scheduling</Text>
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
          </View>
          <Switch
            value={requiresApproval}
            onValueChange={setRequiresApproval}
            trackColor={{ true: Colors.primary }}
          />
        </View>

        <Button title="Save Changes" onPress={handleSave} fullWidth />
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
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  headerButton: { width: 60, minHeight: 44, justifyContent: 'center' },
  cancelText: { ...Typography.body, color: Colors.textSecondary },
  headerTitle: { ...Typography.h4, color: Colors.textPrimary, flex: 1, textAlign: 'center' },
  form: { padding: Spacing.md, paddingBottom: Spacing.xl },
  label: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    marginTop: Spacing.sm,
    marginBottom: 4,
  },
  sectionTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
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
  stepperValueText: { ...Typography.h3, color: Colors.textPrimary },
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
  segmentActive: { backgroundColor: Colors.primary },
  segmentText: { ...Typography.caption, color: Colors.textSecondary },
  segmentTextActive: { color: Colors.white, fontFamily: Typography.fontFamily.semiBold },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 52,
  },
  toggleInfo: { flex: 1 },
  toggleLabel: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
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
  removeImageButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: Spacing.xs,
    minHeight: 36,
  },
  removeImageText: {
    ...Typography.bodySmall,
    color: Colors.error,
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
