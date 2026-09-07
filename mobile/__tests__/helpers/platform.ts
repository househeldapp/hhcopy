/**
 * Platform switching for tests.
 *
 * ★ Why this exists. Apple 3.1.1 forced the in-app billing controls
 * (Switch to Annual / Switch to Monthly / Resume / Keep Annual) to become
 * WEB-ONLY: on native they charged the saved card with no browser hand-off,
 * which is the literal text of the third rejection. They are gated rather than
 * deleted because `app/(admin)/subscription/index.tsx` is a single shared
 * component that the web build also serves — and the web build is where the
 * native link-out now sends people.
 *
 * That means every one of those controls has TWO branches, and both need
 * coverage: native must not offer them, web must still execute them correctly.
 * `Platform.OS` is a plain writable property under the RN jest preset, so
 * flipping it is enough — no module mocking, which would fight the many
 * `Platform.select` calls elsewhere in the render tree.
 *
 * Always pair with `restorePlatform()` in `afterEach`, or the leaked value
 * silently changes every later suite in the same worker.
 */
import { Platform } from 'react-native';

type MutablePlatform = { OS: string };

const NATIVE_DEFAULT = Platform.OS;

/** Force `Platform.OS` for the current test. */
export function setPlatform(os: 'ios' | 'android' | 'web'): void {
  (Platform as unknown as MutablePlatform).OS = os;
}

/** Restore whatever the preset's default was (ios under jest-expo). */
export function restorePlatform(): void {
  (Platform as unknown as MutablePlatform).OS = NATIVE_DEFAULT;
}

/**
 * Convenience for a whole describe block that exercises the WEB branch —
 * i.e. the surfaces where in-app billing controls legitimately still render.
 */
export function describeAsWeb(): void {
  beforeEach(() => setPlatform('web'));
  afterEach(() => restorePlatform());
}
