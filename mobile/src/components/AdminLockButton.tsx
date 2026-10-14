import React from 'react';
import { useRouter, type Href } from 'expo-router';

import { Colors } from '../constants';
import { IconButton } from './ui';
import { clearAdminToken } from '../services/adminToken';

// Lock Now affordance — sits in the `trailing` slot of <ScreenHero> on
// admin screens. Tapping clears the locally-stored admin token and
// routes back to profile-select.
//
// This does NOT bump household.admin_token_version server-side (per the
// PR α-1 design decision). The token simply expires naturally on other
// devices via its 30-minute TTL. "Lock Now" is a per-device privacy
// affordance, not a global revocation.
//
// Wired explicitly per-screen via ScreenHero's trailing slot rather than
// auto-injected so individual admin surfaces can opt out when needed
// (e.g. transient confirmation screens).
export function AdminLockButton() {
  const router = useRouter();
  const onLock = async () => {
    await clearAdminToken();
    router.replace('/profile-select' as Href);
  };
  return (
    <IconButton
      icon="lock-closed-outline"
      size={40}
      color={Colors.textSecondary}
      onPress={onLock}
      accessibilityLabel="Lock and switch profile"
    />
  );
}
