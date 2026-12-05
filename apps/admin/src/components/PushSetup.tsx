'use client';

import { useCallback, useEffect, useState } from 'react';
import { authFetch } from '@/lib/auth';
import { disablePush, enablePush, Fetcher, getPushState, isNativeAndroidPush } from '@/lib/push';

const pushFetcher: Fetcher = (url, init) => authFetch(url, init);

export default function PushSetup() {
  const [supported, setSupported] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [permission, setPermission] = useState<NotificationPermission>('default');

  const syncSubscription = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const state = await getPushState(pushFetcher);
    if ('Notification' in window) setPermission(Notification.permission);
    setSupported(state !== 'unsupported' || (
      'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
    ));
    setSubscribed(state === 'on');
    if (state === 'unavailable') {
      setError('الإشعارات غير مفعلة على الخادم أو تعذرت مزامنة الاشتراك.');
    } else if (state === 'on' || state === 'off') {
      setError('');
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setSupported(isNativeAndroidPush() || ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window));
    void syncSubscription();
    const onResume = () => {
      if (document.visibilityState === 'visible') void syncSubscription();
    };
    window.addEventListener('focus', onResume);
    window.addEventListener('pageshow', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      window.removeEventListener('focus', onResume);
      window.removeEventListener('pageshow', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [syncSubscription]);

  const enable = async () => {
    setError('');
    setLoading(true);
    try {
      const state = await enablePush(pushFetcher);
      if ('Notification' in window) setPermission(Notification.permission);
      setSubscribed(state === 'on');
      if (state === 'pending') setError('تم إرسال طلب التسجيل. انتظر لحظات ثم أعد فتح إعدادات الإشعارات.');
      else if (state !== 'on') setError(state === 'denied' ? 'لم يتم السماح بالإشعارات' : 'تعذر تفعيل الإشعارات. حاول مرة أخرى.');
    } catch (e) {
      setError('تعذر تفعيل الإشعارات: ' + (e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const disable = async () => {
    setLoading(true);
    setError('');
    try {
      await disablePush(pushFetcher);
      setSubscribed(false);
    } catch (e) {
      setError('تعذر إيقاف الإشعارات: ' + (e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  if (!supported) return <div className="card bg-amber-500/10 border-amber-500/30"><p className="text-sm text-amber-400">⚠️ الإشعارات غير مدعومة في هذا المتصفح</p></div>;

  return (
    <div className="card">
      <div className="flex items-center gap-3 mb-3">
        <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-2xl ${subscribed ? 'bg-emerald-500/20' : 'bg-[var(--brand-red)]/20'}`}>{subscribed ? '🔔' : '🔕'}</div>
        <div className="flex-1">
          <h3 className="font-black">{subscribed ? 'الإشعارات مفعلة' : 'فعّل الإشعارات'}</h3>
          <p className="text-xs text-[var(--text-muted)]">{subscribed ? 'ستصلك تنبيهات الطلبات' : 'إشعارات فورية حتى لو التطبيق مغلق'}</p>
        </div>
      </div>
      {error && <div className="mb-3 p-2 rounded-lg bg-red-500/10 border border-red-500/30"><p className="text-xs text-red-400">{error}</p></div>}
      <button onClick={subscribed ? disable : enable} disabled={loading} className={`btn btn-full ${subscribed ? 'btn-ghost text-red-400' : 'btn-primary'}`}>
        {loading ? '⏳...' : subscribed ? '🔕 إيقاف' : '🔔 تفعيل'}
      </button>
      {permission === 'denied' && <p className="text-xs text-[var(--text-muted)] mt-2 text-center">افتح إعدادات المتصفح للسماح</p>}
    </div>
  );
}
