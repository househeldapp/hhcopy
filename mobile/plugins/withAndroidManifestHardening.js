const { withAndroidManifest } = require('expo/config-plugins');

/**
 * Android manifest hardening that `app.json` cannot express.
 *
 * `android.blockedPermissions` in app.json handles REMOVING permissions, but the
 * Expo config schema has no field for either of the two changes below, so they
 * have to be applied against the manifest directly during prebuild.
 *
 * 1. Cap WRITE_EXTERNAL_STORAGE at maxSdkVersion 28.
 *    expo-image-picker declares WRITE_EXTERNAL_STORAGE with no upper bound, so it
 *    merged into the shipped AAB unbounded — it reads as broad, all-API-level
 *    storage access even though it is inert on Android 13+. READ_EXTERNAL_STORAGE
 *    is already capped at 32 by expo-image's manifest; this gives WRITE the
 *    equivalent bound. Precedent that a cap survives the merge: expo-image caps
 *    READ at 32 while expo-image-picker declares it uncapped, and the cap won.
 *
 * 2. Declare android.hardware.camera as NOT required.
 *    Google Play infers a hardware requirement from a bare CAMERA permission and
 *    filters camera-less devices out of the listing. Chore photos are optional, so
 *    the app must not require the hardware. Nothing else in the project declares a
 *    uses-feature for the camera — the only one in the shipped AAB was glEsVersion.
 *
 * Verify the result by dumping the manifest from a FRESH AAB
 * (`bundletool dump manifest`), never from the config or prebuild output — the
 * full permission set only becomes visible in the built artifact.
 */

const WRITE_EXTERNAL_STORAGE = 'android.permission.WRITE_EXTERNAL_STORAGE';
const CAMERA_FEATURE = 'android.hardware.camera';
const WRITE_MAX_SDK = '28';

module.exports = function withAndroidManifestHardening(config) {
  return withAndroidManifest(config, androidConfig => {
    const { manifest } = androidConfig.modResults;

    manifest['uses-permission'] = manifest['uses-permission'] ?? [];
    const write = manifest['uses-permission'].find(
      item => item?.$?.['android:name'] === WRITE_EXTERNAL_STORAGE
    );
    if (write) {
      write.$['android:maxSdkVersion'] = WRITE_MAX_SDK;
    } else {
      manifest['uses-permission'].push({
        $: {
          'android:name': WRITE_EXTERNAL_STORAGE,
          'android:maxSdkVersion': WRITE_MAX_SDK,
        },
      });
    }

    manifest['uses-feature'] = manifest['uses-feature'] ?? [];
    const camera = manifest['uses-feature'].find(
      item => item?.$?.['android:name'] === CAMERA_FEATURE
    );
    if (camera) {
      camera.$['android:required'] = 'false';
    } else {
      manifest['uses-feature'].push({
        $: { 'android:name': CAMERA_FEATURE, 'android:required': 'false' },
      });
    }

    return androidConfig;
  });
};
