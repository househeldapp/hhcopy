import { api } from './api';
import type { AppNotification, NotificationType } from '../types';

interface ApiNotification {
  id: string;
  profile: string;
  type: NotificationType | string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

interface Paginated<T> {
  results: T[];
  count: number;
}

function map(n: ApiNotification): AppNotification {
  return {
    id: n.id,
    // Deliberate laundering point: the backend can ship a new type before
    // the client's union learns it, and this cast lets that string through.
    // Everything downstream that keys on type must therefore be TOTAL —
    // NotificationItem falls back to DEFAULT_ICON, getNotificationRoute
    // defaults to null, and the By Type grouping skips unknowns. Never
    // assume this cast guarantees a known union member.
    type: n.type as NotificationType,
    title: n.title,
    body: n.body,
    isRead: n.is_read,
    createdAt: n.created_at,
    data: n.data,
  };
}

export async function listNotifications(profileId: string): Promise<AppNotification[]> {
  const resp = await api.get<Paginated<ApiNotification>>('/notifications/', {
    params: { profile: profileId },
  });
  return resp.data.results.map(map);
}

/**
 * Admin-composed one-shot send (POST /notifications/send/). Omitting
 * recipientIds sends to ALL active household members. Returns the
 * server-confirmed count of notifications actually created (recipients
 * with notifications disabled are skipped server-side).
 */
export async function sendNotification(opts: {
  title: string;
  body: string;
  recipientIds?: string[];
}): Promise<number> {
  const payload: Record<string, unknown> = { title: opts.title, body: opts.body };
  if (opts.recipientIds) payload.recipients = opts.recipientIds;
  const resp = await api.post<{ sent: number }>('/notifications/send/', payload);
  return resp.data.sent;
}

export async function markRead(id: string): Promise<AppNotification> {
  const resp = await api.post<ApiNotification>(`/notifications/${id}/mark-read/`);
  return map(resp.data);
}

export async function markAllRead(profileId?: string): Promise<number> {
  const resp = await api.post<{ updated: number }>('/notifications/mark-all-read/', {
    profile: profileId,
  });
  return resp.data.updated;
}

export async function getUnreadCount(profileId?: string): Promise<number> {
  const resp = await api.get<{ count: number }>('/notifications/unread-count/', {
    params: profileId ? { profile: profileId } : undefined,
  });
  return resp.data.count;
}

export async function registerDeviceToken(
  profileId: string,
  token: string,
  platform: 'ios' | 'android' | 'web'
): Promise<void> {
  await api.post('/notifications/device-tokens/', {
    profile: profileId,
    token,
    platform,
  });
}

/**
 * Retire this device's token server-side (on logout). Household-scoped on the
 * backend, so it only deactivates the current session's binding — closing the
 * window where the next account on this device would still receive the prior
 * household's pushes before re-registering.
 *
 * opts carry an explicit JWT + short timeout for the local-first logout path,
 * where SecureStore is already cleared by the time this request goes out (the
 * request interceptor skips Authorization when no token is stored, so the
 * explicit header survives).
 */
export async function deregisterDeviceToken(
  token: string,
  opts?: { accessToken?: string | null; timeoutMs?: number }
): Promise<void> {
  await api.post(
    '/notifications/device-tokens/deregister/',
    { token },
    {
      headers: opts?.accessToken ? { Authorization: `Bearer ${opts.accessToken}` } : undefined,
      timeout: opts?.timeoutMs,
    }
  );
}
