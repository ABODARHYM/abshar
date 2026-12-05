import { Capacitor, registerPlugin } from '@capacitor/core';

interface AbsherNativePush {
  requestPermission(): Promise<{ granted: boolean }>;
  register(options: { vapid: string }): Promise<{ status: string }>;
  refreshRegistration(options: { vapid: string }): Promise<{ status: string }>;
  pendingSubscription(): Promise<{ subscription: { endpoint: string; keys: { p256dh: string; auth: string } } | null }>;
  activeSubscription(): Promise<{ subscription: { endpoint: string; keys: { p256dh: string; auth: string } } | null; distributorReady: boolean; notificationsEnabled: boolean }>;
  clearPendingSubscription(): Promise<void>;
  unregister(): Promise<{ status: string }>;
  consumePendingRoute(): Promise<{ route: string | null }>;
}

const NativePush = registerPlugin<AbsherNativePush>('AbsherPush');

export function isNativeAndroidPush(): boolean {
  return typeof window !== 'undefined' && Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function consumeNativePushRoute(): Promise<void> {
  if (!isNativeAndroidPush()) return;
  if (!localStorage.getItem('accessToken') && !localStorage.getItem('refreshToken')) return;
  const result = await NativePush.consumePendingRoute();
  const route = result.route;
  if (route && route !== '/' && route.startsWith('/') && !route.startsWith('//') &&
      (window.location.pathname + window.location.search + window.location.hash) !== route) {
    window.location.assign(route);
  }
}

async function syncNativeSubscription(fetcher: Fetcher): Promise<PushState> {
  const pending = await NativePush.pendingSubscription();
  const active = await NativePush.activeSubscription();
  if (!active.notificationsEnabled) return 'denied';
  const subscription = pending.subscription ?? (active.distributorReady ? active.subscription : null);
  if (subscription) {
    const response = await fetcher('/api/v1/notifications/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ ...subscription, userAgent: 'ABSHER BI Android UnifiedPush' }),
    });
    if (!response.ok) return 'unavailable';
    if (pending.subscription) await NativePush.clearPendingSubscription();
  }
  return active.subscription && active.distributorReady ? 'on' : 'off';
}

export async function refreshNativePushRegistration(fetcher: Fetcher): Promise<void> {
  if (!isNativeAndroidPush()) return;
  const active = await NativePush.activeSubscription();
  if (!active.subscription || !active.distributorReady) return;
  const keyResponse = await fetcher('/api/v1/notifications/push/public-key');
  if (!keyResponse.ok) return;
  const { publicKey, enabled } = await keyResponse.json() as { publicKey: string | null; enabled: boolean };
  if (enabled && publicKey) await NativePush.refreshRegistration({ vapid: publicKey });
}

export async function getNativePushState(fetcher: Fetcher): Promise<PushState> {
  if (!isNativeAndroidPush()) return 'unsupported';
  return syncNativeSubscription(fetcher);
}

export async function enableNativePush(fetcher: Fetcher): Promise<PushState> {
  const permission = await NativePush.requestPermission();
  if (!permission.granted) return 'denied';
  const keyResponse = await fetcher('/api/v1/notifications/push/public-key');
  if (!keyResponse.ok) return 'unavailable';
  const { publicKey, enabled } = await keyResponse.json() as { publicKey: string | null; enabled: boolean };
  if (!enabled || !publicKey) return 'unavailable';
  await NativePush.register({ vapid: publicKey });
  for (let attempt = 0; attempt < 15; attempt++) {
    const state = await syncNativeSubscription(fetcher);
    if (state === 'on') return 'on';
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  return 'pending';
}

export async function disableNativePush(fetcher: Fetcher): Promise<PushState> {
  const active = await NativePush.activeSubscription();
  if (active.subscription) {
    const response = await fetcher('/api/v1/notifications/push/unsubscribe', {
      method: 'DELETE',
      body: JSON.stringify({ endpoint: active.subscription.endpoint }),
    });
    if (!response.ok) throw new Error('unsubscribe-failed');
  }
  await NativePush.unregister();
  return 'off';
}

/**
 * Web Push (VAPID) من جهة المتصفح.
 * التدفق: الإذن → المفتاح العام من الـ backend → pushManager.subscribe → حفظ الاشتراك في الخادم.
 * يتطلب Service Worker مسجّلًا (/sw.js) و HTTPS (أو localhost). على iOS يعمل فقط بعد تثبيت التطبيق.
 */
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export type PushState = 'checking' | 'unsupported' | 'unavailable' | 'denied' | 'off' | 'on' | 'pending';

const BASE = '/api/v1/notifications/push';

export const plainFetch: Fetcher = (url, init = {}) => {
  const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
  return fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...((init.headers as Record<string, string> | undefined) ?? {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
};

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const current = sub.options?.applicationServerKey;
  if (!current) return false;
  const a = new Uint8Array(current);
  return a.length === key.length && a.every((v, i) => v === key[i]);
}

/** ينتظر الـ Service Worker لكن لا يعلّق للأبد إن فشل تسجيله. */
async function readyRegistration(timeoutMs = 6000): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('sw-timeout')), timeoutMs)),
  ]);
}

