'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { authFetch } from '@/lib/auth';
import { consumeNativePushRoute, getNativePushState, refreshNativePushRegistration } from '@/lib/push';

export default function NativePushRouteHandler() {
  const pathname = usePathname();
  useEffect(() => {
    const consume = () => {
      void consumeNativePushRoute();
      if (localStorage.getItem('accessToken') || localStorage.getItem('refreshToken')) {
        void getNativePushState(authFetch)
          .then(() => refreshNativePushRegistration(authFetch))
          .catch(() => undefined);
      }
    };
    consume();
    window.addEventListener('focus', consume);
    window.addEventListener('pageshow', consume);
    return () => {
      window.removeEventListener('focus', consume);
      window.removeEventListener('pageshow', consume);
    };
  }, [pathname]);
  return null;
}
