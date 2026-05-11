import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

// Admin context token storage. Native uses expo-secure-store; web falls back
// to localStorage (matches the JWT storage strategy in api.ts — not secure
// at rest, dev convenience only).
//
// The token itself is issued by the backend after master-PIN verification
// and is short-lived (30-min absolute TTL). Storing the expiry alongside
// lets the caller check freshness before firing requests, avoiding a
// guaranteed 403 round-trip when the token has already expired.

const ADMIN_TOKEN_KEY = 'hh_admin_token';
const ADMIN_TOKEN_EXPIRES_AT_KEY = 'hh_admin_token_expires_at';

const isWeb = Platform.OS === 'web';

async function storageSet(key: string, value: string): Promise<void> {
  if (isWeb) {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function storageGet(key: string): Promise<string | null> {
  if (isWeb) {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(key);
  }
  return SecureStore.getItemAsync(key);
}

async function storageDelete(key: string): Promise<void> {
  if (isWeb) {
    if (typeof window !== 'undefined') window.localStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export async function setAdminToken(token: string, expiresAtIso: string): Promise<void> {
  await storageSet(ADMIN_TOKEN_KEY, token);
  await storageSet(ADMIN_TOKEN_EXPIRES_AT_KEY, expiresAtIso);
}

export async function getAdminToken(): Promise<string | null> {
  const token = await storageGet(ADMIN_TOKEN_KEY);
  if (!token) return null;
  // Pre-emptively drop the token if it's already past its server-issued
  // expiry. Avoids attaching a guaranteed-403 header to outgoing requests.
  const expiresAt = await storageGet(ADMIN_TOKEN_EXPIRES_AT_KEY);
  if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) {
    await clearAdminToken();
    return null;
  }
  return token;
}

export async function clearAdminToken(): Promise<void> {
  await storageDelete(ADMIN_TOKEN_KEY);
  await storageDelete(ADMIN_TOKEN_EXPIRES_AT_KEY);
}
