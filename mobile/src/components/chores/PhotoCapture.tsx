import React, { useState } from 'react';
import { View, Image, Pressable, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Colors, Spacing, BorderRadius } from '../../constants';
import { Text } from '../ui';
import { showAlert } from '../../utils/apiErrorAlert';
import { uploadPhoto } from '../../services/photos';

// Sweep S-38: S3 key -> local preview URI, shared by every PhotoCapture this
// session. The chore screen renders one PhotoCapture on the page and another
// in the "Complete:" sheet; the sheet's instance never saw the upload, and a
// bare key isn't displayable, so it showed a grey placeholder for the photo
// the kid had just taken. In memory only — gone on restart, like the state.
const sharedPreviews = new Map<string, string>();

interface PhotoCaptureProps {
  // Values are S3 keys (freshly added this session) or signed URLs (loaded
  // from a saved instance — the serializer signs keys on read).
  photos: string[];
  onAddPhoto: (key: string) => void;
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
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // Maps a returned S3 key -> the local preview URI captured this session,
  // so we can show the picked photo immediately (the key itself isn't
  // displayable). Loaded photos are already signed URLs and render directly.
  const [previews, setPreviews] = useState<Record<string, string>>({});
  // Last local URI we tried to upload — kept so "Retry" can re-attempt.
  const [pendingUri, setPendingUri] = useState<string | null>(null);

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

  // Resize + upload, then hand the parent the S3 key. Errors surface inline
  // with a Retry — NOT the generic "check your connection" toast.
  const uploadAndStore = async (localUri: string) => {
    setUploading(true);
    setUploadError(null);
    setPendingUri(localUri);
    try {
      const key = await uploadPhoto(localUri);
      sharedPreviews.set(key, localUri);
      setPreviews(prev => ({ ...prev, [key]: localUri }));
      onAddPhoto(key);
      setPendingUri(null);
    } catch {
      setUploadError('Photo upload failed. Tap retry.');
    } finally {
      setUploading(false);
    }
  };

  const handleTakePhoto = async () => {
    const hasPermission = await requestCameraPermission();
    if (!hasPermission) return;
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
    });
    if (!result.canceled && result.assets[0]) {
      await uploadAndStore(result.assets[0].uri);
    }
  };

  const handleChooseFromGallery = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
    });
    if (!result.canceled && result.assets[0]) {
      await uploadAndStore(result.assets[0].uri);
    }
  };

  const handleRetry = () => {
    if (pendingUri) uploadAndStore(pendingUri);
  };

  // Resolve a displayable URI for a stored value (preview for fresh keys,
  // the signed URL itself for loaded photos).
  const displayUriFor = (value: string): string | undefined =>
    previews[value] ?? sharedPreviews.get(value) ?? (value.startsWith('http') ? value : undefined);

  const renderUploadStatus = () => {
    if (uploading) {
      return (
        <View style={styles.statusRow}>
          <ActivityIndicator size="small" color={Colors.primary} />
          <Text variant="caption" color={Colors.textSecondary}>
            Uploading photo…
          </Text>
        </View>
      );
    }
    if (uploadError) {
      return (
        <View style={styles.statusRow}>
          <Ionicons name="alert-circle" size={16} color={Colors.error} />
          <Text variant="caption" color={Colors.error} style={styles.statusText}>
            {uploadError}
          </Text>
          <Pressable
            onPress={handleRetry}
            style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text variant="buttonSmall" color={Colors.primary}>
              Retry
            </Text>
          </Pressable>
        </View>
      );
    }
    return null;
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
              disabled={uploading}
              style={({ pressed }) => [
                styles.actionButton,
                (pressed || uploading) && styles.pressed,
              ]}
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
                disabled={uploading}
                style={({ pressed }) => [
                  styles.actionButton,
                  (pressed || uploading) && styles.pressed,
                ]}
                accessibilityRole="button"
              >
                <Ionicons name="images" size={18} color={Colors.primary} />
                <Text variant="buttonSmall" color={Colors.primary}>
                  Choose from Gallery
                </Text>
              </Pressable>
            )}
          </View>
          {renderUploadStatus()}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.thumbnailScroll}
      >
        {photos.map((value, index) => {
          const uri = displayUriFor(value);
          return (
            <View key={`${value}-${index}`} style={styles.thumbnailWrapper}>
              {uri ? (
                <Image source={{ uri }} style={styles.thumbnail} />
              ) : (
                <View style={[styles.thumbnail, styles.thumbnailPlaceholder]}>
                  <Ionicons name="image" size={24} color={Colors.textTertiary} />
                </View>
              )}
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
          );
        })}
      </ScrollView>
      {renderUploadStatus()}
      {canAddMore ? (
        <View style={styles.addMoreRow}>
          <Pressable
            onPress={handleTakePhoto}
            disabled={uploading}
            style={({ pressed }) => [
              styles.addMoreButton,
              (pressed || uploading) && styles.pressed,
            ]}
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
              disabled={uploading}
              style={({ pressed }) => [
                styles.addMoreButton,
                (pressed || uploading) && styles.pressed,
              ]}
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
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    // A long upload error wraps (and Retry drops below) instead of pushing
    // the Retry button off the right edge.
    flexWrap: 'wrap',
    gap: 6,
    marginTop: Spacing.xs,
  },
  statusText: {
    flexShrink: 1,
  },
  retryButton: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    borderColor: Colors.primary,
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
  thumbnailPlaceholder: {
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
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
