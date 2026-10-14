import { useCallback } from 'react';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';

/**
 * Where a setup step's Continue goes (sweep S-03).
 *
 * Review's Edit links open a step with `?from=review`. Continue then goes
 * straight back to Review — it used to push the NEXT step, so editing the
 * members walked the parent through chores, rewards and allowance again.
 * Review pushed the step, so popping returns to it with its state intact.
 * Without the marker (the normal forward flow) Continue pushes `next`.
 */
export function useSetupContinue(next: Href): () => void {
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const fromReview = from === 'review';
  return useCallback(() => {
    if (fromReview) router.back();
    else router.push(next);
  }, [fromReview, router, next]);
}
