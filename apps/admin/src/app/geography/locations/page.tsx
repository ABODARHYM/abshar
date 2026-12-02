'use client';

import { FormEvent, useEffect, useState } from 'react';
import AdminHeader from '@/components/AdminHeader';
import { authFetch } from '@/lib/auth';

type SourceFields = { nameAr:string; nameEn:string; slug:string; sourceName:string; sourceUrl:string; sourceUpdatedAt:string };
type City = SourceFields & { id:string; governorateId:string; latitude:number; longitude:number; timezone:string; isActive:boolean; geographyStatus:string };
type Locality = SourceFields & { id:string; cityId:string; localityType:string; isActive:boolean };
type Area = SourceFields & { id:string; districtId:string; isActive:boolean };
type Governorate = {id:string;nameAr:string;isActive:boolean};
const empty:SourceFields={nameAr:'',nameEn:'',slug:'',sourceName:'',sourceUrl:'',sourceUpdatedAt:''};
const sourceReady=(r:SourceFields)=>Boolean(r.nameAr.trim()&&r.nameEn.trim()&&r.slug.trim()&&r.sourceName.trim()&&r.sourceUrl.startsWith('https://')&&r.sourceUpdatedAt);
const errorText=async(r:Response,fallback:string)=>{const b=await r.json().catch(()=>({}));return b.message||fallback;};

