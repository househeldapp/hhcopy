import React from 'react';
import { View, Image, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Colors, Spacing, BorderRadius } from '../../constants';
import { Text } from '../ui';
import { showAlert } from '../../utils/apiErrorAlert';

interface PhotoCaptureProps {
  photos: string[];
  onAddPhoto: (uri: string) => void;
  onRemovePhoto: (index: number) => void;
  maxPhotos?: number;
  required?: boolean;
  allowGallery?: boolean;
}

export const PhotoCapture: React.FC<PhotoCaptureProps> = ({
  photos,
  onAddPhoto,
  onRemovePhoto,
  maxPhotos = 3,
  required = false,
  allowGallery = false,
}) => {
  const canAddMore = photos.length < maxPhotos;

  const requestCameraPermission = async (): Promise<boolean> => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      showAlert(
        'Permission Required',
        'Camera access is needed to take photos. Please enable it in your device settings.'
      );
      return false;
    }
    return true;
  };

  const handleTakePhoto = async () => {
    const hasPermission = await requestCameraPermission();
    if (!hasPermission) return;

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
    });

    if (!result.canceled && result.assets[0]) {
      onAddPhoto(result.assets[0].uri);
    }
  };

  const handleChooseFromGallery = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
    });

    if (!result.canceled && result.assets[0]) {
      onAddPhoto(result.assets[0].uri);
    }
  };

  if (photos.length === 0) {
    return (
      <View style={styles.container}>
        {required ? (
          <View style={styles.requiredRow}>
            <Ionicons name="camera" size={16} color={Colors.error} />
            <Text variant="caption" color={Colors.error}>
              Photo required
            </Text>
          </View>
        ) : null}
        <View style={styles.emptyBox}>
          <Ionicons name="camera-outline" size={40} color={Colors.textTertiary} />
          <View style={styles.buttonGroup}>
            <Pressable
              onPress={handleTakePhoto}
              style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Ionicons name="camera" size={18} color={Colors.primary} />
              <Text variant="buttonSmall" color={Colors.primary}>
                Take Photo
              </Text>
            </Pressable>
            {allowGallery && (
              <Pressable
                onPress={handleChooseFromGallery}
                style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}
                accessibilityRole="button"
              >
                <Ionicons name="images" size={18} color={Colors.primary} />
                <Text variant="buttonSmall" color={Colors.primary}>
                  Choose from Gallery
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {required && photos.length === 0 ? (
        <View style={styles.requiredRow}>
          <Ionicons name="camera" size={16} color={Colors.error} />
          <Text variant="caption" color={Colors.error}>
            Photo required
          </Text>
        </View>
      ) : null}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.thumbnailScroll}
      >
        {photos.map((uri, index) => (
          <View key={`${uri}-${index}`} style={styles.thumbnailWrapper}>
            <Image source={{ uri }} style={styles.thumbnail} />
            <Pressable
              onPress={() => onRemovePhoto(index)}
              style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
              hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
              accessibilityRole="button"
              accessibilityLabel="Remove photo"
            >
              <Ionicons name="close-circle" size={22} color={Colors.error} />
            </Pressable>
          </View>
        ))}
      </ScrollView>
      {canAddMore ? (
        <View style={styles.addMoreRow}>
          <Pressable
            onPress={handleTakePhoto}
            style={({ pressed }) => [styles.addMoreButton, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Ionicons name="camera" size={16} color={Colors.primary} />
            <Text variant="caption" color={Colors.primary}>
              Take Photo
            </Text>
          </Pressable>
          {allowGallery && (
            <Pressable
              onPress={handleChooseFromGallery}
              style={({ pressed }) => [styles.addMoreButton, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Ionicons name="images" size={16} color={Colors.primary} />
              <Text variant="caption" color={Colors.primary}>
                Gallery
              </Text>
            </Pressable>
          )}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: Spacing.xs,
  },
  requiredRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  emptyBox: {
    borderWidth: 2,
    borderColor: Colors.border,
    borderStyle: 'dashed',
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
  },
  buttonGroup: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  pressed: {
    opacity: 0.7,
  },
  thumbnailScroll: {
    gap: Spacing.xs,
    paddingVertical: 4,
  },
  thumbnailWrapper: {
    position: 'relative',
  },
  thumbnail: {
    width: 100,
    height: 100,
    borderRadius: BorderRadius.sm,
  },
  removeButton: {
    position: 'absolute',
    top: -6,
    right: -6,
    backgroundColor: Colors.white,
    borderRadius: BorderRadius.circle,
  },
  addMoreRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  addMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
  },
});
