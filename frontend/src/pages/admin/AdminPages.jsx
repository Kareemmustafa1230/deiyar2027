import { useState } from 'react'
import { Pager } from '../../components/kit'
import { Megaphone, Pencil, Plus, Trash2 } from 'lucide-react'
import { DashHeader, Table } from '../../components/DashLayout'
import { Icon, Img, Modal, PageLoader, StatusBadge, Tabs, Spinner } from '../../components/ui'
import { api } from '../../lib/api'
import { useFetch, useMeta, useToast, usePagedTable } from '../../lib/store'
import { useLang } from '../../lib/i18n'
import Select from '../../components/Select'

const roleText = { Guest: ['باحث عن عقار', 'Guest'], Host: ['مضيف', 'Host'], Provider: ['مقدم خدمة', 'Provider'], Admin: ['مدير', 'Admin'] }

export function AdminServices() {
  const [tab, setTab] = useState('services')
  const servicesSt = usePagedTable('/api/admin/services')
  const jobsSt = usePagedTable('/api/admin/service-bookings')
  const { data: services, reload } = servicesSt
  const { data: jobs } = jobsSt
  const { t, money, date } = useLang()
  return (
    <div>
      <DashHeader title={t('إدارة الخدمات', 'Services')} subtitle={t('الخدمات المعروضة وطلبات المضيفين', 'Listed services and host requests')} />
      <Tabs value={tab} onChange={setTab} tabs={[['services', t('الخدمات', 'Services')], ['jobs', t('طلبات الخدمات', 'Service requests')]]} />
      <div className="mt-5">
        {tab === 'services' ? (
          <Table cols={[t('الخدمة', 'Service'), t('التصنيف', 'Category'), t('المقدم', 'Provider'), t('السعر', 'Price'), t('التقييم', 'Rating'), t('الطلبات', 'Orders'), '']} empty="—"
            rows={(services || []).map((s) => [<span className="flex items-center gap-2"><Img src={s.imageUrl} className="size-10 rounded-xl" /><b>{s.title}</b></span>, s.category, s.provider, money(s.price), `⭐ ${s.rating}`, s.bookings,
              <button className={s.isActive ? 'btn-danger btn-sm' : 'btn-soft btn-sm'} onClick={async () => { await api.post(`/api/admin/services/${s.id}/toggle`); reload() }}>{s.isActive ? t('إيقاف', 'Disable') : t('تفعيل', 'Enable')}</button>])} />
        ) : null}
        {tab === 'services' ? <Pager page={servicesSt.page} total={servicesSt.total} pageSize={servicesSt.pageSize} onChange={servicesSt.setPage} /> : (
          <>
          <Table cols={[t('الخدمة', 'Service'), t('المقدم', 'Provider'), t('المضيف', 'Host'), t('العقار', 'Property'), t('الموعد', 'When'), t('السعر', 'Price'), t('ملاحظة المقدم', 'Provider note'), t('الحالة', 'Status')]} empty="—"
            rows={(jobs || []).map((s) => [s.service, s.provider, s.host, s.property, date(s.scheduledAt), money(s.price), s.providerNote || '—', <StatusBadge status={s.status} />])} />
            <Pager page={jobsSt.page} total={jobsSt.total} pageSize={jobsSt.pageSize} onChange={jobsSt.setPage} />
          </>
        )}
      </div>
    </div>
  )
}

const kinds = [
  ['Category', 'الفئات', 'Categories'], ['Classification', 'اختياراتنا (التصنيفات)', 'Classifications'], ['Amenity', 'المزايا والمرفقات', 'Amenities'],
  ['Kitchen', 'مرافق المطبخ', 'Kitchen'], ['PoolType', 'أنواع المسابح', 'Pool types'], ['BathType', 'أنواع الحمامات', 'Bath types'],
  ['Policy', 'سمات الحجز والإلغاء', 'Booking policies'], ['Capacity', 'تصنيفات السعة', 'Capacity buckets'], ['ServiceCategory', 'تصنيفات الخدمات', 'Service categories'],
]

