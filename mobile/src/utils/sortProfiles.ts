import type { Profile } from '../types';

/**
 * Sort family-list profiles with admins (parents) at the top, then alphabetical
 * by name within each role group. Used everywhere a household member list is
 * surfaced (profile-select, Manage Profiles, Notification Settings) so the
 * order stays consistent across screens.
 */
export function sortProfilesParentsFirst<T extends Pick<Profile, 'role' | 'name'>>(
  profiles: T[]
): T[] {
  return [...profiles].sort((a, b) => {
    if (a.role === 'admin' && b.role !== 'admin') return -1;
    if (a.role !== 'admin' && b.role === 'admin') return 1;
    return a.name.localeCompare(b.name);
  });
}
