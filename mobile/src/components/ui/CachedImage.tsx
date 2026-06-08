import { ComponentProps } from 'react';
import { Image as RNImage } from 'react-native';

import { isExpoImageAvailable } from '../../utils/nativeImage';

type Props = ComponentProps<typeof RNImage>;

/**
 * Sprint B 1.0.5 — proof-photo thumbnail with a content-stable disk cache,
 * GUARDED (Lock 2).
 *
 * On a binary that bundles expo-image (1.0.5+) this renders expo-image's
 * `<Image>` with a disk cache. The backend mints a fresh signed URL on every
 * read (rotating `X-Amz-*` query), so a default URL-keyed cache always misses
 * and Approvals re-downloads the photo on each remount — we key the cache on
 * the stable S3 path (query stripped) so it survives.
 *
 * On the 1.0.4 OTA binary expo-image's native module is absent, so referencing
 * it would crash — we fall back to React Native's `<Image>` (the current
 * A-lite behaviour). The guard ensures expo-image is only required after its
 * native module is confirmed present.
 */
export function CachedImage({ source, ...rest }: Props) {
  if (isExpoImageAvailable()) {
    // Lazy-require (deferred past the guard): a top-level import would eagerly
    // resolve expo-image's native module and crash on the 1.0.4 binary.
    // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
    const { Image: ExpoImage } = require('expo-image');
    const uri =
      source && typeof source === 'object' && 'uri' in source
        ? (source as { uri?: string }).uri
        : undefined;
    const expoSource = uri ? { uri, cacheKey: uri.split('?')[0] } : source;
    // memory-disk: high-churn surfaces (avatars re-rendering on every list
    // scroll) hit the in-memory tier instead of re-decoding from disk.
    return <ExpoImage source={expoSource} cachePolicy="memory-disk" {...(rest as object)} />;
  }
  return <RNImage source={source} {...rest} />;
}
