'use client';

import { FormEvent, useEffect, useState } from 'react';
import AdminHeader from '@/components/AdminHeader';
import { authFetch } from '@/lib/auth';

type RecordRow = {
  id:string; nameAr:string; nameEn:string; slug:string; sourceName:string;
  sourceUrl:string; sourceUpdatedAt:string; isActive:boolean; governorateId?:string;
};
type FormState = {nameAr:string;nameEn:string;slug:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string};
const empty:FormState={nameAr:'',nameEn:'',slug:'',sourceName:'',sourceUrl:'',sourceUpdatedAt:''};

export default function GeographyAdminPage(){
  const [governorates,setGovernorates]=useState<RecordRow[]>([]);
  const [districts,setDistricts]=useState<RecordRow[]>([]);
  const [selected,setSelected]=useState('');
  const [govForm,setGovForm]=useState<FormState>(empty);
  const [districtForm,setDistrictForm]=useState<FormState>(empty);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');

  const load=async()=>{
    const r=await authFetch('/api/v1/geography/admin/governorates');
    if(!r.ok) throw new Error('تعذر تحميل المحافظات أو لا تملك صلاحية zones.manage');
    const data:RecordRow[]=await r.json();setGovernorates(data);
    const id=selected||data.find(x=>x.isActive)?.id||data[0]?.id||'';
    setSelected(id);
    if(id){
      const d=await authFetch('/api/v1/geography/admin/governorates/'+id+'/administrative-districts');
      if(!d.ok) throw new Error('تعذر تحميل المديريات الإدارية');
      setDistricts(await d.json());
    }else setDistricts([]);
  };
  useEffect(()=>{load().catch(e=>setError(e.message||'حدث خطأ')).finally(()=>setLoading(false));},[]);

  const submitGovernorate=async(e:FormEvent)=>{
    e.preventDefault();setSaving(true);setError('');setMessage('');
    try{
      const r=await authFetch('/api/v1/geography/admin/governorates',{method:'POST',body:JSON.stringify(govForm)});
      const b=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(b.message||'تعذر حفظ المحافظة');
      setGovForm(empty);setSelected(b.id);await load();setMessage('تمت إضافة المحافظة مع تسجيل مصدرها وسجل التدقيق.');
    }catch(e){setError(e instanceof Error?e.message:'تعذر الحفظ');}finally{setSaving(false);}
  };
  const submitDistrict=async(e:FormEvent)=>{
    e.preventDefault();if(!selected)return;setSaving(true);setError('');setMessage('');
    try{
      const r=await authFetch('/api/v1/geography/admin/governorates/'+selected+'/administrative-districts',{method:'POST',body:JSON.stringify(districtForm)});
      const b=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(b.message||'تعذر حفظ المديرية');
      setDistrictForm(empty);await load();setMessage('تمت إضافة المديرية الإدارية وتسجيل مصدرها.');
    }catch(e){setError(e instanceof Error?e.message:'تعذر الحفظ');}finally{setSaving(false);}
  };
  const toggle=async(row:RecordRow,kind:'governorate'|'district')=>{
    const body={nameAr:row.nameAr,nameEn:row.nameEn,slug:row.slug,sourceName:row.sourceName,sourceUrl:row.sourceUrl,sourceUpdatedAt:String(row.sourceUpdatedAt).slice(0,10),isActive:!row.isActive};
    const url=kind==='governorate'?'/api/v1/geography/admin/governorates/'+row.id:'/api/v1/geography/admin/administrative-districts/'+row.id;
    setSaving(true);setError('');setMessage('');
    try{
      const r=await authFetch(url,{method:'PATCH',body:JSON.stringify(body)});
      const b=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(b.message||'تعذر تحديث الحالة');
      await load();setMessage(row.isActive?'تم إيقاف السجل دون حذفه.':'تم تفعيل السجل.');
    }catch(e){setError(e instanceof Error?e.message:'تعذر التحديث');}finally{setSaving(false);}
  };

  const fields=(form:FormState,set:(v:FormState)=>void)=>(
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      <label className="text-sm">الاسم بالعربية<input className="input w-full mt-1" required minLength={2} maxLength={120} value={form.nameAr} onChange={e=>set({...form,nameAr:e.target.value})}/></label>
      <label className="text-sm">الاسم بالإنجليزية<input className="input w-full mt-1" required minLength={2} maxLength={120} value={form.nameEn} onChange={e=>set({...form,nameEn:e.target.value})}/></label>
      <label className="text-sm">المعرّف المختصر (slug)<input className="input w-full mt-1" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={form.slug} onChange={e=>set({...form,slug:e.target.value})}/></label>
      <label className="text-sm">مصدر البيانات<input className="input w-full mt-1" required minLength={2} value={form.sourceName} onChange={e=>set({...form,sourceName:e.target.value})}/></label>
      <label className="text-sm md:col-span-2">رابط المصدر HTTPS<input className="input w-full mt-1" type="url" required placeholder="https://..." value={form.sourceUrl} onChange={e=>set({...form,sourceUrl:e.target.value})}/></label>
      <label className="text-sm">تاريخ تحديث المصدر<input className="input w-full mt-1" type="date" required value={form.sourceUpdatedAt} onChange={e=>set({...form,sourceUpdatedAt:e.target.value})}/></label>
    </div>
  );

  return <div style={{padding:24,maxWidth:1100,margin:'0 auto'}}>
    <AdminHeader title="🌍 الجغرافيا الإدارية" subtitle="إدارة المحافظات والمديريات بمصادر موثقة وسجل تدقيق"/>
    <div className="mb-4"><a className="btn" href="/geography/locations">إدارة المدن والأحياء والمناطق</a></div>
    {error&&<div role="alert" className="card mb-4 text-red-500">{error}</div>}
    {message&&<div role="status" className="card mb-4 text-emerald-600">{message}</div>}
    <div className="card p-4 mb-4">
      <h2 className="font-black mb-3">إضافة محافظة موثقة</h2>
      <form onSubmit={submitGovernorate} className="space-y-3">{fields(govForm,setGovForm)}
        <button className="btn btn-primary" disabled={saving}>{saving?'جارٍ الحفظ...':'إضافة المحافظة'}</button>
      </form>
    </div>
    <div className="card p-4 mb-4">
      <h2 className="font-black mb-3">المحافظات المسجلة</h2>
      {governorates.length===0?<p className="text-sm text-[var(--text-muted)]">لا توجد محافظات موثقة مسجلة بعد. لا تُضاف بيانات تلقائياً.</p>:
        <div className="space-y-2">{governorates.map(row=><div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--bg-border)] py-2">
          <button className="text-right" onClick={()=>{setSelected(row.id);authFetch('/api/v1/geography/admin/governorates/'+row.id+'/administrative-districts').then(r=>r.json()).then(setDistricts);}}>
            <strong>{row.nameAr}</strong><span className="text-xs text-[var(--text-muted)] mr-2">{row.sourceName} · {row.sourceUpdatedAt}</span>
          </button>
          <span className="text-xs">{row.isActive?'نشطة':'موقوفة'}</span>
          <button className="btn" disabled={saving} onClick={()=>toggle(row,'governorate')}>{row.isActive?'إيقاف':'تفعيل'}</button>
        </div>)}</div>}
    </div>
    <div className="card p-4 mb-4">
      <h2 className="font-black mb-3">إضافة مديرية إدارية</h2>
      <label className="block text-sm mb-3">المحافظة
        <select className="input w-full mt-1" value={selected} onChange={async e=>{setSelected(e.target.value);const r=await authFetch('/api/v1/geography/admin/governorates/'+e.target.value+'/administrative-districts');setDistricts(r.ok?await r.json():[]);}}>
          <option value="">اختر المحافظة</option>{governorates.map(g=><option key={g.id} value={g.id} disabled={!g.isActive}>{g.nameAr}{!g.isActive?' — موقوفة':''}</option>)}
        </select>
      </label>
      <form onSubmit={submitDistrict} className="space-y-3">{fields(districtForm,setDistrictForm)}
        <button className="btn btn-primary" disabled={saving||!selected||!governorates.find(g=>g.id===selected)?.isActive}>{saving?'جارٍ الحفظ...':'إضافة المديرية'}</button>
      </form>
    </div>
    <div className="card p-4">
      <h2 className="font-black mb-3">المديريات الإدارية</h2>
      {districts.length===0?<p className="text-sm text-[var(--text-muted)]">لا توجد مديريات مسجلة لهذه المحافظة.</p>:districts.map(row=><div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--bg-border)] py-2">
        <div><strong>{row.nameAr}</strong><span className="text-xs text-[var(--text-muted)] mr-2">{row.sourceName} · {row.sourceUpdatedAt}</span></div>
        <span className="text-xs">{row.isActive?'نشطة':'موقوفة'}</span>
        <button className="btn" disabled={saving} onClick={()=>toggle(row,'district')}>{row.isActive?'إيقاف':'تفعيل'}</button>
      </div>)}
    </div>
    {loading&&<p className="mt-3 text-sm">جارٍ تحميل البيانات...</p>}
  </div>;
}
