'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { authFetch } from '@/lib/auth';
import { enablePush, getPushState } from '@/lib/push';

const DISMISSED_KEY = 'absher_customer_push_prompt_dismissed';

export default function CustomerPushPrompt() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      if (!localStorage.getItem('accessToken')) {
        setOpen(false);
        return;
      }
      if (sessionStorage.getItem(DISMISSED_KEY)) return;
      if (typeof Notification !== 'undefined' && Notification.permission === 'denied') return;

      const state = await getPushState(authFetch);
      if (!cancelled) setOpen(state === 'off');
    };

    void check().catch(() => undefined);
    return () => { cancelled = true; };
  }, [pathname]);

  const enable = async () => {
    setBusy(true);
    setMessage('');
    try {
      const state = await enablePush(authFetch);
      if (state === 'on') {
        setOpen(false);
        sessionStorage.setItem(DISMISSED_KEY, '1');
      } else if (state === 'denied') {
        setMessage('لم تسمح بالإشعارات. يمكنك تفعيلها من إعدادات الموقع أو الجهاز.');
      } else if (state === 'pending') {
        setMessage('تم إرسال طلب التسجيل. انتظر قليلًا ثم تحقق من إعدادات الإشعارات.');
      } else {
        setMessage('تعذر تفعيل الإشعارات حاليًا. يمكنك المحاولة لاحقًا من صفحة الإشعارات.');
      }
    } catch {
      setMessage('تعذر تفعيل الإشعارات بسبب مشكلة اتصال. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  const later = () => {
    sessionStorage.setItem(DISMISSED_KEY, '1');
    setOpen(false);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="customer-push-title">
      <div className="w-full max-w-sm rounded-3xl border border-[var(--bg-border)] bg-[var(--bg-card)] p-5 shadow-2xl">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--brand-red)]/15 text-3xl">🔔</div>
        <h2 id="customer-push-title" className="text-center text-lg font-black">فعّل إشعارات أبشر بي</h2>
        <p className="mt-2 text-center text-sm leading-6 text-[var(--text-muted)]">
          ليصلك تحديث طلبك فورًا، ومعرفة قبول المتجر وتعيين المندوب ووصول الطلب.
        </p>
        {message && <p className="mt-3 rounded-xl bg-amber-500/10 p-3 text-center text-xs text-amber-300">{message}</p>}
        <button type="button" onClick={enable} disabled={busy} className="btn btn-primary btn-full mt-4">
          {busy ? 'جارٍ التفعيل…' : '🔔 تفعيل الإشعارات'}
        </button>
        <button type="button" onClick={later} disabled={busy} className="btn btn-ghost btn-full mt-2">
          لاحقًا
        </button>
      </div>
    </div>
  );
}
