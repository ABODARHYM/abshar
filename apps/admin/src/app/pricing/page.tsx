'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import AdminHeader from '@/components/AdminHeader';
import { authFetch } from '@/lib/auth';

type Zone = {
  id: string; city: string; name_ar: string; name_en?: string;
  district_id?: string | null; district_name_ar?: string | null; district_source_status?: string | null;
  city_source_status?: string | null; governorate_source_status?: string | null; governorate_name_ar?: string | null;
  coverage_status?: 'unverified' | 'verified' | 'rejected'; is_active?: boolean;
};
type Tier = {
  id: string; zone_id: string; min_distance_km: string | number;
  max_distance_km: string | number | null; delivery_fee: string | number; fee_per_km: string | number; is_active: boolean;
};

function hasCompleteDistanceCoverage(tiers: Tier[]): boolean {
  const active = tiers.filter((tier) => tier.is_active)
    .slice().sort((a, b) => Number(a.min_distance_km) - Number(b.min_distance_km));
  if (!active.length || Number(active[0].min_distance_km) !== 0) return false;
  for (let index = 0; index < active.length; index++) {
    const tier = active[index];
    const min = Number(tier.min_distance_km);
    const max = tier.max_distance_km === null ? null : Number(tier.max_distance_km);
    const fee = Number(tier.fee_per_km);
    if (!Number.isFinite(min) || min < 0 || !Number.isFinite(fee) || fee <= 0
        || (max !== null && (!Number.isFinite(max) || max <= min))) return false;
    if (max === null) return index === active.length - 1;
    if (index === active.length - 1 || Number(active[index + 1].min_distance_km) !== max) return false;
  }
  return false;
}