export default function GeographyLocationsPage(){
 const [governorates,setGovernorates]=useState<Governorate[]>([]);
 const [cities,setCities]=useState<City[]>([]);
 const [localities,setLocalities]=useState<Locality[]>([]);
 const [areas,setAreas]=useState<Area[]>([]);
 const [selectedCity,setSelectedCity]=useState('');
 const [selectedLocality,setSelectedLocality]=useState('');
 const [editingCityId,setEditingCityId]=useState(''),[editingLocalityId,setEditingLocalityId]=useState(''),[editingAreaId,setEditingAreaId]=useState('');
 const [editingCityActive,setEditingCityActive]=useState(true),[editingLocalityActive,setEditingLocalityActive]=useState(true),[editingAreaActive,setEditingAreaActive]=useState(true);
 const [cityForm,setCityForm]=useState<SourceFields&{governorateId:string;latitude:string;longitude:string;timezone:string}>({...empty,governorateId:'',latitude:'',longitude:'',timezone:'Asia/Aden'});
 const [localityForm,setLocalityForm]=useState<SourceFields&{localityType:string}>({...empty,localityType:'neighborhood'});
 const [areaForm,setAreaForm]=useState<SourceFields>(empty);
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');

 const loadCities=async()=>{
  const [gr,cr]=await Promise.all([authFetch('/api/v1/geography/admin/governorates'),authFetch('/api/v1/geography/admin/cities')]);
  if(!gr.ok||!cr.ok)throw new Error('تعذر تحميل المدن أو المحافظات؛ تحقق من صلاحية zones.manage');
  const [g,c]=await Promise.all([gr.json(),cr.json()]);
  setGovernorates(g);setCities(c);
  const id=selectedCity||c.find((x:City)=>x.isActive)?.id||c[0]?.id||'';
  setSelectedCity(id);
  if(id)await loadLocalities(id);else{setLocalities([]);setAreas([]);}
 };
 const loadLocalities=async(cityId:string)=>{
  const r=await authFetch('/api/v1/geography/admin/cities/'+cityId+'/delivery-localities');
  if(!r.ok)throw new Error('تعذر تحميل الأحياء والمناطق التابعة للمدينة');
  const rows=await r.json();setLocalities(rows);
  const id=selectedLocality||rows.find((x:Locality)=>x.isActive)?.id||rows[0]?.id||'';
  setSelectedLocality(id);
  if(id)await loadAreas(id);else setAreas([]);
 };
 const loadAreas=async(localityId:string)=>{
  const r=await authFetch('/api/v1/geography/admin/delivery-localities/'+localityId+'/areas');
  if(!r.ok)throw new Error('تعذر تحميل المناطق الفرعية');
  setAreas(await r.json());
 };
 useEffect(()=>{loadCities().catch(e=>setError(e.message||'حدث خطأ')).finally(()=>setLoading(false));},[]);

 const submit=async(e:FormEvent,kind:'city'|'locality'|'area')=>{
  e.preventDefault();setBusy(true);setError('');setNotice('');
  try{
   let url='',body:any;
   if(kind==='city'){
    if(!sourceReady(cityForm)||!cityForm.governorateId)throw new Error('أكمل بيانات المدينة ومصدرها واختر المحافظة.');
    const lat=Number(cityForm.latitude),lon=Number(cityForm.longitude);
    if(!Number.isFinite(lat)||lat < -90||lat > 90||!Number.isFinite(lon)||lon < -180||lon > 180)throw new Error('أدخل إحداثيات صحيحة للمدينة من مصدر موثوق.');
    url=editingCityId?'/api/v1/geography/admin/cities/'+editingCityId:'/api/v1/geography/admin/cities';
    body={...cityForm,latitude:lat,longitude:lon,...(editingCityId?{isActive:editingCityActive}:{})};
   }else if(kind==='locality'){
    if(!selectedCity||!sourceReady(localityForm))throw new Error('اختر مدينة موثقة وأكمل بيانات المنطقة ومصدرها.');
    url=editingLocalityId?'/api/v1/geography/admin/delivery-localities/'+editingLocalityId:'/api/v1/geography/admin/cities/'+selectedCity+'/delivery-localities';body={...localityForm,...(editingLocalityId?{isActive:editingLocalityActive}:{})};
   }else{
    if(!selectedLocality||!sourceReady(areaForm))throw new Error('اختر حياً موثقاً وأكمل بيانات المنطقة ومصدرها.');
    url=editingAreaId?'/api/v1/geography/admin/areas/'+editingAreaId:'/api/v1/geography/admin/delivery-localities/'+selectedLocality+'/areas';body={...areaForm,...(editingAreaId?{isActive:editingAreaActive}:{})};
   }
   const r=await authFetch(url,{method:(kind==='city'?editingCityId:kind==='locality'?editingLocalityId:editingAreaId)?'PATCH':'POST',body:JSON.stringify(body)});
   if(!r.ok)throw new Error(await errorText(r,'تعذر حفظ السجل'));
   if(kind==='city'){setCityForm({...empty,governorateId:'',latitude:'',longitude:'',timezone:'Asia/Aden'});setEditingCityId('');}
   if(kind==='locality'){setLocalityForm({...empty,localityType:'neighborhood'});setEditingLocalityId('');}
   if(kind==='area'){setAreaForm(empty);setEditingAreaId('');}
   await loadCities();setNotice('تم الحفظ وتسجيل مصدر البيانات وسجل التدقيق.');
  }catch(e){setError(e instanceof Error?e.message:'تعذر الحفظ');}finally{setBusy(false);}
 };
 const toggle=async(row:any,kind:'city'|'locality'|'area')=>{
  setBusy(true);setError('');setNotice('');
  try{
   const url=kind==='city'?'/api/v1/geography/admin/cities/'+row.id:kind==='locality'?'/api/v1/geography/admin/delivery-localities/'+row.id:'/api/v1/geography/admin/areas/'+row.id;
   const body={nameAr:row.nameAr,nameEn:row.nameEn,slug:row.slug,sourceName:row.sourceName,sourceUrl:row.sourceUrl,sourceUpdatedAt:String(row.sourceUpdatedAt).slice(0,10),isActive:!row.isActive,
    ...(kind==='city'?{governorateId:row.governorateId,latitude:Number(row.latitude),longitude:Number(row.longitude),timezone:row.timezone}:{}),
    ...(kind==='locality'?{localityType:row.localityType}:{})};
   const r=await authFetch(url,{method:'PATCH',body:JSON.stringify(body)});
   if(!r.ok)throw new Error(await errorText(r,'تعذر تحديث السجل'));
   await loadCities();setNotice(row.isActive?'تم إيقاف السجل دون حذفه.':'تم تفعيل السجل.');
  }catch(e){setError(e instanceof Error?e.message:'تعذر التحديث');}finally{setBusy(false);}
 };
 const fields=(form:SourceFields,set:(v:SourceFields)=>void)=> <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
  <label className="text-sm">الاسم بالعربية<input className="input w-full mt-1" required value={form.nameAr} onChange={e=>set({...form,nameAr:e.target.value})}/></label>
  <label className="text-sm">الاسم بالإنجليزية<input className="input w-full mt-1" required value={form.nameEn} onChange={e=>set({...form,nameEn:e.target.value})}/></label>
  <label className="text-sm">المعرّف المختصر<input className="input w-full mt-1" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={form.slug} onChange={e=>set({...form,slug:e.target.value})}/></label>
  <label className="text-sm">اسم المصدر<input className="input w-full mt-1" required value={form.sourceName} onChange={e=>set({...form,sourceName:e.target.value})}/></label>
  <label className="text-sm md:col-span-2">رابط المصدر HTTPS<input className="input w-full mt-1" type="url" required placeholder="https://..." value={form.sourceUrl} onChange={e=>set({...form,sourceUrl:e.target.value})}/></label>
  <label className="text-sm">تاريخ تحديث المصدر<input className="input w-full mt-1" type="date" required value={form.sourceUpdatedAt} onChange={e=>set({...form,sourceUpdatedAt:e.target.value})}/></label>
 </div>;
 const recordList=(rows:any[],kind:'city'|'locality'|'area')=>rows.length===0?<p className="text-sm text-[var(--text-muted)]">لا توجد سجلات بعد.</p>:<div className="space-y-2">{rows.map(row=><div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--bg-border)] py-2">
  <button className="text-right" onClick={()=>{if(kind==='city'){setSelectedCity(row.id);loadLocalities(row.id).catch(e=>setError(e.message));}if(kind==='locality'){setSelectedLocality(row.id);loadAreas(row.id).catch(e=>setError(e.message));}}}><strong>{row.nameAr}</strong><span className="text-xs text-[var(--text-muted)] mr-2">{row.sourceName||'بلا مصدر'} · {row.sourceUpdatedAt||'غير موثق'}</span></button>
  <span className="text-xs">{row.isActive?'نشط':'موقوف'}{kind==='city'&&row.geographyStatus!=='verified'?' · غير موثق':''}</span>
  <div className="flex gap-2"><button className="btn" disabled={busy} onClick={()=>{if(kind==='city'){setEditingCityId(row.id);setEditingCityActive(row.isActive);setCityForm({nameAr:row.nameAr,nameEn:row.nameEn,slug:row.slug,sourceName:row.sourceName||'',sourceUrl:row.sourceUrl||'',sourceUpdatedAt:String(row.sourceUpdatedAt||'').slice(0,10),governorateId:row.governorateId||'',latitude:String(row.latitude??''),longitude:String(row.longitude??''),timezone:row.timezone||'Asia/Aden'});}else if(kind==='locality'){setEditingLocalityId(row.id);setEditingLocalityActive(row.isActive);setSelectedCity(row.cityId);setLocalityForm({nameAr:row.nameAr,nameEn:row.nameEn,slug:row.slug,sourceName:row.sourceName||'',sourceUrl:row.sourceUrl||'',sourceUpdatedAt:String(row.sourceUpdatedAt||'').slice(0,10),localityType:row.localityType||'neighborhood'});}else{setEditingAreaId(row.id);setEditingAreaActive(row.isActive);setSelectedLocality(row.districtId);setAreaForm({nameAr:row.nameAr,nameEn:row.nameEn,slug:row.slug,sourceName:row.sourceName||'',sourceUrl:row.sourceUrl||'',sourceUpdatedAt:String(row.sourceUpdatedAt||'').slice(0,10)});}}}>تعديل / توثيق</button><button className="btn" disabled={busy||!sourceReady(row)||(kind==='city'&&row.geographyStatus!=='verified')} onClick={()=>toggle(row,kind)}>{row.isActive?'إيقاف':'تفعيل'}</button></div>
 </div>)}</div>;

 return <div style={{padding:24,maxWidth:1100,margin:'0 auto'}}>
  <AdminHeader title="🌐 المدن والأحياء والمناطق" subtitle="ربط المدن بالمحافظات وإدارة مناطق التوصيل بمصادر مستقلة"/>
  <div className="mb-4"><a className="btn" href="/geography">العودة إلى إدارة المحافظات والمديريات الإدارية</a></div>
  {error&&<div role="alert" className="card mb-4 text-red-500">{error}</div>}
  {notice&&<div role="status" className="card mb-4 text-emerald-600">{notice}</div>}
  <section className="card p-4 mb-4"><h2 className="font-black mb-3">إضافة مدينة وربطها بمحافظة</h2>
   <form className="space-y-3" onSubmit={e=>submit(e,'city')}>
    <label className="block text-sm">المحافظة<select className="input w-full mt-1" required value={cityForm.governorateId} onChange={e=>setCityForm({...cityForm,governorateId:e.target.value})}><option value="">اختر محافظة موثقة</option>{governorates.filter(g=>g.isActive).map(g=><option key={g.id} value={g.id}>{g.nameAr}</option>)}</select></label>
    {fields(cityForm,setCityForm as any)}
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
     <label className="text-sm">خط العرض<input className="input w-full mt-1" type="number" step="any" required value={cityForm.latitude} onChange={e=>setCityForm({...cityForm,latitude:e.target.value})}/></label>
     <label className="text-sm">خط الطول<input className="input w-full mt-1" type="number" step="any" required value={cityForm.longitude} onChange={e=>setCityForm({...cityForm,longitude:e.target.value})}/></label>
     <label className="text-sm">المنطقة الزمنية<input className="input w-full mt-1" value={cityForm.timezone} onChange={e=>setCityForm({...cityForm,timezone:e.target.value})}/></label>
    </div>
    <p className="text-xs text-[var(--text-muted)]">لا تدخل إحداثيات تقديرية؛ يجب أن تكون من المصدر الموثوق نفسه.</p>
    <button className="btn btn-primary" disabled={busy}>{busy?'جارٍ الحفظ...':editingCityId?'حفظ تعديل المدينة':'إضافة المدينة'}</button>
   </form>
  </section>
  <section className="card p-4 mb-4"><h2 className="font-black mb-3">المدن المسجلة</h2>{recordList(cities,'city')}</section>
  <section className="card p-4 mb-4"><h2 className="font-black mb-3">إضافة حي أو منطقة توصيل</h2>
   <label className="block text-sm mb-3">المدينة<select className="input w-full mt-1" value={selectedCity} onChange={e=>{setSelectedCity(e.target.value);loadLocalities(e.target.value).catch(x=>setError(x.message));}}><option value="">اختر مدينة</option>{cities.filter(c=>c.isActive&&c.geographyStatus==='verified').map(c=><option key={c.id} value={c.id}>{c.nameAr}</option>)}</select></label>
   <form className="space-y-3" onSubmit={e=>submit(e,'locality')}>{fields(localityForm,setLocalityForm as any)}
    <label className="block text-sm">نوع المنطقة<select className="input w-full mt-1" value={localityForm.localityType} onChange={e=>setLocalityForm({...localityForm,localityType:e.target.value})}><option value="neighborhood">حي</option><option value="locality">منطقة</option><option value="administrative_district">مديرية إدارية</option><option value="delivery_zone">نطاق توصيل</option></select></label>
    <button className="btn btn-primary" disabled={busy||!selectedCity}>{editingLocalityId?'حفظ تعديل المنطقة':'إضافة المنطقة'}</button>
   </form>
  </section>
  <section className="card p-4 mb-4"><h2 className="font-black mb-3">الأحياء والمناطق</h2>{recordList(localities,'locality')}</section>
  <section className="card p-4 mb-4"><h2 className="font-black mb-3">إضافة منطقة فرعية</h2>
   <label className="block text-sm mb-3">الحي أو المنطقة<select className="input w-full mt-1" value={selectedLocality} onChange={e=>{setSelectedLocality(e.target.value);loadAreas(e.target.value).catch(x=>setError(x.message));}}><option value="">اختر منطقة موثقة</option>{localities.filter(x=>x.isActive&&x.sourceName).map(x=><option key={x.id} value={x.id}>{x.nameAr}</option>)}</select></label>
   <form className="space-y-3" onSubmit={e=>submit(e,'area')}>{fields(areaForm,setAreaForm)}<button className="btn btn-primary" disabled={busy||!selectedLocality}>{editingAreaId?'حفظ تعديل المنطقة الفرعية':'إضافة المنطقة الفرعية'}</button></form>
  </section>
  <section className="card p-4"><h2 className="font-black mb-3">المناطق الفرعية</h2>{recordList(areas,'area')}</section>
  {loading&&<p className="mt-3 text-sm">جارٍ تحميل البيانات...</p>}
 </div>;
}
