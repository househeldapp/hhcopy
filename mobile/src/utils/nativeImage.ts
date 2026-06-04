/**
 * Sprint B Lock 2 — native-module availability guards.
 *
 * expo-image-manipulator and expo-image are NATIVE modules. Their JS is in the
 * OTA bundle, but the native side only exists in a binary built WITH the dep
 * (TestFlight 1.0.5+). On the live 1.0.4 binary (built before these were added)
 * the native module is absent — invoking it crashes the app. That is exactly
 * the OTA crash that pulled image-manipulator out the first time.
 *
 * These guards let JS shipped via OTA detect, at runtime, whether the native
 * module is actually linked, so callers fall back to the A-lite path on 1.0.4
 * and never execute native code that isn't there. Any error probing is treated
 * as "unavailable" — the safe (A-lite) direction.
 */

import { requireOptionalNativeModule } from 'expo-modules-core';

function nativeModulePresent(name: string): boolean {
  try {
    // Returns null when the native module isn't linked into the running binary.
    return requireOptionalNativeModule(name) != null;
  } catch {
    return false;
  }
}

/** True only when the expo-image-manipulator native module is in the binary. */
export function isImageManipulatorAvailable(): boolean {
  return nativeModulePresent('ExpoImageManipulator');
}

/** True only when the expo-image native module is in the binary. */
export function isExpoImageAvailable(): boolean {
  return nativeModulePresent('ExpoImage');
}
