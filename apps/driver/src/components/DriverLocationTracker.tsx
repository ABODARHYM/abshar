'use client';

import { useEffect, useRef, useState } from 'react';
import { authFetch } from '@/lib/auth';
import { Capacitor, registerPlugin } from '@capacitor/core';

type NativeLocationPlugin = {
  startLocationTracking(options: { accessToken: string; refreshToken: string; apiBaseUrl: string }): Promise<{ started: boolean }>;
  stopLocationTracking(): Promise<{ stopped: boolean }>;
  getLocationAuth(): Promise<{ accessToken: string; refreshToken: string }>;
};
const NativeLocation = registerPlugin<NativeLocationPlugin>('AbsherPush');

type LocationState = 'checking' | 'tracking' | 'permission' | 'offline' | 'error';

export default function DriverLocationTracker() {
  const [state, setState] = useState<LocationState>('checking');
  const [message, setMessage] = useState('');
  const lastPosition = useRef<GeolocationPosition | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    let disposed = false;
    let watchId: number | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let profilePoll: ReturnType<typeof setInterval> | null = null;

    const sendPosition = async (position: GeolocationPosition) => {
      if (sending.current || disposed) return;
      sending.current = true;
      try {
        const response = await authFetch('/api/v1/driver/location', {
          method: 'POST',
          body: JSON.stringify({
            latitude: Number(position.coords.latitude.toFixed(6)),
            longitude: Number(position.coords.longitude.toFixed(6)),
          }),
        });
        if (!response.ok) throw new Error('تعذر حفظ موقعك في الخادم');
        if (!disposed) {
          setState('tracking');
          setMessage('موقعك محدث — يمكنك استقبال الطلبات');
        }
      } catch {
        if (!disposed) {
          setState('error');
          setMessage('تعذر تحديث موقعك. تحقق من اتصال الإنترنت');
        }
      } finally {
        sending.current = false;
      }
    };

    const stopTracking = (stopNative = true) => {
      if (stopNative && Capacitor.isNativePlatform()) {
        void NativeLocation.stopLocationTracking().catch(() => undefined);
      }
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      watchId = null;
      if (heartbeat) clearInterval(heartbeat);
      heartbeat = null;
    };

    const startTracking = async () => {
      if (Capacitor.isNativePlatform()) {
        try {
          const accessToken = localStorage.getItem('accessToken') || '';
          const refreshToken = localStorage.getItem('refreshToken') || '';
          await NativeLocation.startLocationTracking({
            accessToken,
            refreshToken,
            apiBaseUrl: window.location.origin,
          });
          if (!disposed) {
            setState('tracking');
            setMessage('خدمة Android تحدث موقعك تلقائيًا حتى عند تصغير التطبيق');
          }
        } catch {
          if (!disposed) {
            setState('error');
            setMessage('تعذر تشغيل التتبع بالخلفية. تحقق من إذن الموقع');
          }
        }
        return;
      }
      if (!('geolocation' in navigator)) {
        setState('error');
        setMessage('جهازك لا يدعم تحديد الموقع');
        return;
      }
      if (watchId !== null) return;

      setState('permission');
      setMessage('بانتظار السماح بالوصول إلى موقعك');
      watchId = navigator.geolocation.watchPosition(
        (position) => {
          lastPosition.current = position;
          void sendPosition(position);
        },
        (error) => {
          if (disposed) return;
          setState(error.code === error.PERMISSION_DENIED ? 'permission' : 'error');
          setMessage(
            error.code === error.PERMISSION_DENIED
              ? 'اسمح للتطبيق بالوصول إلى الموقع لتستقبل طلبات التوصيل'
              : 'تعذر تحديد موقعك. فعّل GPS وحاول مجددًا',
          );
        },
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
      );
      heartbeat = setInterval(() => {
        const latest = lastPosition.current;
        if (latest && Date.now() - latest.timestamp <= 90000) {
          void sendPosition(latest);
        } else if (!disposed) {
          setState('error');
          setMessage('لم يصل تحديث GPS حديث. أبقِ التطبيق مفتوحًا وتأكد من تفعيل الموقع');
        }
      }, 60000);
    };

    const checkAvailability = async () => {
      // لا تستدعِ API المحمي قبل تسجيل الدخول؛ هذا يمنع 401 المتكرر على صفحة الدخول.
      if (!localStorage.getItem('accessToken')) {
        stopTracking();
        if (!disposed) {
          setState('offline');
          setMessage('سجّل الدخول لتفعيل تتبع الموقع');
        }
        return;
      }
      try {
        const response = await authFetch('/api/v1/driver/profile');
        if (!response.ok) return;
        const profile = await response.json();
        if (disposed) return;
        if (profile.availability === 'online' || profile.availability === 'busy') {
          void startTracking();
        } else {
          stopTracking();
          setState('offline');
          setMessage('فعّل حالة الاتصال لتحديث موقعك واستقبال الطلبات');
        }
      } catch {
        if (!disposed) {
          setState('error');
          setMessage('تعذر التحقق من حالة الاتصال');
        }
      }
    };


    const syncNativeTokens = async () => {
      if (!Capacitor.isNativePlatform()) return;
      try {
        const tokens = await NativeLocation.getLocationAuth();
        if (tokens.accessToken) localStorage.setItem('accessToken', tokens.accessToken);
        if (tokens.refreshToken) localStorage.setItem('refreshToken', tokens.refreshToken);
      } catch {
        // The native bridge may be unavailable during WebView startup.
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void syncNativeTokens();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', syncNativeTokens);

    void checkAvailability();
    profilePoll = setInterval(() => void checkAvailability(), 30000);

    return () => {
      disposed = true;
      stopTracking(false);
      if (profilePoll) clearInterval(profilePoll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', syncNativeTokens);
    };
  }, []);

  if (state === 'tracking') return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`mx-3 mt-3 rounded-xl border px-3 py-2 text-xs font-bold ${
        state === 'error' || state === 'permission'
          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
          : 'border-blue-500/30 bg-blue-500/10 text-blue-300'
      }`}
    >
      📍 {message || 'جارٍ التحقق من موقعك...'}
    </div>
  );
}