async function fetchPublicKey(fetcher: Fetcher): Promise<string | null> {
  const res = await fetcher(`${BASE}/public-key`);
  if (!res.ok) return null;
  const data = (await res.json()) as { publicKey: string | null; enabled: boolean };
  return data.enabled && data.publicKey ? data.publicKey : null;
}

async function saveSubscription(fetcher: Fetcher, sub: PushSubscription): Promise<boolean> {
  const res = await fetcher(`${BASE}/subscribe`, {
    method: 'POST',
    body: JSON.stringify({ ...sub.toJSON(), userAgent: navigator.userAgent.slice(0, 500) }),
  });
  return res.ok;
}

/** الحالة الحالية مع مزامنة الاشتراك تلقائيًا عند تدوير مفتاح VAPID، دون طلب إذن جديد. */
export async function getPushState(fetcher: Fetcher = plainFetch): Promise<PushState> {
  if (isNativeAndroidPush()) return getNativePushState(fetcher);
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const reg = await readyRegistration();
    let sub = await reg.pushManager.getSubscription();
    if (!sub || Notification.permission !== 'granted') return 'off';

    const publicKey = await fetchPublicKey(fetcher);
    if (!publicKey) return 'unavailable';
    const key = urlBase64ToUint8Array(publicKey);

    if (!sameKey(sub, key)) {
      // احذف سجل الطرفية القديمة من الخادم أولًا حتى لا يبقى اشتراك يتيم.
      const removed = await fetcher(`${BASE}/unsubscribe`, {
        method: 'DELETE',
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
      if (!removed.ok) return 'unavailable';
      await sub.unsubscribe();
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      });
    }

    return (await saveSubscription(fetcher, sub)) ? 'on' : 'unavailable';
  } catch {
    return 'unsupported';
  }
}

export async function enablePush(fetcher: Fetcher = plainFetch): Promise<PushState> {
  if (isNativeAndroidPush()) return enableNativePush(fetcher);
  if (!pushSupported()) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission === 'denied') return 'denied';
  if (permission !== 'granted') return 'off';

  const publicKey = await fetchPublicKey(fetcher);
  if (!publicKey) return 'unavailable';

  const reg = await readyRegistration();
  const key = urlBase64ToUint8Array(publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) {
    // اشتراك قديم بمفتاح VAPID مختلف (بعد تدوير المفاتيح) لن يعمل: نعيد الاشتراك
    await sub.unsubscribe();
    sub = null;
  }
  sub = sub ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));

  if (!(await saveSubscription(fetcher, sub))) throw new Error('save-failed');
  return 'on';
}

export async function disablePush(fetcher: Fetcher = plainFetch): Promise<PushState> {
  if (isNativeAndroidPush()) return disableNativePush(fetcher);
  if (!pushSupported()) return 'unsupported';
  try {
    const reg = await readyRegistration(2500);
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      await fetcher(`${BASE}/unsubscribe`, { method: 'DELETE', body: JSON.stringify({ endpoint }) }).catch(
        () => undefined,
      );
      await sub.unsubscribe();
    }
  } catch {
    /* لا نعطّل تسجيل الخروج بسبب فشل إلغاء الاشتراك */
  }
  return 'off';
}