export default function PricingPage() {
  const [zones, setZones] = useState<Zone[]>([]);
  const [zoneId, setZoneId] = useState('');
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [routingConfigured, setRoutingConfigured] = useState(false);
  const [routingTest, setRoutingTest] = useState<{
    configured: boolean; success: boolean; routeDistanceKm: number | null;
    latencyMs: number; message: string;
  } | null>(null);
  const [testingRouting, setTestingRouting] = useState(false);
  const [form, setForm] = useState({ minDistanceKm: '0', maxDistanceKm: '2', feePerKm: '' });
  const [editingTierId, setEditingTierId] = useState<string | null>(null);
  const [editingFee, setEditingFee] = useState('');
  const [editingMin, setEditingMin] = useState('');
  const [editingMax, setEditingMax] = useState('');
  const selectedZoneForTiers = zones.find((zone) => zone.id === zoneId);
  const hasOpenEndedActiveTier = tiers.some((tier) => tier.is_active && tier.max_distance_km === null);

  const loadZones = useCallback(async () => {
    const [response, routingResponse] = await Promise.all([
      authFetch('/api/v1/pricing/zones/admin'),
      authFetch('/api/v1/pricing/routing/status'),
    ]);
    if (!response.ok) throw new Error('تعذر تحميل مناطق التوصيل');
    const data = await response.json();
    const routingData = routingResponse.ok ? await routingResponse.json() : { configured: false };
    setRoutingConfigured(routingData.configured === true);
    const rows = Array.isArray(data) ? data : [];
    setZones(rows);
    const usable = rows.find((zone: Zone) => zone.city_source_status === 'verified'
      && zone.governorate_source_status === 'verified'
      && (!zone.district_id || zone.district_source_status === 'verified' || zone.district_source_status === 'community_verified'));
    // Legacy zones remain manageable for pricing configuration while activation stays blocked.
    const initialZoneId = usable?.id ?? rows[0]?.id;
    if ((!zoneId || !rows.some((zone: Zone) => zone.id === zoneId)) && initialZoneId) setZoneId(initialZoneId);
  }, [zoneId]);

  const loadTiers = useCallback(async () => {
    if (!zoneId) { setTiers([]); return; }
    const response = await authFetch(`/api/v1/pricing/zones/${zoneId}/distance-tiers`);
    if (!response.ok) throw new Error('تعذر تحميل شرائح المسافة');
    const data = await response.json();
    setTiers(Array.isArray(data) ? data : []);
  }, [zoneId]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await loadZones();
        if (active) setError('');
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'حدث خطأ');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [loadZones]);

  useEffect(() => {
    let active = true;
    loadTiers().catch((e) => { if (active) setError(e instanceof Error ? e.message : 'تعذر تحميل الشرائح'); });
    return () => { active = false; };
  }, [loadTiers]);

  const testRoutingProvider = async () => {
    setTestingRouting(true);
    setRoutingTest(null);
    setError('');
    try {
      const response = await authFetch('/api/v1/pricing/routing/test', { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(response.status === 403
          ? 'لا تملك صلاحية اختبار مزود الطرق (zones.manage).'
          : body.message || 'تعذر تنفيذ اختبار مزود الطرق.');
      }
      setRoutingTest({
        configured: body.configured === true,
        success: body.success === true,
        routeDistanceKm: typeof body.routeDistanceKm === 'number' ? body.routeDistanceKm : null,
        latencyMs: Number.isFinite(Number(body.latencyMs)) ? Number(body.latencyMs) : 0,
        message: typeof body.message === 'string' ? body.message : 'انتهى الاختبار دون تفاصيل إضافية.',
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر اختبار مزود الطرق.');
    } finally {
      setTestingRouting(false);
    }
  };

  const createTier = async (event: FormEvent) => {
    event.preventDefault();
    if (!zoneId) return;
    setSaving(true); setError('');
    const minDistanceKm = Number(form.minDistanceKm);
    const maxDistanceKm = form.maxDistanceKm.trim() === '' ? null : Number(form.maxDistanceKm);
    const feePerKm = Number(form.feePerKm);
    if (!Number.isFinite(minDistanceKm) || minDistanceKm < 0
        || (maxDistanceKm !== null && (!Number.isFinite(maxDistanceKm) || maxDistanceKm <= minDistanceKm))
        || !form.feePerKm.trim() || !Number.isFinite(feePerKm) || feePerKm <= 0) {
      setError('تحقق من حدود المسافة، وأدخل سعراً لكل كيلومتر أكبر من صفر.');
      setSaving(false);
      return;
    }
    try {
      const response = await authFetch(`/api/v1/pricing/zones/${zoneId}/distance-tiers`, {
        method: 'POST',
        body: JSON.stringify({ minDistanceKm, maxDistanceKm, feePerKm }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || 'تعذر حفظ شريحة المسافة');
      setForm({ minDistanceKm: maxDistanceKm === null ? '0' : String(maxDistanceKm), maxDistanceKm: '', feePerKm: '' });
      await loadTiers();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر حفظ الشريحة');
    } finally { setSaving(false); }
  };

  const saveTier = async (id: string) => {
    const minDistanceKm = Number(editingMin);
    const maxDistanceKm = editingMax.trim() === '' ? null : Number(editingMax);
    const feePerKm = Number(editingFee);
    if (!Number.isFinite(minDistanceKm) || minDistanceKm < 0
        || (maxDistanceKm !== null && (!Number.isFinite(maxDistanceKm) || maxDistanceKm <= minDistanceKm))
        || !editingFee.trim() || !Number.isFinite(feePerKm) || feePerKm <= 0) {
      setError('تحقق من حدود المسافة، وأدخل سعراً موجباً لكل كيلومتر قبل الحفظ.');
      return;
    }
    if (!confirm('سيُطبّق تعديل حدود الشريحة وسعر الكيلومتر على الطلبات القادمة فقط، ولن تتغير رسوم الطلبات السابقة. هل تريد المتابعة؟')) return;
    setSaving(true); setError('');
    try {
      const updatePayload = selectedZoneForTiers?.is_active ? { feePerKm } : { minDistanceKm, maxDistanceKm, feePerKm };
      const response = await authFetch(`/api/v1/pricing/distance-tiers/${id}`, {
        method: 'PATCH', body: JSON.stringify(updatePayload),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || 'تعذر تعديل شريحة المسافة');
      setEditingTierId(null); setEditingFee(''); setEditingMin(''); setEditingMax('');
      if (maxDistanceKm !== null) {
        setForm((current) => ({ ...current, minDistanceKm: String(maxDistanceKm), maxDistanceKm: '' }));
      }
      await loadTiers();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تعديل شريحة المسافة؛ أوقف المنطقة أولاً إذا كنت تغيّر حدود الشريحة.');
    } finally { setSaving(false); }
  };

  const deactivate = async (id: string) => {
    if (!confirm('هل تريد إيقاف هذه الشريحة؟')) return;
    setSaving(true); setError('');
    try {
      const response = await authFetch(`/api/v1/pricing/distance-tiers/${id}`, { method: 'DELETE' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || 'تعذر إيقاف الشريحة');
      await loadTiers();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر إيقاف الشريحة');
    } finally { setSaving(false); }
  };

  const reactivate = async (id: string) => {
    setSaving(true); setError('');
    try {
      const response = await authFetch(`/api/v1/pricing/distance-tiers/${id}`, {
        method: 'PATCH', body: JSON.stringify({ isActive: true }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || 'تعذر إعادة تفعيل الشريحة؛ تحقق من عدم تداخلها مع شريحة نشطة.');
      await loadTiers();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر إعادة تفعيل الشريحة');
    } finally { setSaving(false); }
  };

  return (
    <div style={{ padding: '24px', maxWidth: 1100, margin: '0 auto' }}>
      <AdminHeader title="🚚 تعرفة التوصيل" subtitle="شرائح المسافة لكل مدينة ومنطقة" />
      {error && <div role="alert" className="card mb-4 border border-red-500/40 text-red-600">{error}</div>}
      <section className="card p-4 mb-5">
        <label className="block text-sm font-bold mb-2">مدينة / منطقة التوصيل</label>
        <select className="input w-full" value={zoneId} onChange={(e) => {
          setZoneId(e.target.value); setEditingTierId(null); setEditingFee(''); setEditingMin(''); setEditingMax('');
        }}>
          <option value="">اختر المنطقة</option>
          {zones.map((z) => {
            const legacy = z.city_source_status !== 'verified' || z.governorate_source_status !== 'verified'
              || Boolean(z.district_id && z.district_source_status !== 'verified' && z.district_source_status !== 'community_verified');
            return <option key={z.id} value={z.id}>{z.city}{z.district_name_ar ? ` — ${z.district_name_ar}` : ''} — {z.name_ar}{legacy ? ' — جغرافيا غير موثقة (إدارة رسوم فقط)' : z.coverage_status === 'verified' ? ' — حدود معتمدة' : ' — الحدود غير معتمدة'}</option>;
          })}
        </select>
        {!loading && zones.length === 0 && <p className="text-sm text-amber-500 mt-2">لا توجد مناطق تشغيلية. أنشئ منطقة وارسم حدودها من صفحة مناطق التغطية.</p>}
        {zones.length > 0 && <p className="text-xs text-[var(--text-muted)] mt-2">يمكن إدارة شرائح وأسعار السجلات القديمة هنا، لكن لا يمكن تفعيل منطقة قبل توثيق المحافظة والمدينة والحي واعتماد حدود التغطية.</p>}
      </section>
      {zoneId && (() => {
        const selected = zones.find((z) => z.id === zoneId);
        const legacy = Boolean(selected && (selected.city_source_status !== 'verified' || selected.governorate_source_status !== 'verified'
          || (selected.district_id && selected.district_source_status !== 'verified' && selected.district_source_status !== 'community_verified')));
        const activeTierCount = tiers.filter((tier) => tier.is_active).length;
        const hasActiveTier = activeTierCount > 0;
        const completeDistanceCoverage = hasCompleteDistanceCoverage(tiers);
        const canActivate = selected?.coverage_status === 'verified' && !legacy
          && completeDistanceCoverage && routingConfigured;
        return <section className="card p-4 mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-bold">حالة تشغيل المنطقة</div>
            <div className="text-xs text-[var(--text-muted)] mt-1">المحافظة: {selected?.governorate_name_ar || 'غير موثقة'} — الحي: {selected?.district_name_ar || 'نطاق المدينة'} — التغطية: {selected?.coverage_status === 'verified' ? 'معتمدة' : 'غير معتمدة'} — التشغيل: {selected?.is_active ? 'نشط' : 'متوقف'}</div>
            <div className="text-xs mt-1">شرائح الرسوم النشطة: {activeTierCount} — تغطية المسافات: {completeDistanceCoverage ? 'متصلة من صفر إلى نهاية مفتوحة' : 'غير مكتملة'} — مزود الطرق: {routingConfigured ? 'ORS مضبوط' : 'غير مهيأ'}</div>
            {legacy && <div className="text-xs text-amber-600 mt-1">هذه منطقة قديمة غير موثقة: يمكنك ضبط أسعارها وشرائحها، لكن التفعيل محظور حتى توثيق التسلسل الجغرافي واعتماد حدودها.</div>}
            {!selected?.is_active && hasActiveTier && <div className="text-xs text-amber-600 mt-1">راجع استمرارية حدود الشرائح وتغطية كامل المسافات المطلوبة؛ أي مسافة لا تطابق شريحة نشطة لن تحصل على عرض سعر.</div>}
            {!selected?.is_active && !hasActiveTier && <div className="text-xs text-amber-600 mt-1">أضف شرائح مسافة بسعر موجب لكل كيلومتر قبل تفعيل المنطقة.</div>}
            {!selected?.is_active && hasActiveTier && !completeDistanceCoverage && <div className="text-xs text-amber-600 mt-1">يجب أن تبدأ أول شريحة من 0 كم، وأن تتصل الشرائح دون فجوات، وتنتهي شريحة أخيرة بنهاية مفتوحة.</div>}
            {!selected?.is_active && !routingConfigured && <div className="text-xs text-amber-600 mt-1">يجب ضبط عنوان ORS الرسمي ومفتاح ROUTING_API_KEY في إعدادات Backend Staging.</div>}
            {selected?.is_active && <div className="text-xs text-amber-600 mt-1">المنطقة نشطة: يمكن تعديل الرسوم للطلبات الجديدة، لكن يجب إيقاف المنطقة قبل تغيير حدود الشرائح أو إيقاف شريحة.</div>}
          </div>
          <button type="button" className="btn btn-primary" disabled={saving || (selected?.is_active ? false : legacy || !canActivate)} onClick={async () => {
            setSaving(true); setError('');
            try {
              const response = await authFetch(`/api/v1/pricing/zones/${zoneId}`, { method: 'PATCH', body: JSON.stringify({ isActive: !selected?.is_active }) });
              const body = await response.json().catch(() => ({}));
              if (!response.ok) throw new Error(body.message || 'تعذر تغيير حالة المنطقة');
              await loadZones();
            } catch (e) { setError(e instanceof Error ? e.message : 'تعذر تغيير حالة المنطقة'); }
            finally { setSaving(false); }
          }}>{selected?.is_active ? 'إيقاف المنطقة' : 'تفعيل المنطقة بعد اكتمال المتطلبات'}</button>
        </section>;
      })()}

      <section className="card p-4 mb-5" aria-labelledby="routing-diagnostic-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="routing-diagnostic-title" className="font-black">اختبار اتصال مزود الطرق HeiGIT</h2>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              ينفذ طلب توجيه حقيقياً بإحداثيات اختبار عامة، ولا يغيّر الأسعار أو المناطق أو الطلبات.
            </p>
            <p className="text-xs mt-2">الإعداد: {routingConfigured ? 'العنوان والمفتاح موجودان وفق فحص الإعداد' : 'الإعداد غير مكتمل أو غير صالح'}</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={testRoutingProvider}
            disabled={testingRouting || !routingConfigured}>
            {testingRouting ? 'جارٍ اختبار الاتصال...' : 'اختبار اتصال HeiGIT'}
          </button>
        </div>
        {!routingConfigured && <p className="text-xs text-amber-600 mt-3">
          لن يُرسل أي طلب حتى يكتمل إعداد ROUTING_API_URL وROUTING_API_KEY في Backend.
        </p>}
        {routingTest && <div className="mt-3 rounded-lg border p-3" role="status" aria-live="polite">
          <p className={routingTest.success ? 'font-bold text-emerald-600' : 'font-bold text-red-600'}>
            {routingTest.success ? 'نجح الاتصال الفعلي' : 'فشل اختبار الاتصال'}
          </p>
          <p className="text-sm mt-1">{routingTest.message}</p>
          <p className="text-xs text-[var(--text-muted)] mt-2">
            {routingTest.configured ? 'الإعداد مكتمل' : 'الإعداد غير مكتمل'}
            {' — '}المسافة: {routingTest.routeDistanceKm === null ? 'غير متاحة' : `${routingTest.routeDistanceKm} كم`}
            {' — '}زمن الاستجابة: {routingTest.latencyMs} مللي ثانية
          </p>
        </div>}
      </section>

      <section className="card p-4 mb-5">
        <h2 className="font-black mb-3">إضافة شريحة مسافة</h2>
        <form onSubmit={createTier} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <label className="text-sm">من المسافة (كم)
            <input className="input w-full mt-1" type="number" min="0" step="0.01" required value={form.minDistanceKm} onChange={(e) => setForm({ ...form, minDistanceKm: e.target.value })} />
          </label>
          <label className="text-sm">إلى المسافة (كم)
            <input className="input w-full mt-1" type="number" min="0" step="0.01" placeholder="اتركه فارغاً للنهاية المفتوحة" value={form.maxDistanceKm} onChange={(e) => setForm({ ...form, maxDistanceKm: e.target.value })} />
          </label>
          <label className="text-sm">السعر لكل كيلومتر (ريال يمني)
            <input className="input w-full mt-1" type="number" min="0.01" step="0.01" required value={form.feePerKm} onChange={(e) => setForm({ ...form, feePerKm: e.target.value })} />
          </label>
          <button className="btn btn-primary" type="submit" disabled={saving || !zoneId || hasOpenEndedActiveTier || !form.feePerKm.trim() || Number(form.feePerKm) <= 0}>{saving ? 'جارٍ الحفظ...' : 'إضافة الشريحة'}</button>
        </form>
        <p className="text-xs text-[var(--text-muted)] mt-3">يمكنك تحديد بداية ونهاية كل شريحة بنفسك لكل منطقة. اترك النهاية فارغة إذا كانت الشريحة مفتوحة المسافة. يمنع النظام التداخل بين الشرائح النشطة.</p>
        {hasOpenEndedActiveTier && <p role="note" className="text-xs text-amber-600 mt-2">توجد شريحة نشطة بنهاية مفتوحة؛ عدّل نهايتها من جدول الشرائح أولاً قبل إضافة شريحة أخرى حتى لا تتداخل النطاقات.</p>}
        <p className="text-xs text-[var(--text-muted)] mt-3">تُحسب الرسوم من مسافة الطريق عبر مزود التوجيه المهيأ. يجب إدخال سعر كل كيلومتر واعتماده لكل شريحة على حدة؛ لا توجد تعرفة افتراضية معتمدة؛ وأضف الشرائح المطلوبة لتغطية مسافات المنطقة؛ أي مسافة لا تطابق شريحة نشطة لن تحصل على عرض سعر.</p>
        <p className="text-xs mt-2">حالة إعداد عنوان مزود الطرق: {routingConfigured ? 'عنوان HTTPS مضبوط (لم يُجرَ اختبار اتصال فعلي بعد)' : 'غير مهيأ أو غير صالح — يجب ضبط ROUTING_API_URL وROUTING_API_KEY في Render.'}</p>
      </section>
      <section className="card p-4">
        <h2 className="font-black mb-3">الشرائح المسجلة</h2>
        {tiers.length === 0 ? <p className="text-sm text-[var(--text-muted)]">{loading ? 'جارٍ التحميل...' : 'لا توجد شرائح لهذه المنطقة بعد.'}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-right border-b"><th className="p-2">من (كم)</th><th className="p-2">إلى (كم)</th><th className="p-2">السعر لكل كم</th><th className="p-2">الحالة</th><th className="p-2">إجراء</th></tr></thead>
              <tbody>{tiers.map((t) => <tr key={t.id} className="border-b">
                <td className="p-2">
                  {editingTierId === t.id
                    ? <input aria-label="بداية الشريحة بالكيلومتر" className="input w-24" type="number" min="0" step="0.01" disabled={selectedZoneForTiers?.is_active} value={editingMin} onChange={(e) => setEditingMin(e.target.value)} />
                    : Number(t.min_distance_km).toFixed(2)}
                </td>
                <td className="p-2">
                  {editingTierId === t.id
                    ? <input aria-label="نهاية الشريحة بالكيلومتر" className="input w-24" type="number" min="0" step="0.01" disabled={selectedZoneForTiers?.is_active} placeholder="مفتوح" value={editingMax} onChange={(e) => setEditingMax(e.target.value)} />
                    : t.max_distance_km === null ? 'مفتوح' : Number(t.max_distance_km).toFixed(2)}
                </td>
                <td className="p-2 font-bold">
                  {editingTierId === t.id
                    ? <input aria-label="السعر لكل كيلومتر" className="input w-28" type="number" min="0.01" step="0.01" value={editingFee} onChange={(e) => setEditingFee(e.target.value)} />
                    : Number(t.fee_per_km).toLocaleString('ar-YE')}
                </td>
                <td className="p-2">{t.is_active ? 'نشطة' : 'متوقفة'}</td>
                <td className="p-2 whitespace-nowrap">
                  {editingTierId === t.id ? <>
                    <button type="button" className="text-emerald-600 font-bold ml-3" disabled={saving} onClick={() => saveTier(t.id)}>حفظ</button>
                    <button type="button" className="text-[var(--text-muted)] font-bold" disabled={saving} onClick={() => { setEditingTierId(null); setEditingFee(''); setEditingMin(''); setEditingMax(''); }}>إلغاء</button>
                  </> : <>
                    <button type="button" className="text-blue-600 font-bold ml-3" disabled={saving} onClick={() => { setEditingTierId(t.id); setEditingFee(String(t.fee_per_km)); setEditingMin(String(t.min_distance_km)); setEditingMax(t.max_distance_km === null ? '' : String(t.max_distance_km)); }}>تعديل الشريحة</button>
                    {t.is_active
                      ? <button type="button" className="text-red-500 font-bold ml-3" disabled={saving || selectedZoneForTiers?.is_active} onClick={() => deactivate(t.id)}>إيقاف</button>
                      : <button type="button" className="text-emerald-600 font-bold" disabled={saving || selectedZoneForTiers?.is_active} onClick={() => reactivate(t.id)}>إعادة تفعيل</button>}
                  </>}
                </td>
              </tr>)}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