export function AdminCatalog() {
  const { meta, reload } = useMeta()
  const { t } = useLang()
  const toast = useToast()
  const [tab, setTab] = useState('cities')
  const [edit, setEdit] = useState(null)
  const [city, setCity] = useState(null)
  if (!meta) return <PageLoader />

  const save = async () => {
    const { _path, id, ...body } = edit
    try {
      if (id) await api.put(`/api/admin/${_path}/${id}`, body); else await api.post(`/api/admin/${_path}`, body)
      toast(t('تم الحفظ', 'Saved')); setEdit(null); reload()
    } catch { toast(t('تعذر الحفظ', 'Save failed'), 'error') }
  }
  const remove = async (path, id) => {
    try { await api.del(`/api/admin/${path}/${id}`); reload() }
    catch { toast(t('العنصر مستخدم ولا يمكن حذفه', 'Item is in use'), 'error') }
  }
  const list = (items, path, kind) => (
    <div className="card divide-y divide-black/5">
      {items.map((x) => (
        <div key={x.id} className="flex items-center gap-3 px-4 py-3">
          {x.icon && <Icon name={x.icon} className="size-5 text-brand-600" />}
          {x.imageUrl && <Img src={x.imageUrl} className="size-9 rounded-lg" />}
          <span className="flex-1 font-medium">{x.nameAr} <span className="text-sm text-ink/45">· {x.nameEn}</span>{x.min != null && <span className="text-xs text-ink/45"> ({x.min}–{x.max})</span>}</span>
          {path === 'cities' && <button className="btn-ghost btn-sm" onClick={() => setCity(x)}>{t(`الأحياء (${x.districts.length})`, `Districts (${x.districts.length})`)}</button>}
          {path !== 'districts' && <button className="btn-soft btn-sm" onClick={() => setEdit({ ...x, _path: path, kind })}><Pencil className="size-4" /></button>}
          <button className="btn-danger btn-sm" onClick={() => remove(path === 'districts' ? 'districts' : path, x.id)}><Trash2 className="size-4" /></button>
        </div>
      ))}
    </div>
  )
  const current = kinds.find((k) => k[0] === tab)

  return (
    <div>
      <DashHeader title={t('الإعدادات والقوائم', 'Catalog & lists')} subtitle={t('تحكم بكل الخيارات التي تظهر في البحث وإضافة العقار', 'Control every option used by search and the listing wizard')}
        action={<button className="btn-primary" onClick={() => setEdit({ nameAr: '', nameEn: '', icon: '', imageUrl: '', _path: tab === 'cities' ? 'cities' : tab === 'types' ? 'types' : 'lookups', kind: current?.[0] })}><Plus className="size-4" />{t('إضافة', 'Add')}</button>} />
      <div className="no-scrollbar mb-5 flex gap-2 overflow-x-auto">
        {[['cities', 'المدن', 'Cities'], ['types', 'أنواع العقارات', 'Property types'], ...kinds].map(([k, a, e]) => <button key={k} className={`chip shrink-0 ${tab === k ? 'chip-on' : ''}`} onClick={() => setTab(k)}>{t(a, e)}</button>)}
      </div>
      {tab === 'cities' ? list(meta.cities, 'cities') : tab === 'types' ? list(meta.types, 'types') : list(meta.lookups[tab] || [], 'lookups', tab)}

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? t('تعديل', 'Edit') : t('إضافة', 'Add')}>
        {edit && (
          <div className="space-y-3">
            <input className="input" placeholder="الاسم بالعربي" value={edit.nameAr} onChange={(e) => setEdit({ ...edit, nameAr: e.target.value })} />
            <input className="input" dir="ltr" placeholder="English name" value={edit.nameEn} onChange={(e) => setEdit({ ...edit, nameEn: e.target.value })} />
            {edit._path !== 'cities' && (
              <div className="flex items-center gap-2">
                <input className="input" dir="ltr" placeholder="lucide icon (e.g. wifi)" value={edit.icon || ''} onChange={(e) => setEdit({ ...edit, icon: e.target.value })} />
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-600"><Icon name={edit.icon} className="size-5" /></span>
              </div>
            )}
            {edit._path === 'cities' && <input className="input" dir="ltr" placeholder="Image URL" value={edit.imageUrl || ''} onChange={(e) => setEdit({ ...edit, imageUrl: e.target.value })} />}
            {edit.kind === 'Capacity' && <div className="grid grid-cols-2 gap-2"><input type="number" className="input" placeholder="Min" value={edit.min ?? ''} onChange={(e) => setEdit({ ...edit, min: +e.target.value })} /><input type="number" className="input" placeholder="Max" value={edit.max ?? ''} onChange={(e) => setEdit({ ...edit, max: +e.target.value })} /></div>}
            <button className="btn-primary w-full" disabled={!edit.nameAr} onClick={save}>{t('حفظ', 'Save')}</button>
          </div>
        )}
      </Modal>
      <Modal open={!!city} onClose={() => setCity(null)} title={city && t(`أحياء ${city.nameAr}`, `${city.nameEn} districts`)}>
        {city && <DistrictEditor city={meta.cities.find((c) => c.id === city.id) || city} onChange={reload} />}
      </Modal>
    </div>
  )
}

