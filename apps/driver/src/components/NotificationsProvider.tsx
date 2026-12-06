'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useNotifications } from '@/hooks/useNotifications';

interface Props {
  children: React.ReactNode;
}

export default function NotificationsProvider({ children }: Props) {
  const pathname = usePathname();
  const [userId, setUserId] = useState<string>('');
  const [token, setToken] = useState<string>('');

  useEffect(() => {
    const syncAuth = () => {
      const currentToken = localStorage.getItem('accessToken') || '';
      const rawUser = localStorage.getItem('user');
      if (!currentToken) {
        setToken('');
        setUserId('');
        return;
      }

      let uid = '';
      if (rawUser) {
        try {
          const u = JSON.parse(rawUser);
          uid = u.id || u.userId || u.user_id || '';
        } catch {}
      }
      if (!uid) {
        try {
          const payload = JSON.parse(atob(currentToken.split('.')[1]));
          uid = payload.sub || payload.userId || payload.id || '';
        } catch {}
      }
      setToken(currentToken);
      setUserId(uid);
      if (!uid) console.warn('[Notifications] userId غير موجود — WS لن يتصل');
    };

    syncAuth();
    window.addEventListener('absher:auth-changed', syncAuth);
    window.addEventListener('storage', syncAuth);
    return () => {
      window.removeEventListener('absher:auth-changed', syncAuth);
      window.removeEventListener('storage', syncAuth);
    };
  }, [pathname]);

  useNotifications({
    userId,
    role: 'driver',
    token,
    handlers: {
      ORDER_CREATED: (d) => {
        console.log('🆕 طلب جديد:', d?.orderNumber);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('notification:refresh'));
          window.dispatchEvent(new CustomEvent('notification:new-order', { detail: d }));
        }
      },
      ORDER_READY: (d) => {
        console.log('📦 عرض توصيل جديد:', d?.orderNumber);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('notification:refresh'));
          window.dispatchEvent(new CustomEvent('notification:new-order', { detail: d }));
        }
      },
      DRIVER_ASSIGNED: () => {
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('notification:refresh'));
      },
      ORDER_CANCELLED: () => {
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('notification:refresh'));
      },
      onAny: (n) => console.log('🔔 إشعار:', n.type, n.body),
    },
  });

  return <>{children}</>;
}
