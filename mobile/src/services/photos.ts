import * as ImageManipulator from 'expo-image-manipulator';
import { api } from './api';

// Resize/compress targets (locked: 1080px max width, 80% JPEG). Cuts upload
// bandwidth + S3 storage and speeds the UX, without visible quality loss for
// chore-proof photos.
const MAX_WIDTH = 1080;
const JPEG_QUALITY = 0.8;

interface UploadPhotoResponse {
  key: string;
  url: string;
}

/**
 * Resize a locally-picked image and upload it to the backend, which stores
 * it in the private Bucketeer S3 bucket and returns an opaque S3 key.
 *
 * Returns the KEY (not a URL) — callers persist the key in the chore
 * completion payload. The backend mints short-lived signed URLs on read.
 */
export async function uploadPhoto(localUri: string): Promise<string> {
  const manipulated = await ImageManipulator.manipulateAsync(
    localUri,
    [{ resize: { width: MAX_WIDTH } }], // width-only keeps aspect ratio
    { compress: JPEG_QUALITY, format: ImageManipulator.SaveFormat.JPEG }
  );

  const form = new FormData();
  // React Native's FormData accepts a {uri,name,type} file object.
  form.append('photo', {
    uri: manipulated.uri,
    name: 'chore-photo.jpg',
    type: 'image/jpeg',
  } as unknown as Blob);

  const resp = await api.post<UploadPhotoResponse>('/chores/upload-photo/', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return resp.data.key;
}
