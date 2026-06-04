import { api } from './api';
import { isImageManipulatorAvailable } from '../utils/nativeImage';

// Sprint B 1.0.5: proper 1080px/0.8 downscale via expo-image-manipulator —
// GUARDED (Lock 2). The native module is absent on the live 1.0.4 binary (it
// ships only in 1.0.5+), and OTA-importing/calling it there is the crash that
// pulled it out before. resizeForUpload() runs the native resize ONLY when the
// module is actually linked; otherwise it returns the original uri (A-lite,
// where expo-image-picker's capture-time `quality` already keeps iPhone photos
// ~1-3 MB, under the backend's 10 MB cap).

const RESIZE_MAX_WIDTH = 1080;
const RESIZE_COMPRESS = 0.8;

interface UploadPhotoResponse {
  key: string;
  url: string;
}

/**
 * Downscale a picked image to {@link RESIZE_MAX_WIDTH}px wide at
 * {@link RESIZE_COMPRESS} quality — but only on a binary that actually bundles
 * expo-image-manipulator (1.0.5+). On the 1.0.4 OTA binary, or on any native
 * failure, returns the original uri unchanged. Never throws.
 */
export async function resizeForUpload(localUri: string): Promise<string> {
  if (!isImageManipulatorAvailable()) {
    return localUri; // 1.0.4 binary → A-lite, never touch the missing native module
  }
  try {
    // Lazy-require: only reached after the guard confirms the native module is
    // linked. A top-level import would eagerly resolve the native module and
    // crash on the 1.0.4 binary that lacks it — the deferred require is the point.
    // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
    const ImageManipulator = require('expo-image-manipulator');
    const result = await ImageManipulator.manipulateAsync(
      localUri,
      [{ resize: { width: RESIZE_MAX_WIDTH } }],
      { compress: RESIZE_COMPRESS, format: ImageManipulator.SaveFormat.JPEG }
    );
    return result.uri;
  } catch {
    return localUri; // any decode/native failure → fall back, never break the upload
  }
}

/**
 * Upload a locally-picked image to the backend, which stores it in the
 * private Bucketeer S3 bucket and returns an opaque S3 key.
 *
 * Returns the KEY (not a URL) — callers persist the key in the chore
 * completion payload. The backend mints short-lived signed URLs on read.
 */
export async function uploadPhoto(localUri: string): Promise<string> {
  // Resize on 1.0.5+ (guarded); passthrough on the 1.0.4 binary.
  const uploadUri = await resizeForUpload(localUri);
  const form = new FormData();
  // React Native's FormData accepts a {uri,name,type} file object.
  form.append('photo', {
    uri: uploadUri,
    name: 'chore-photo.jpg',
    type: 'image/jpeg',
  } as unknown as Blob);

  const resp = await api.post<UploadPhotoResponse>('/chores/upload-photo/', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return resp.data.key;
}
