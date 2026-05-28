import { api } from './api';

// A-lite: no native image-processing module here. (A resize library was a
// native module absent from the shipped TestFlight binary, so OTA-importing
// it crashed on launch.) Compression is handled by expo-image-picker's
// `quality` param at capture time — already in the binary. iPhone photos at
// that quality land ~1-3 MB, well under the backend's 10 MB cap. A proper
// 1080px downscale returns once a new binary (Sprint B 1.0.5) bundles a
// resize module.

interface UploadPhotoResponse {
  key: string;
  url: string;
}

/**
 * Upload a locally-picked image to the backend, which stores it in the
 * private Bucketeer S3 bucket and returns an opaque S3 key.
 *
 * Returns the KEY (not a URL) — callers persist the key in the chore
 * completion payload. The backend mints short-lived signed URLs on read.
 */
export async function uploadPhoto(localUri: string): Promise<string> {
  const form = new FormData();
  // React Native's FormData accepts a {uri,name,type} file object. The URI
  // is the picker output directly (already quality-compressed at capture).
  form.append('photo', {
    uri: localUri,
    name: 'chore-photo.jpg',
    type: 'image/jpeg',
  } as unknown as Blob);

  const resp = await api.post<UploadPhotoResponse>('/chores/upload-photo/', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return resp.data.key;
}
