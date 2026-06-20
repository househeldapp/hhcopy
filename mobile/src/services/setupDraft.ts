/**
 * R2 — local setup-draft persistence (client-side buffering).
 *
 * The new onboarding flow holds the full setup payload CLIENT-SIDE until the $1
 * payment confirms and `commit-setup` runs (COPPA data-minimization: no child
 * PII reaches the server pre-consent). This module is the local store that
 * replaces the old `AnonymousSession` server draft:
 *
 *   - the bulky, non-secret draft (household name, members incl. name/DOB,
 *     chores, rewards, allowance, reset days) → a JSON file in the app's
 *     private sandbox via expo-file-system (no size limit; native module is in
 *     the binary, so OTA-safe).
 *   - the master PIN (the one secret) → expo-secure-store (keychain), never the
 *     plaintext file.
 *
 * Web has no expo-file-system / SecureStore — fall back to localStorage (same
 * split api.ts/setupStore already use). Reinstall loses the draft by design
 * (accepted residual: entitlement persists server-side; the user re-enters the
 * setup form — no double charge, consent stands).
 */

import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
// Legacy FS surface (documentDirectory + read/write/delete) — stable across the
// SDK 54 expo-file-system rewrite. Native module confirmed in the binary.
import * as FileSystem from 'expo-file-system/legacy';

import type { SetupAllowance, SetupChore, SetupMember, SetupReward } from './setup';

const MASTER_PIN_KEY = 'hh_setup_master_pin';
const DRAFT_WEB_KEY = 'hh_setup_draft';
const DRAFT_FILENAME = 'hh_setup_draft.json';

const isWeb = Platform.OS === 'web';

function draftPath(): string {
  return `${FileSystem.documentDirectory ?? ''}${DRAFT_FILENAME}`;
}

/** The buffered draft shape — everything EXCEPT the master PIN (held separately). */
export interface SetupDraft {
  householdName: string;
  members: SetupMember[];
  chores: SetupChore[];
  rewards: SetupReward[];
  allowance: SetupAllowance;
  weeklyResetDay: number;
  monthlyResetDay: number;
}

export interface LoadedDraft {
  draft: SetupDraft | null;
  masterPin: string;
}

export async function saveDraft(draft: SetupDraft, masterPin: string): Promise<void> {
  const json = JSON.stringify(draft);
  if (isWeb) {
    if (typeof window !== 'undefined') window.localStorage.setItem(DRAFT_WEB_KEY, json);
    // On web SecureStore is unavailable; the PIN rides the same localStorage
    // blob (web is dev/preview only — native is the source of truth).
    if (typeof window !== 'undefined' && masterPin) {
      window.localStorage.setItem(MASTER_PIN_KEY, masterPin);
    }
    return;
  }
  await FileSystem.writeAsStringAsync(draftPath(), json);
  if (masterPin) {
    await SecureStore.setItemAsync(MASTER_PIN_KEY, masterPin);
  } else {
    await SecureStore.deleteItemAsync(MASTER_PIN_KEY).catch(() => {});
  }
}

export async function loadDraft(): Promise<LoadedDraft> {
  if (isWeb) {
    if (typeof window === 'undefined') return { draft: null, masterPin: '' };
    const raw = window.localStorage.getItem(DRAFT_WEB_KEY);
    const masterPin = window.localStorage.getItem(MASTER_PIN_KEY) ?? '';
    return { draft: raw ? (JSON.parse(raw) as SetupDraft) : null, masterPin };
  }
  const masterPin = (await SecureStore.getItemAsync(MASTER_PIN_KEY)) ?? '';
  const info = await FileSystem.getInfoAsync(draftPath());
  if (!info.exists) return { draft: null, masterPin };
  const raw = await FileSystem.readAsStringAsync(draftPath());
  return { draft: JSON.parse(raw) as SetupDraft, masterPin };
}

export async function clearDraft(): Promise<void> {
  if (isWeb) {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(DRAFT_WEB_KEY);
      window.localStorage.removeItem(MASTER_PIN_KEY);
    }
    return;
  }
  await SecureStore.deleteItemAsync(MASTER_PIN_KEY).catch(() => {});
  const info = await FileSystem.getInfoAsync(draftPath());
  if (info.exists) await FileSystem.deleteAsync(draftPath(), { idempotent: true });
}