function DistrictEditor({ city, onChange }) {
  const { t } = useLang()
  const [f, setF] = useState({ nameAr: '', nameEn: '' })
  return (
    <div>
      <div className="max-h-72 space-y-2 overflow-y-auto">
        {city.districts.map((d) => (
          <div key={d.id} className="flex items-center justify-between rounded-xl bg-sand px-3 py-2 text-sm">
            {d.nameAr} · {d.nameEn}
            <button className="text-coral" onClick={async () => { await api.del(`/api/admin/districts/${d.id}`).catch(() => {}); onChange() }}><Trash2 className="size-4" /></button>
          </div>
        ))}
      </div>
      <div className="mt-4 flex gap-2">
        <input className="input" placeholder="الحي" value={f.nameAr} onChange={(e) => setF({ ...f, nameAr: e.target.value })} />
        <input className="input" dir="ltr" placeholder="District" value={f.nameEn} onChange={(e) => setF({ ...f, nameEn: e.target.value })} />
        <button className="btn-primary" disabled={!f.nameAr} onClick={async () => { await api.post('/api/admin/districts', { ...f, cityId: city.id }); setF({ nameAr: '', nameEn: '' }); onChange() }}><Plus className="size-4" /></button>
      </div>
      <p className="mt-2 text-xs text-ink/40">{t('لا يمكن حذف حي مرتبط بعقارات', 'Districts used by listings cannot be deleted')}</p>
    </div>
  )
}

