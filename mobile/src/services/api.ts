import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

const BASE_URL =
  (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ??
  process.env.EXPO_PUBLIC_API_URL ??
  'http://localhost:8000';

export const ACCESS_TOKEN_KEY = 'hh_access_token';
export const REFRESH_TOKEN_KEY = 'hh_refresh_token';

// expo-secure-store is native-only. On web we fall back to localStorage.
// Note: web storage is NOT secure at rest — this is a dev-convenience only,
// production web clients should use httpOnly cookies via a reverse proxy.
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

export async function setTokens(access: string, refresh: string): Promise<void> {
  await storageSet(ACCESS_TOKEN_KEY, access);
  await storageSet(REFRESH_TOKEN_KEY, refresh);
}

export async function clearTokens(): Promise<void> {
  await storageDelete(ACCESS_TOKEN_KEY);
  await storageDelete(REFRESH_TOKEN_KEY);
}

export async function getAccessToken(): Promise<string | null> {
  return storageGet(ACCESS_TOKEN_KEY);
}

export async function getRefreshToken(): Promise<string | null> {
  return storageGet(REFRESH_TOKEN_KEY);
}

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const refresh = await getRefreshToken();
      if (!refresh) return null;
      const resp = await axios.post<{ access: string; refresh?: string }>(
        `${BASE_URL}/api/auth/refresh/`,
        { refresh }
      );
      const newAccess = resp.data.access;
      const newRefresh = resp.data.refresh ?? refresh;
      await setTokens(newAccess, newRefresh);
      return newAccess;
    } catch {
      await clearTokens();
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export const api: AxiosInstance = axios.create({
  baseURL: `${BASE_URL}/api`,
  headers: { 'Content-Type': 'application/json' },
  // 60s — Heroku can take 10+ seconds to respond on first hit after dyno
  // sleep. The previous 10s caused loadFromApi to time out and the bare
  // catch swallowed the error, leaving the store empty and the UI on 0/0.
  timeout: 60_000,
});

api.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  const token = await getAccessToken();
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  r => r,
  async (error: AxiosError) => {
    const original = error.config as InternalAxiosRequestConfig & { _retried?: boolean };
    if (error.response?.status === 401 && !original._retried) {
      original._retried = true;
      const newAccess = await refreshAccessToken();
      if (newAccess) {
        if (original.headers) original.headers.Authorization = `Bearer ${newAccess}`;
        return api.request(original);
      }
    }
    return Promise.reject(error);
  }
);

export const API_BASE_URL = BASE_URL;
