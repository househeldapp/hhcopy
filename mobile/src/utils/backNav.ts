/**
 * Back-navigation helpers (BACK_NAV_HOLISTIC_RECON).
 *
 * The `(app)` group is a flat Tabs navigator with `backBehavior="fullHistory"`
 * (app/(app)/_layout.tsx), so `router.back()` retraces the real visited
 * sequence. The one case history cannot cover is a deep link / cold start
 * where the target screen is the first thing mounted: `canGoBack()` is false
 * and a bare `back()` would dead-end. This helper generalizes the pattern
 * (admin)/rewards/delivery-history established: pop real history when it
 * exists, land on an explicit fallback when it doesn't. ScreenHero uses it as
 * its default onBack. (The pattern's other original site,
 * (auth)/vpc-verification, was removed with the $0.50 VPC flow.)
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

/**
 * (setup)-stack variant (FINAL_POLISH §3 back-trap): pop real history when
 * it exists, otherwise REPLACE with the step-chain predecessor.
 *
 * Replace — not navigate/push — on purpose: the resume path mounts a
 * (setup) screen as the only history entry, and a fallback that PUSHES
 * creates forward history inside the review⇄account⇄payment cluster,
 * which is exactly the back-loop being fixed. With replace, every
 * fallback hop keeps the stack single-entry and the walk-up
 * (payment → review → allowance → … → welcome) strictly descends the
 * step order, so it terminates at welcome (which offers Log In) and can
 * never cycle. Tabs get fullHistory (#521); a Stack gets this.
 */
export function goBackOrReplace(router: Router, fallback: Href): void {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace(fallback);
  }
}
