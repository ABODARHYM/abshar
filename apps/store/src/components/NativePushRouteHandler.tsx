'use client';

import { useEffect } from 'react';
import { consumeNativePushRoute } from '@/lib/push';

export default function NativePushRouteHandler() {
  useEffect(() => {
    const consume = () => { void consumeNativePushRoute(); };
    consume();
    window.addEventListener('focus', consume);
    window.addEventListener('pageshow', consume);
    return () => {
      window.removeEventListener('focus', consume);
      window.removeEventListener('pageshow', consume);
    };
  }, []);
  return null;
}