export function AdminOffers() {
  const { data, reload } = useFetch('/api/admin/offers')
  const { t } = useLang()
  const [edit, setEdit] = useState(null)
  const save = async () => {
    const { id, ...body } = edit
    if (id) await api.put(`/api/admin/offers/${id}`, body); else await api.post('/api/admin/offers', body)
    setEdit(null); reload()
  }
  return (
    <div>
      <DashHeader title={t('العروض والواجهة الرئيسية', 'Offers & home hero')} subtitle={t('تحكم بشرائح الواجهة الرئيسية والعروض المميزة', 'Manage hero slides and featured offers')}
        action={<button className="btn-primary" onClick={() => setEdit({ kind: 'offer', title: '', subtitle: '', imageUrl: '', badge: '', link: '/search', isActive: true, order: 1 })}><Plus className="size-4" />{t('إضافة', 'Add')}</button>} />
      {['hero', 'offer', 'story'].map((k) => (
        <div key={k} className="mb-8">
          <h2 className="mb-3 font-semibold">{k === 'hero' ? t('شرائح الواجهة (Hero)', 'Hero slides') : k === 'story' ? t('قصص نجاح المضيفين (العنوان = الاسم، الوصف = الاقتباس، الشارة = الصفة، الرابط = فيديو يوتيوب)', 'Host success stories (title = name, subtitle = quote, badge = role, link = YouTube)') : t('العروض المميزة', 'Featured offers')}</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {data?.filter((o) => o.kind === k).map((o) => (
              <div key={o.id} className={`card overflow-hidden ${!o.isActive ? 'opacity-50' : ''}`}>
                <div className="relative h-36"><Img src={o.imageUrl} className="h-full w-full" /><span className="absolute start-3 top-3 rounded-full bg-gold px-2 py-0.5 text-xs font-bold">{o.badge}</span></div>
                <div className="p-4">
                  <b>{o.title}</b><p className="line-clamp-1 text-sm text-ink/60">{o.subtitle}</p>
                  <div className="mt-3 flex gap-2">
                    <button className="btn-soft btn-sm" onClick={() => setEdit(o)}><Pencil className="size-4" /></button>
                    <button className="btn-danger btn-sm" onClick={async () => { await api.del(`/api/admin/offers/${o.id}`); reload() }}><Trash2 className="size-4" /></button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={t('العرض', 'Offer')}>
        {edit && (
          <div className="space-y-3">
            <Select className="input" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}><option value="hero">Hero</option><option value="offer">{t('عرض مميز', 'Offer')}</option><option value="story">{t('قصة نجاح مضيف', 'Host story')}</option></Select>
            <input className="input" placeholder={t('العنوان', 'Title')} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            <input className="input" placeholder={t('الوصف', 'Subtitle')} value={edit.subtitle} onChange={(e) => setEdit({ ...edit, subtitle: e.target.value })} />
            <input className="input" placeholder={t('الشارة / الموقع', 'Badge / location')} value={edit.badge || ''} onChange={(e) => setEdit({ ...edit, badge: e.target.value })} />
            <div className="flex gap-2">
              <input className="input" dir="ltr" placeholder="Image URL" value={edit.imageUrl} onChange={(e) => setEdit({ ...edit, imageUrl: e.target.value })} />
              <label className="btn-ghost shrink-0 cursor-pointer">{t('رفع', 'Upload')}<input type="file" accept="image/*" className="hidden" onChange={async (e) => { const [u] = await api.upload(e.target.files); setEdit({ ...edit, imageUrl: u }) }} /></label>
            </div>
            <input className="input" dir="ltr" placeholder="/search?offers=true" value={edit.link || ''} onChange={(e) => setEdit({ ...edit, link: e.target.value })} />
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={edit.isActive} onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })} />{t('مفعل', 'Active')}</label>
              <input type="number" className="input !w-24" value={edit.order} onChange={(e) => setEdit({ ...edit, order: +e.target.value })} />
            </div>
            <button className="btn-primary w-full" onClick={save}>{t('حفظ', 'Save')}</button>
          </div>
        )}
      </Modal>
    </div>
  )
}

export function AdminNotifications() {
  const { t } = useLang()
  const toast = useToast()
  const [f, setF] = useState({ title: '', body: '', role: '' })
  const [busy, setBusy] = useState(false)
  return (
    <div className="max-w-2xl">
      <DashHeader title={t('إدارة الإشعارات', 'Notifications')} subtitle={t('أرسل إشعارات فورية للمستخدمين (تصل لحظياً عبر SignalR)', 'Push real-time notifications to users (via SignalR)')} />
      <div className="card space-y-4 p-6">
        <div>
          <label className="label">{t('الفئة المستهدفة', 'Audience')}</label>
          <div className="flex flex-wrap gap-2">
            {[['', t('الجميع', 'Everyone')], ...Object.entries(roleText).map(([k, v]) => [k, t(...v)])].map(([k, l]) => <button key={k} className={`chip ${f.role === k ? 'chip-on' : ''}`} onClick={() => setF({ ...f, role: k })}>{l}</button>)}
          </div>
        </div>
        <input className="input" placeholder={t('عنوان الإشعار', 'Title')} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <textarea className="input min-h-28" placeholder={t('نص الإشعار', 'Message')} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        <button className="btn-primary" disabled={!f.title || !f.body || busy} onClick={async () => {
          setBusy(true)
          try { const r = await api.post('/api/admin/notifications', { ...f, role: f.role || null }); toast(t(`تم الإرسال إلى ${r.sent} مستخدم`, `Sent to ${r.sent} users`)); setF({ ...f, title: '', body: '' }) } finally { setBusy(false) }
        }}>{busy ? <Spinner /> : <Megaphone className="size-4" />}{t('إرسال الإشعار', 'Send')}</button>
      </div>
    </div>
  )
}

const settingLabels = {
  serviceFeePercent: ['رسوم الخدمة على الضيف %', 'Guest service fee %'], vatPercent: ['ضريبة القيمة المضافة %', 'VAT %'],
  minPrice: ['أدنى سعر في فلتر البحث', 'Search min price'], maxPrice: ['أعلى سعر في فلتر البحث', 'Search max price'],
  minArea: ['أدنى مساحة في الفلتر', 'Search min area'], maxArea: ['أعلى مساحة في الفلتر', 'Search max area'],
  changeFee: ['رسوم تغيير موعد الحجز', 'Date change fee'], providerCommissionPercent: ['عمولة مقدمي الخدمات %', 'Provider commission %'],
  estimateOccupancy: ['نسبة الإشغال المفترضة لحاسبة الدخل', 'Calculator occupancy rate'],
  hostCommissionPercent: ['عمولة المنصة من المالك % (تُخصم من مبلغ الإيجار)', 'Platform commission from hosts % (of the stay amount)'],
  minPropertyImages: ['الحد الأدنى لصور الوحدة', 'Minimum unit photos'],
  requirePropertyPermit: ['إلزام المالك برفع تصريح الوحدة (true/false)', 'Require a unit permit (true/false)'],
  requireVerifiedGuestToBook: ['منع الحجز قبل توثيق هوية الضيف (true/false)', 'Require verified ID to book (true/false)'],
  'site.phone': ['هاتف خدمة العملاء', 'Support phone'], 'site.email': ['البريد الإلكتروني', 'Support email'], 'site.estimateNote': ['نص توضيح حاسبة الدخل', 'Calculator explanation'],
}

export function AdminSettings() {
  const { data } = useFetch('/api/admin/settings')
  const { reload } = useMeta()
  const { t } = useLang()
  const toast = useToast()
  const [vals, setVals] = useState(null)
  const v = vals || Object.fromEntries((data || []).map((s) => [s.key, s.value]))
  if (!data) return <PageLoader />
  return (
    <div className="max-w-3xl">
      <DashHeader title={t('إعدادات المنصة', 'Platform settings')} />
      <div className="card grid gap-4 p-6 md:grid-cols-2">
        {Object.keys(v).map((k) => (
          <div key={k} className={k.includes('Note') ? 'md:col-span-2' : ''}>
            <label className="label">{t(...(settingLabels[k] || [k, k]))}</label>
            {k.includes('Note') ? <textarea className="input min-h-24" value={v[k]} onChange={(e) => setVals({ ...v, [k]: e.target.value })} /> : <input className="input" value={v[k]} onChange={(e) => setVals({ ...v, [k]: e.target.value })} />}
          </div>
        ))}
        <div className="md:col-span-2"><button className="btn-primary" onClick={async () => { await api.put('/api/admin/settings', v); toast(t('تم حفظ الإعدادات', 'Settings saved')); reload() }}>{t('حفظ', 'Save')}</button></div>
      </div>
    </div>
  )
}
