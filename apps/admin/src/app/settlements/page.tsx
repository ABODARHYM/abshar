'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import AdminHeader from '@/components/AdminHeader';
import AdminTable from '@/components/AdminTable';
import { authFetch } from '@/lib/auth';

type Settlement = {
  id: string;
  partyType: 'store' | 'driver';
  partyId: string;
  partyName?: string | null;
  periodStart: string;
  periodEnd: string;
  grossAmount: number;
  commissionAmount: number;
  netAmount: number;
  currency?: string | null;
  status: 'pending' | 'approved' | 'paid' | 'cancelled';
  notes?: string | null;
  settledAt?: string | null;
  createdAt?: string;
};

type Party = { id: string; name: string };

function adenDate(offsetDays = 0) {
  const date = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Aden', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

function money(value: number, currency?: string | null) {
  const amount = Number(value || 0).toLocaleString('ar-YE', { maximumFractionDigits: 2 });
  return currency ? amount + ' ' + currency : amount + ' (عملة غير محددة)';
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'معلقة',
  approved: 'معتمدة',
  paid: 'مدفوعة',
  cancelled: 'ملغاة',
};

export default function SettlementsPage() {
  const [items, setItems] = useState<Settlement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [partyFilter, setPartyFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [partyType, setPartyType] = useState<'store' | 'driver'>('store');
  const [parties, setParties] = useState<Party[]>([]);
  const [partiesLoading, setPartiesLoading] = useState(false);
  const [partyId, setPartyId] = useState('');
  const [periodStart, setPeriodStart] = useState(adenDate().slice(0, 7) + '-01');
  const [periodEnd, setPeriodEnd] = useState(adenDate());
  const [notes, setNotes] = useState('');
  const [details, setDetails] = useState<Settlement | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ limit: '100' });
      if (statusFilter) params.set('status', statusFilter);
      if (partyFilter) params.set('partyType', partyFilter);
      const response = await authFetch('/api/v1/finance/settlements?' + params.toString());
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || 'تعذر تحميل التسويات');
      setItems(Array.isArray(body?.items) ? body.items : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, partyFilter]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!showCreate) return;
    let active = true;
    setPartiesLoading(true);
    setPartyId('');
    const endpoint = partyType === 'store'
      ? '/api/v1/admin/stores?limit=100'
      : '/api/v1/admin/drivers?limit=100';
    authFetch(endpoint)
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!response.ok) throw new Error(body?.message || 'تعذر تحميل قائمة الأطراف');
        const rows = Array.isArray(body?.items) ? body.items : [];
        const mapped = rows.map((row: any) => ({
          id: partyType === 'store' ? row.id : row.userId,
          name: partyType === 'store' ? row.nameAr : row.fullName,
        })).filter((row: Party) => Boolean(row.id && row.name));
        if (active) setParties(mapped);
      })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : 'تعذر تحميل الأطراف'); })
      .finally(() => { if (active) setPartiesLoading(false); });
    return () => { active = false; };
  }, [showCreate, partyType]);

  const filteredItems = useMemo(() => items, [items]);

  async function createSettlement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!partyId) { setError('اختر المتجر أو المندوب أولاً.'); return; }
    if (periodEnd < periodStart) { setError('تاريخ نهاية الفترة يجب ألا يسبق تاريخ بدايتها.'); return; }
    if (!confirm('سيتم حجز العمولات المؤهلة غير المسوّاة لهذه الجهة والفترة. هل تريد إنشاء التسوية؟')) return;
    setCreating(true);
    setError('');
    setNotice('');
    try {
      const response = await authFetch('/api/v1/finance/settlements', {
        method: 'POST',
        body: JSON.stringify({ partyType, partyId, periodStart, periodEnd, notes: notes.trim() || undefined }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || 'تعذر إنشاء التسوية');
      setShowCreate(false);
      setPartyId('');
      setNotes('');
      setNotice('تم إنشاء التسوية. راجع تفاصيلها قبل اعتمادها.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر إنشاء التسوية');
    } finally {
      setCreating(false);
    }
  }

  async function transition(item: Settlement, action: 'approve' | 'paid' | 'cancel') {
    const messages = {
      approve: 'اعتماد التسوية بعد مراجعة المبالغ والجهة والفترة؟',
      paid: 'تأكيد تسجيل التسوية كمدفوعة؟ سينشئ النظام قيد صرف محاسبياً في دفتر الأستاذ.',
      cancel: 'إلغاء التسوية وإطلاق حجوزات العمولات المرتبطة بها؟',
    };
    if (!confirm(messages[action])) return;
    setBusy(item.id);
    setError('');
    setNotice('');
    try {
      const response = await authFetch('/api/v1/finance/settlements/' + item.id + '/' + action, { method: 'PATCH' });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || 'تعذر تحديث حالة التسوية');
      setNotice(action === 'paid' ? 'تم تسجيل الصرف في النظام.' : 'تم تحديث حالة التسوية.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحديث التسوية');
    } finally {
      setBusy(null);
    }
  }

  async function openDetails(item: Settlement) {
    setDetailsLoading(true);
    setError('');
    try {
      const response = await authFetch('/api/v1/finance/settlements/' + item.id);
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || 'تعذر تحميل تفاصيل التسوية');
      setDetails(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل التفاصيل');
    } finally {
      setDetailsLoading(false);
    }
  }

  const columns = [
    { key: 'id', label: 'المعرف', render: (s: Settlement) => <span className="font-mono text-xs" dir="ltr">{s.id.slice(0, 8)}…</span> },
    { key: 'party', label: 'الطرف', render: (s: Settlement) => <div><div className="font-bold">{s.partyName || '—'}</div><div className="text-xs text-[var(--text-muted)]">{s.partyType === 'store' ? 'متجر' : 'مندوب'}</div></div> },
    { key: 'period', label: 'الفترة', render: (s: Settlement) => <span className="text-xs" dir="ltr">{String(s.periodStart).slice(0, 10)} — {String(s.periodEnd).slice(0, 10)}</span> },
    { key: 'amount', label: 'صافي المستحق', render: (s: Settlement) => <span className="font-black text-accent">{money(s.netAmount, s.currency)}</span> },
    { key: 'gross', label: 'الإجمالي', render: (s: Settlement) => <span>{money(s.grossAmount, s.currency)}</span> },
    { key: 'commission', label: 'العمولة', render: (s: Settlement) => <span>{money(s.commissionAmount, s.currency)}</span> },
    { key: 'status', label: 'الحالة', render: (s: Settlement) => <span className={`badge ${s.status === 'paid' ? 'badge-success' : s.status === 'approved' ? 'badge-info' : s.status === 'pending' ? 'badge-warning' : 'badge-danger'} text-[10px]`}>{STATUS_LABEL[s.status] || s.status}</span> },
    { key: 'actions', label: 'الإجراءات', render: (s: Settlement) => <div className="flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
      <button className="btn btn-sm btn-ghost" disabled={busy === s.id || detailsLoading} onClick={() => void openDetails(s)}>التفاصيل</button>
      {s.status === 'pending' && <button className="btn btn-sm btn-primary" disabled={busy === s.id} onClick={() => void transition(s, 'approve')}>{busy === s.id ? '…' : 'اعتماد'}</button>}
      {s.status === 'approved' && <button className="btn btn-sm btn-primary" disabled={busy === s.id || !s.currency} title={!s.currency ? 'العملة غير محددة؛ يلزم تدقيق محاسبي' : 'تسجيل الصرف'} onClick={() => void transition(s, 'paid')}>{busy === s.id ? '…' : 'تسجيل الصرف'}</button>}
      {['pending', 'approved'].includes(s.status) && <button className="btn btn-sm btn-danger" disabled={busy === s.id} onClick={() => void transition(s, 'cancel')}>إلغاء</button>}
    </div> },
  ];

  return (
    <div style={{ padding: '24px' }}>
      <AdminHeader title="💰 التسويات المالية" subtitle={`${filteredItems.length} تسوية`} action={{ label: 'إنشاء تسوية', icon: '＋', onClick: () => { setError(''); setNotice(''); setShowCreate(true); } }} />
      {error && <div role="alert" className="card mb-3 border border-red-500/40 text-red-600">{error}</div>}
      {notice && <div role="status" className="card mb-3 border border-emerald-500/30 text-emerald-600">{notice}</div>}
      <div className="card p-3 mb-4 flex flex-wrap gap-3 items-center">
        <label className="text-sm">الحالة
          <select className="input block mt-1" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">الكل</option><option value="pending">معلقة</option><option value="approved">معتمدة</option><option value="paid">مدفوعة</option><option value="cancelled">ملغاة</option>
          </select>
        </label>
        <label className="text-sm">الطرف
          <select className="input block mt-1" value={partyFilter} onChange={(e) => setPartyFilter(e.target.value)}>
            <option value="">الكل</option><option value="store">متاجر</option><option value="driver">مندوبون</option>
          </select>
        </label>
        <button className="btn btn-secondary self-end" onClick={() => void load()} disabled={loading}>تحديث</button>
      </div>
      <AdminTable columns={columns} data={filteredItems} keyField="id" loading={loading} emptyMessage={error ? 'تعذر تحميل التسويات' : 'لا توجد تسويات'} />

      {showCreate && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !creating) setShowCreate(false); }}>
        <form className="card w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 space-y-4" role="dialog" aria-modal="true" aria-labelledby="create-settlement-title" onSubmit={createSettlement}>
          <div className="flex items-center justify-between"><h2 id="create-settlement-title" className="text-lg font-black">إنشاء تسوية جديدة</h2><button type="button" className="btn btn-ghost" onClick={() => setShowCreate(false)}>إغلاق</button></div>
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">إنشاء التسوية يحجز العمولات المؤهلة للفترة المحددة. تسويات المندوبين تشمل فقط الطلبات التي تم التحقق من رسوم توصيلها الأصلية.</div>
          <label className="block text-sm font-bold">نوع الطرف
            <select className="input w-full mt-1" value={partyType} onChange={(e) => setPartyType(e.target.value as 'store' | 'driver')}><option value="store">متجر</option><option value="driver">مندوب</option></select>
          </label>
          <label className="block text-sm font-bold">الجهة
            <select className="input w-full mt-1" required value={partyId} onChange={(e) => setPartyId(e.target.value)} disabled={partiesLoading}>
              <option value="">{partiesLoading ? 'جارٍ تحميل القائمة…' : 'اختر الجهة'}</option>
              {parties.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm font-bold">من تاريخ<input className="input w-full mt-1" type="date" required value={periodStart} max={periodEnd} onChange={(e) => setPeriodStart(e.target.value)} /></label>
            <label className="block text-sm font-bold">إلى تاريخ<input className="input w-full mt-1" type="date" required value={periodEnd} min={periodStart} onChange={(e) => setPeriodEnd(e.target.value)} /></label>
          </div>
          <label className="block text-sm font-bold">ملاحظات (اختياري)<textarea className="input w-full mt-1" rows={3} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
          <button className="btn btn-primary w-full" type="submit" disabled={creating || partiesLoading || !partyId}>{creating ? 'جارٍ إنشاء التسوية…' : 'إنشاء التسوية وحجز العمولات'}</button>
        </form>
      </div>}

      {details && <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-3" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setDetails(null); }}>
        <section className="card w-full max-w-lg p-5 space-y-3" role="dialog" aria-modal="true" aria-labelledby="settlement-details-title">
          <div className="flex items-center justify-between"><h2 id="settlement-details-title" className="text-lg font-black">تفاصيل التسوية</h2><button className="btn btn-ghost" onClick={() => setDetails(null)}>إغلاق</button></div>
          <div className="text-sm text-[var(--text-muted)]">{details.partyType === 'store' ? 'متجر' : 'مندوب'}: {details.partyName || details.partyId}</div>
          <div className="text-sm">الفترة: <span dir="ltr">{String(details.periodStart).slice(0, 10)} — {String(details.periodEnd).slice(0, 10)}</span></div>
          <div className="grid grid-cols-3 gap-2 text-sm">
            <div className="rounded-lg bg-[var(--bg-elevated)] p-2"><div className="text-xs text-[var(--text-muted)]">الإجمالي</div><strong>{money(details.grossAmount, details.currency)}</strong></div>
            <div className="rounded-lg bg-[var(--bg-elevated)] p-2"><div className="text-xs text-[var(--text-muted)]">العمولة</div><strong>{money(details.commissionAmount, details.currency)}</strong></div>
            <div className="rounded-lg bg-[var(--bg-elevated)] p-2"><div className="text-xs text-[var(--text-muted)]">الصافي</div><strong>{money(details.netAmount, details.currency)}</strong></div>
          </div>
          <div className="text-sm">الحالة: <strong>{STATUS_LABEL[details.status] || details.status}</strong></div>
          {details.notes && <div className="text-sm">ملاحظات: {details.notes}</div>}
          {details.settledAt && <div className="text-sm">تاريخ الصرف: {new Date(details.settledAt).toLocaleString('ar-YE')}</div>}
        </section>
      </div>}
    </div>
  );
}
