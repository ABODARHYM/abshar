'use client';

import { useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';

type LocationSnapshot = { latitude?: number; longitude?: number; timestamp?: number };
type NativeLocationPlugin = { getLocationSnapshot(): Promise<LocationSnapshot> };
const NativeLocation = registerPlugin<NativeLocationPlugin>('AbsherPush');

export default function DriverLiveMap() {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const marker = useRef<any>(null);
  const [status, setStatus] = useState('بانتظار أول تحديث للموقع');

  useEffect(() => {
    let active = true;
    let watchId: number | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let leaflet: any = null;

    const update = (lat: number, lng: number, timestamp?: number) => {
      if (!active || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
      if (!map.current || !leaflet) return;
      const point = leaflet.latLng(lat, lng);
      if (!marker.current) {
        const pin = leaflet.divIcon({ html: '<div style="width:22px;height:22px;border:4px solid #fff;border-radius:50%;background:#16a34a;box-shadow:0 2px 10px #0008"></div>', className: '', iconSize: [22, 22], iconAnchor: [11, 11] });
        marker.current = leaflet.marker(point, { icon: pin }).addTo(map.current).bindPopup('موقع المندوب الحالي');
        map.current.setView(point, 16);
      } else {
        marker.current.setLatLng(point);
        if (map.current.getZoom() < 14) map.current.setView(point, 16);
      }
      const age = timestamp ? Math.max(0, Math.round((Date.now() - timestamp) / 1000)) : 0;
      setStatus(age > 120 ? 'آخر موقع مسجل قديم؛ جارٍ انتظار GPS حديث' : 'موقعك يتحدث تلقائيًا');
    };

    (async () => {
      try {
        leaflet = (await import('leaflet')).default;
        if (!active || !element.current) return;
        if (!document.querySelector('link[data-driver-leaflet]')) {
          const link = document.createElement('link');
          link.rel = 'stylesheet';
          link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
          link.dataset.driverLeaflet = 'true';
          document.head.appendChild(link);
        }
        map.current = leaflet.map(element.current, { center: [15.5, 44.0], zoom: 6, zoomControl: true });
        leaflet.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '© OpenStreetMap contributors',
          maxZoom: 19,
        }).addTo(map.current);

        if (Capacitor.isNativePlatform()) {
          const refresh = async () => {
            try {
              const snapshot = await NativeLocation.getLocationSnapshot();
              if (typeof snapshot.latitude === 'number' && typeof snapshot.longitude === 'number') {
                update(snapshot.latitude, snapshot.longitude, snapshot.timestamp);
              }
            } catch {
              setStatus('تعذر قراءة موقع GPS من خدمة Android');
            }
          };
          await refresh();
          poll = setInterval(() => void refresh(), 5000);
        } else if ('geolocation' in navigator) {
          watchId = navigator.geolocation.watchPosition(
            (position) => update(position.coords.latitude, position.coords.longitude, position.timestamp),
            () => setStatus('اسمح بالوصول إلى الموقع لتظهر حركتك على الخريطة'),
            { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
          );
        } else {
          setStatus('هذا الجهاز لا يدعم تحديد الموقع');
        }
      } catch {
        setStatus('تعذر تحميل الخريطة؛ تحقق من اتصال الإنترنت');
      }
    })();

    return () => {
      active = false;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      if (poll) clearInterval(poll);
      if (map.current) {
        map.current.remove();
        map.current = null;
        marker.current = null;
      }
    };
  }, []);

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--bg-border)]">
      <div ref={element} style={{ height: 260, width: '100%', background: '#17202b' }} />
      <div className="bg-[var(--bg-elevated)] px-3 py-2 text-xs font-bold text-[var(--text-muted)]" role="status" aria-live="polite">
        📍 {status}
      </div>
    </div>
  );
}
