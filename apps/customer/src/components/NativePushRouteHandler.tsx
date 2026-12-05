'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { authFetch } from '@/lib/auth';
import { consumeNativePushRoute, getNativePushState, refreshNativePushRegistration } from '@/lib/push';

export default function NativePushRouteHandler() {
  const pathname = usePathname();
  useEffect(() => {
    const sync = () => {
      void consumeNativePushRoute();
      if (localStorage.getItem('accessToken') || localStorage.getItem('refreshToken')) {
        void getNativePushState(authFetch).catch(() => undefined);
      }
    };
    if (localStorage.getItem('accessToken') || localStorage.getItem('refreshToken')) {
      void getNativePushState(authFetch)
        .then(() => refreshNativePushRegistration(authFetch))
        .catch(() => undefined);
    }
    window.addEventListener('focus', sync);
    window.addEventListener('pageshow', sync);
    return () => {
      window.removeEventListener('focus', sync);
      window.removeEventListener('pageshow', sync);
    };
  }, []);

  useEffect(() => {
    void consumeNativePushRoute();
    if (localStorage.getItem('accessToken') || localStorage.getItem('refreshToken')) {
      void getNativePushState(authFetch).catch(() => undefined);
    }
  }, [pathname]);
  return null;
}
