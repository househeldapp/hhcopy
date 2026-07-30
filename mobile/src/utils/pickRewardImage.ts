import { pickImage } from './pickImage';

/**
 * Reward-image picker. Behaviour lives in the shared `pickImage` util (which
 * documents the two iOS picker landmines — no `allowsEditing` on the library
 * branch, and direct buttons only, never an ActionSheet action).
 *
 * Kept as a named wrapper so the reward surfaces keep their own breadcrumb
 * category: `reward.image` breadcrumbs were added to diagnose the QA-7
 * gallery bug and stay distinct from the profile avatar's.
 */
export async function pickRewardImage(source: 'camera' | 'library'): Promise<string | null> {
  return pickImage(source, { telemetryCategory: 'reward.image', quality: 0.7 });
}
