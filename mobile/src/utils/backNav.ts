/**
 * Back-navigation helpers (BACK_NAV_HOLISTIC_RECON).
 *
 * The `(app)` group is a flat Tabs navigator with `backBehavior="fullHistory"`
 * (app/(app)/_layout.tsx), so `router.back()` retraces the real visited
 * sequence. The one case history cannot cover is a deep link / cold start
 * where the target screen is the first thing mounted: `canGoBack()` is false
 * and a bare `back()` would dead-end. This helper generalizes the pattern
 * (auth)/vpc-verification and (admin)/rewards/delivery-history established:
 * pop real history when it exists, land on an explicit fallback when it
 * doesn't. ScreenHero uses it as its default onBack.
 */
import type { Href, Router } from 'expo-router';

/** Default no-history landing: the app group's first tab (Home). */
export const APP_HOME = '/(app)' as Href;

export function goBackOrFallback(router: Router, fallback: Href): void {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.navigate(fallback);
  }
}
