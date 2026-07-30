import * as ImagePicker from 'expo-image-picker';

import { addBreadcrumb } from '../services/telemetry';

import { showAlert } from './apiErrorAlert';

export interface PickImageOptions {
  /** Breadcrumb category, so each surface stays diagnosable on its own. */
  telemetryCategory: string;
  /** JPEG compression handed to the picker (0–1). */
  quality: number;
}

/**
 * Launch the image picker and return the picked local URI (or null if
 * cancelled / permission denied). Shared by every image-upload surface —
 * reward images and the profile avatar — so the two iOS landmines below are
 * fixed in exactly one place.
 *
 * LANDMINE 1 — the library branch must NOT pass `allowsEditing`. iOS routes
 * on that flag (`expo-image-picker/ios/ImagePickerModule.swift`:
 * `if !allowsEditing && sourceType != .camera` → modern PHPicker, else the
 * legacy UIImagePickerController), and the legacy controller fails silently
 * for the photo library — the "Choose from Gallery does nothing" bug. Camera
 * keeps `allowsEditing`: it always uses the legacy controller by design, so
 * the square crop is free there. Gallery picks are therefore NOT cropped —
 * an accepted tradeoff (a crop step would need expo-image-manipulator, a
 * native module that can't ship over the air).
 *
 * LANDMINE 2 — callers must launch this from a DIRECT button, never from
 * inside an ActionSheet/Modal action. The modal dismiss races the iOS picker
 * presentation and the library picker fails silently for that reason too.
 */
export async function pickImage(
  source: 'camera' | 'library',
  { telemetryCategory, quality }: PickImageOptions
): Promise<string | null> {
  addBreadcrumb({
    category: telemetryCategory,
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
      quality,
    });
    const uri = !result.canceled && result.assets[0] ? result.assets[0].uri : null;
    addBreadcrumb({
      category: telemetryCategory,
      message: `pick:camera:${uri ? 'selected' : 'canceled'}`,
      level: 'info',
    });
    return uri;
  }

  // Library: no allowsEditing/aspect → PHPicker (see LANDMINE 1).
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality,
  });
  const uri = !result.canceled && result.assets[0] ? result.assets[0].uri : null;
  addBreadcrumb({
    category: telemetryCategory,
    message: `pick:library:${uri ? 'selected' : 'canceled'}`,
    level: 'info',
  });
  return uri;
}
