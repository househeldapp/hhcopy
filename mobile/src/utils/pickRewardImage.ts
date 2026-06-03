import * as ImagePicker from 'expo-image-picker';
import * as Sentry from '@sentry/react-native';

import { showAlert } from './apiErrorAlert';

/**
 * Launch the image picker for a reward image and return the picked local
 * URI (or null if cancelled / permission denied).
 *
 * QA-7 PR-C hotfix (Bug 2): the library path must NOT pass `allowsEditing`.
 * On iOS, `allowsEditing` forces `launchImageLibraryAsync` into the legacy
 * UIImagePickerController instead of the modern PHPicker, which fails
 * silently ("Choose from gallery does nothing"). The working chore
 * PhotoCapture omits it for the library → PHPicker, no permission needed.
 * Camera keeps allowsEditing (it always uses UIImagePickerController and we
 * request camera permission), giving a square crop.
 */
export async function pickRewardImage(source: 'camera' | 'library'): Promise<string | null> {
  // QA-7 PR-C hotfix-2: breadcrumb the picker so the intermittent
  // "gallery does nothing" is diagnosable from a device smoke if it recurs.
  Sentry.addBreadcrumb({
    category: 'reward.image',
    message: `pick:${source}:start`,
    level: 'info',
  });
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      showAlert('Permission Needed', 'Camera access is required to take a photo.');
      return null;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    const uri = !result.canceled && result.assets[0] ? result.assets[0].uri : null;
    Sentry.addBreadcrumb({
      category: 'reward.image',
      message: `pick:camera:${uri ? 'selected' : 'canceled'}`,
      level: 'info',
    });
    return uri;
  }

  // Library: no allowsEditing/aspect → PHPicker (matches PhotoCapture).
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.7,
  });
  const uri = !result.canceled && result.assets[0] ? result.assets[0].uri : null;
  Sentry.addBreadcrumb({
    category: 'reward.image',
    message: `pick:library:${uri ? 'selected' : 'canceled'}`,
    level: 'info',
  });
  return uri;
}
