import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, GripVertical, ImagePlus, Link2, Trash2, Star } from 'lucide-react'
import { PickMap } from '../../components/MapView'
import { Counter, Icon, Img, PageLoader, Spinner } from '../../components/ui'
import { api } from '../../lib/api'
import { FileUpload, errorText } from '../../components/kit'
import { useMeta, useToast } from '../../lib/store'
import { useLang, directions, directionKeys } from '../../lib/i18n'
import Select from '../../components/Select'
import CancellationPolicyModal, { effectivePolicy, policyText } from '../../components/listing/CancellationPolicyModal'

const blank = {
  title: '', description: '', cityId: '', districtId: '', address: '', lat: null, lng: null, typeId: '', direction: 'North',
  area: 100, rooms: 1, masterRooms: 0, singleBeds: 0, doubleBeds: 1, bathrooms: 1, pools: 0, capacity: 4,
  pricePerNight: 500, discountPercent: 0, deposit: null, freeCancellation: true,
  cancellationPolicy: 'إلغاء مجاني حتى 48 ساعة قبل الدخول، وبعدها يُسترد التأمين فقط.',
  checkInTime: '16:00', checkOutTime: '12:00', videoUrl: '', images: [], lookupIds: [],
  permitNumber: '', cancellationPolicyId: null,
}

/** One-line summary of a policy's rules, e.g. "≥ 48h: 100% · ≥ 0h: 50%". */
export function policySummary(p, t) {
  const g = p.rules.filter((r) => r.cancelledBy === 'Guest')
  if (!g.length) return t('لا توجد قواعد لإلغاء الضيف', 'No guest rules')
  return g.map((r) => t(`قبل ${r.minHoursBeforeCheckIn} ساعة: يُسترد ${r.refundPercent}%`, `≥${r.minHoursBeforeCheckIn}h: ${r.refundPercent}% refund`)).join(' · ')
}

export default function PropertyWizard() {
  const { id } = useParams()
  const { meta } = useMeta()
  const { t, n, ar } = useLang()
  const toast = useToast()
  const nav = useNavigate()
  const [step, setStep] = useState(0)
  const [f, setF] = useState(blank)
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(!!id)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [urlInput, setUrlInput] = useState('')
  const [req, setReq] = useState(null)
  const [policyOpen, setPolicyOpen] = useState(false)
  const [permits, setPermits] = useState([])
  const [otherDocs, setOtherDocs] = useState([])
  const [status, setStatus] = useState(null)
  const [dragFrom, setDragFrom] = useState(null)
  const [dragOver, setDragOver] = useState(null)

  useEffect(() => { api.get('/api/host/requirements').then(setReq).catch(() => setReq({ minImages: 1, permitRequired: true, policies: [] })) }, [])
  useEffect(() => {
    if (!id) return
    api.get(`/api/host/properties/${id}`).then((p) => {
      setF({ ...blank, ...p, videoUrl: p.videoUrl || '', permitNumber: p.permitNumber || '' })
      setPermits(p.documents.filter((d) => d.kind === 'Permit').map((d) => d.file))
      setOtherDocs(p.documents.filter((d) => d.kind !== 'Permit').map((d) => ({ ...d.file, kind: d.kind })))
      setStatus({ status: p.status, reason: p.reviewReason })
      setCode(p.code); setLoading(false)
    })
  }, [id])

  if (loading || !meta || !req) return <PageLoader />
  const set = (patch) => setF((x) => ({ ...x, ...patch }))
  const city = meta.cities.find((c) => c.id == f.cityId)
  const lk = meta.lookups
  const toggleLookup = (lid) => set({ lookupIds: f.lookupIds.includes(lid) ? f.lookupIds.filter((x) => x !== lid) : [...f.lookupIds, lid] })

  const steps = [
    t('عن المكان', 'Basics'), t('المواصفات', 'Specs'), t('الفئة والمساحة', 'Category & size'), t('الغرف والحمامات', 'Rooms & baths'),
    t('السعر والتأمين', 'Price & deposit'), t('الصور والوصف', 'Media & description'), t('التجهيزات المتوفرة', 'Amenities'),
    t('التصريح والمستندات', 'Permit & documents'),
  ]
  const valid = [
    f.title.trim() && f.cityId && f.districtId && f.address.trim(),
    f.typeId,
    f.area > 0 && f.capacity > 0,
    true,
    f.pricePerNight > 0,
    f.images.length >= Math.max(1, req.minImages) && f.description.trim() && f.lat,
    true,
    !req.permitRequired || permits.length > 0,
  ]

  const moveImage = (from, to) => {
    if (from == null || to < 0 || to >= f.images.length || from === to) return
    const next = [...f.images]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    set({ images: next })
  }
  const upload = async (files) => {
    setUploading(true)
    try { const urls = await api.upload(files); set({ images: [...f.images, ...urls] }) } finally { setUploading(false) }
  }

  const submit = async () => {
    setBusy(true)
    const policy = effectivePolicy(req.policies, f.cancellationPolicyId)
    const body = {
      ...f, cityId: +f.cityId, districtId: +f.districtId, typeId: +f.typeId, deposit: f.deposit ? +f.deposit : null, videoUrl: f.videoUrl || null,
      cancellationPolicyId: policy?.id ?? null,
      // "Free cancellation" badge in search = the chosen policy refunds the guest in full on its earliest rule.
      freeCancellation: !!policy?.rules.some((r) => r.cancelledBy === 'Guest' && r.refundPercent >= 100),
      cancellationPolicy: policy ? policyText(policy) : f.cancellationPolicy,
      documents: [...permits.map((d) => ({ kind: 'Permit', fileId: d.id })), ...otherDocs.map((d) => ({ kind: d.kind || 'Other', fileId: d.id }))],
    }
    try {
      const saved = id ? await api.put(`/api/host/properties/${id}`, body) : await api.post('/api/host/properties', body)
      toast(!id ? t('تم إرسال وحدتك للمراجعة ✨ ستظهر للضيوف بعد موافقة الإدارة.', 'Submitted for review ✨ It goes live once the admin approves it.')
        : saved?.status === 'Pending' ? t('تم الحفظ وأُرسلت الوحدة لمراجعة الإدارة، ولن تظهر للضيوف حتى توافق.', 'Saved and sent to the admin for review; hidden from guests until approved.')
          : t('تم حفظ التعديلات.', 'Changes saved.'))
      nav('/host/properties')
    } catch (e) {
      toast(errorText(e, t), 'error')
    } finally { setBusy(false) }
  }

  const chip = (l) => (
    <button key={l.id} type="button" onClick={() => toggleLookup(l.id)} className={`chip ${f.lookupIds.includes(l.id) ? 'chip-on' : ''}`}>
      <Icon name={l.icon} className="size-4" />{n(l)}{f.lookupIds.includes(l.id) && <Check className="size-3.5" />}
    </button>
  )
  const num = (k, label, max = 50) => (
    <div key={k} className="flex items-center justify-between rounded-2xl border border-black/5 bg-white p-4">
      <span className="font-medium">{label}</span>
      <Counter value={+f[k] || 0} max={max} onChange={(v) => set({ [k]: v })} />
    </div>
  )

  const body = [
    <div className="grid gap-4 md:grid-cols-2" key="0">
      <div className="md:col-span-2">
        <label className="label">{t('رقم المكان', 'Unique code')}</label>
        <input className="input bg-black/5" disabled value={code || t('يظهر تلقائيًا بعد الحفظ', 'Generated on save')} />
      </div>
      <div className="md:col-span-2"><label className="label">{t('اسم المكان', 'Property name')}</label><input className="input" value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder={t('مثلاً: شاليه اللؤلؤة', 'e.g. Pearl Chalet')} /></div>
      <div>
        <label className="label">{t('المدينة', 'City')}</label>
        <Select className="input" value={f.cityId} onChange={(e) => set({ cityId: e.target.value, districtId: '' })}>
          <option value="">{t('اختر المدينة', 'Select city')}</option>{meta.cities.map((c) => <option key={c.id} value={c.id}>{n(c)}</option>)}
        </Select>
      </div>
      <div>
        <label className="label">{t('الحي', 'District')}</label>
        <Select className="input" value={f.districtId} disabled={!city} onChange={(e) => set({ districtId: e.target.value })}>
          <option value="">{t('اختر الحي', 'Select district')}</option>{city?.districts.map((d) => <option key={d.id} value={d.id}>{n(d)}</option>)}
        </Select>
      </div>
      <div className="md:col-span-2"><label className="label">{t('العنوان بالتفصيل', 'Full address')}</label><input className="input" value={f.address} onChange={(e) => set({ address: e.target.value })} /></div>
    </div>,

    <div key="1" className="space-y-6">
      <div>
        <label className="label">{t('نوع المكان', 'Property type')}</label>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {meta.types.map((x) => (
            <button key={x.id} type="button" onClick={() => set({ typeId: x.id })}
              className={`flex flex-col items-center gap-2 rounded-2xl border-2 p-4 transition ${f.typeId == x.id ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-black/5 bg-white hover:border-black/15'}`}>
              <Icon name={x.icon} className="size-7" /><span className="text-sm font-medium">{n(x)}</span>
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="label">{t('اتجاه المكان', 'Facing')}</label>
        <div className="flex flex-wrap gap-2">
          {directionKeys.map((k, i) => <button key={k} type="button" className={`chip ${f.direction === k ? 'chip-on' : ''}`} onClick={() => set({ direction: k })}>{t(...directions[i])}</button>)}
        </div>
      </div>
    </div>,

    <div key="2" className="space-y-6">
      <div><label className="label">{t('فئة المكان (يمكن اختيار أكثر من فئة)', 'Suitable for (multi-select)')}</label><div className="flex flex-wrap gap-2">{lk.Category?.map((l) => chip(l))}</div></div>
      <div><label className="label">{t('تصنيف المكان', 'Style')}</label><div className="flex flex-wrap gap-2">{lk.Classification?.map((l) => chip(l))}</div></div>
      <div className="grid gap-4 md:grid-cols-2">
        <div><label className="label">{t('المساحة (م²)', 'Area (m²)')}</label><input type="number" className="input" value={f.area} onChange={(e) => set({ area: +e.target.value })} /></div>
        <div><label className="label">{t('السعة (عدد الأشخاص)', 'Capacity (guests)')}</label><input type="number" className="input" value={f.capacity} onChange={(e) => set({ capacity: +e.target.value })} /></div>
      </div>
      {num('rooms', t('عدد الغرف', 'Rooms'))}
    </div>,

    <div key="3" className="grid gap-3 md:grid-cols-2">
      {num('masterRooms', t('غرف ماستر', 'Master rooms'))}
      {num('singleBeds', t('أسرّة مفردة', 'Single beds'))}
      {num('doubleBeds', t('أسرّة مزدوجة', 'Double beds'))}
      {num('bathrooms', t('الحمامات', 'Bathrooms'))}
    </div>,

    <div key="4" className="grid gap-4 md:grid-cols-2">
      <div><label className="label">{t('سعر الليلة (ر.س)', 'Price per night (SAR)')}</label><input type="number" className="input text-lg font-semibold" value={f.pricePerNight} onChange={(e) => set({ pricePerNight: +e.target.value })} /></div>
      <div><label className="label">{t('نسبة الخصم %', 'Discount %')}</label><input type="number" min={0} max={90} className="input" value={f.discountPercent} onChange={(e) => set({ discountPercent: +e.target.value })} /></div>
      <div className="md:col-span-2 rounded-2xl border border-black/5 bg-white p-4">
        <label className="flex items-center justify-between gap-3 font-medium">
          {t('هل تريد إضافة مبلغ تأمين؟', 'Requires a security deposit')}
          <input type="checkbox" className="size-5 accent-brand-600" checked={f.deposit != null} onChange={(e) => set({ deposit: e.target.checked ? 500 : null })} />
        </label>
        {f.deposit != null && <input type="number" className="input mt-3" value={f.deposit} onChange={(e) => set({ deposit: e.target.value })} placeholder={t('مبلغ التأمين', 'Deposit amount')} />}
      </div>
      <div className="md:col-span-2">
        <label className="label">{t('سياسة الإلغاء والاسترجاع', 'Cancellation & refund policy')}</label>
        {req.policies.length === 0 ? <p className="rounded-2xl bg-black/5 p-3 text-sm text-ink/60">{t('لا توجد سياسات إلغاء معتمدة حتى الآن، وستُطبَّق قواعد المنصة الافتراضية.', 'No policies yet; the platform defaults apply.')}</p> : (() => {
          const current = effectivePolicy(req.policies, f.cancellationPolicyId)
          return (
            <div className="flex items-start justify-between gap-3 rounded-2xl border border-black/10 bg-white p-4 text-sm">
              <div>
                <b className="text-base">{n(current)}</b>
                {current.recommendation > 0 && <span className="ms-2 text-xs text-emerald-600">({t('موصى به', 'recommended')})</span>}
                {current.recommendation < 0 && <span className="ms-2 text-xs text-coral">({t('غير موصى به', 'not recommended')})</span>}
                <div className="mt-1 leading-6 text-ink/60">{current.description}</div>
              </div>
              <button type="button" className="btn-soft btn-sm shrink-0" onClick={() => setPolicyOpen(true)}>{t('تعديل', 'Edit')}</button>
            </div>
          )
        })()}
        <CancellationPolicyModal open={policyOpen} onClose={() => setPolicyOpen(false)} policies={req.policies} value={f.cancellationPolicyId} onSave={(id) => set({ cancellationPolicyId: id })} />
        <div className="mt-3 flex flex-wrap gap-2">{lk.Policy?.filter((l) => l.nameEn !== 'Free cancellation').map((l) => chip(l))}</div>
      </div>
      <div><label className="label">{t('وقت الدخول', 'Check-in time')}</label><input type="time" className="input" value={f.checkInTime} onChange={(e) => set({ checkInTime: e.target.value })} /></div>
      <div><label className="label">{t('وقت الخروج', 'Check-out time')}</label><input type="time" className="input" value={f.checkOutTime} onChange={(e) => set({ checkOutTime: e.target.value })} /></div>
    </div>,

    <div key="5" className="space-y-6">
      <div>
        <label className="label">{t('صور المكان (أول صورة هي الغلاف — اسحب الصورة لتغيير ترتيبها)', 'Photos (first is the cover — drag to reorder)')} — {t(`الحد الأدنى ${req.minImages}`, `minimum ${req.minImages}`)}</label>
        <div className="grid grid-cols-3 gap-3 md:grid-cols-5">
          {f.images.map((src, i) => (
            <div key={src + i} draggable
              onDragStart={(e) => { setDragFrom(i); e.dataTransfer.effectAllowed = 'move' }}
              onDragOver={(e) => { e.preventDefault(); if (dragOver !== i) setDragOver(i) }}
              onDragLeave={() => setDragOver((o) => (o === i ? null : o))}
              onDrop={(e) => { e.preventDefault(); moveImage(dragFrom, i); setDragFrom(null); setDragOver(null) }}
              onDragEnd={() => { setDragFrom(null); setDragOver(null) }}
              className={`group relative aspect-square cursor-grab overflow-hidden rounded-2xl transition active:cursor-grabbing ${dragFrom === i ? 'opacity-40' : ''} ${dragOver === i && dragFrom !== i ? 'ring-4 ring-brand-500' : ''}`}>
              <Img src={src} className="h-full w-full" />
              {i === 0 && <span className="absolute start-2 top-2 z-10 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold">{t('الغلاف', 'Cover')}</span>}
              <span className="absolute end-2 top-2 z-10 rounded-full bg-white/90 px-1.5 py-0.5 text-[10px] font-bold">{i + 1}</span>
              <GripVertical className="pointer-events-none absolute bottom-2 start-2 z-10 size-5 text-white drop-shadow" />
              <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/40 opacity-0 transition group-hover:opacity-100 [@media(hover:none)]:bg-transparent [@media(hover:none)]:items-end [@media(hover:none)]:pb-2 [@media(hover:none)]:opacity-100">
                <button type="button" disabled={i === 0} title={t('قبلها', 'Move earlier')} className="rounded-full bg-white p-1.5 disabled:opacity-30" onClick={() => moveImage(i, i - 1)}><ChevronRight className="size-4 ltr:rotate-180" /></button>
                {i > 0 && <button type="button" className="rounded-full bg-white p-1.5" onClick={() => set({ images: [src, ...f.images.filter((_, k) => k !== i)] })}><Star className="size-4" /></button>}
                <button type="button" className="rounded-full bg-white p-1.5 text-coral" onClick={() => set({ images: f.images.filter((_, k) => k !== i) })}><Trash2 className="size-4" /></button>
                <button type="button" disabled={i === f.images.length - 1} title={t('بعدها', 'Move later')} className="rounded-full bg-white p-1.5 disabled:opacity-30" onClick={() => moveImage(i, i + 1)}><ChevronLeft className="size-4 ltr:rotate-180" /></button>
              </div>
            </div>
          ))}
          <label className="grid aspect-square cursor-pointer place-items-center rounded-2xl border-2 border-dashed border-brand-200 bg-brand-50/50 text-brand-600 transition hover:bg-brand-50">
            {uploading ? <Spinner /> : <div className="text-center text-xs"><ImagePlus className="mx-auto mb-1 size-6" />{t('ارفع صور/فيديو', 'Upload')}</div>}
            <input type="file" multiple accept="image/*,video/*" className="hidden" onChange={(e) => upload(e.target.files)} />
          </label>
        </div>
        <div className="mt-3 flex gap-2">
          <input className="input" dir="ltr" placeholder="https://…jpg" value={urlInput} onChange={(e) => setUrlInput(e.target.value)} />
          <button type="button" className="btn-ghost" disabled={!urlInput} onClick={() => { set({ images: [...f.images, urlInput] }); setUrlInput('') }}><Link2 className="size-4" />{t('إضافة رابط', 'Add URL')}</button>
        </div>
      </div>
      <div><label className="label">{t('رابط فيديو (يوتيوب)', 'External video (YouTube)')}</label><input className="input" dir="ltr" value={f.videoUrl} onChange={(e) => set({ videoUrl: e.target.value })} /></div>
      <div><label className="label">{t('وصف المكان', 'Description')}</label><textarea className="input min-h-36" value={f.description} onChange={(e) => set({ description: e.target.value })} /></div>
      <div>
        <label className="label">{t('حدد موقع المكان على الخريطة (اضغط عليها)', 'Pin the location (click on the map)')}</label>
        <div className="h-80 overflow-hidden rounded-3xl"><PickMap value={f.lat ? { lat: f.lat, lng: f.lng } : null} onChange={(v) => set(v)} className="h-full w-full" /></div>
        {f.lat && <p className="mt-2 text-xs text-ink/50" dir="ltr">{f.lat}, {f.lng}</p>}
      </div>
    </div>,

    <div key="6" className="space-y-6">
      {num('pools', t('عدد المسابح', 'Pools'), 10)}
      <div><label className="label">{t('نوع المسبح', 'Pool type')}</label><div className="flex flex-wrap gap-2">{lk.PoolType?.map((l) => chip(l))}</div></div>
      <div><label className="label">{t('أنواع الحمامات', 'Bathroom features')}</label><div className="flex flex-wrap gap-2">{lk.BathType?.map((l) => chip(l))}</div></div>
      <div><label className="label">{t('المزايا المتوفرة', 'Amenities')}</label><div className="flex flex-wrap gap-2">{lk.Amenity?.map((l) => chip(l))}</div></div>
      <div><label className="label">{t('تجهيزات المطبخ', 'Kitchen')}</label><div className="flex flex-wrap gap-2">{lk.Kitchen?.map((l) => chip(l))}</div></div>
    </div>,

    <div key="7" className="space-y-6">
      <p className="rounded-2xl bg-brand-50 p-3 text-sm text-brand-800">{t('لا تُنشر الوحدة إلا بعد مراجعة الإدارة للتصريح والمستندات والصور. مستنداتك خاصة ولا يطّلع عليها إلا فريق المراجعة.', 'The unit goes live only after the team reviews the permit, documents and photos. Documents are private.')}</p>
      <div><label className="label">{t('رقم التصريح', 'Permit number')}</label><input className="input" dir="ltr" value={f.permitNumber} onChange={(e) => set({ permitNumber: e.target.value })} /></div>
      <div><label className="label">{t('صورة تصريح الوحدة', 'Unit permit')}{req.permitRequired && ' *'}</label><FileUpload purpose="permit" value={permits} onChange={setPermits} max={4} label={t('ارفع التصريح', 'Upload permit')} /></div>
      <div><label className="label">{t('مستندات أخرى (صك، عقد إيجار…)', 'Other documents (title deed, lease…)')}</label><FileUpload purpose="property-doc" value={otherDocs} onChange={setOtherDocs} max={6} /></div>
    </div>,
  ]

  const last = step === steps.length - 1
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-2xl font-bold md:text-3xl">{id ? t('تعديل المكان', 'Edit property') : t('إضافة مكان جديد', 'Add a new property')}</h1>
      {status?.status === 'Rejected' && <div className="mt-4 rounded-2xl bg-coral/10 p-4 text-sm text-coral"><b>{t('رفضت الإدارة هذه الوحدة:', 'The team rejected this unit:')}</b> {status.reason}<div className="text-xs">{t('عدّل البيانات واحفظها، وستُرسل للمراجعة مرة أخرى.', 'Fix the details and save to resubmit.')}</div></div>}
      {status?.status === 'Hidden' && status.reason && <div className="mt-4 rounded-2xl bg-black/5 p-4 text-sm">{t('الإدارة أخفت الوحدة:', 'Hidden by the team:')} {status.reason}</div>}
      {status?.status === 'Pending' && <div className="mt-4 rounded-2xl bg-gold/15 p-4 text-sm text-amber-800">{t('الوحدة قيد المراجعة لدى الإدارة.', 'The unit is under review.')}</div>}
      <div className="no-scrollbar mt-6 flex gap-2 overflow-x-auto pb-2">
        {steps.map((s, i) => (
          <button key={i} onClick={() => (i < step || valid.slice(0, i).every(Boolean)) && setStep(i)}
            className={`flex shrink-0 items-center gap-2 rounded-full px-3 py-2 text-sm transition ${i === step ? 'bg-brand-600 text-white' : i < step ? 'bg-brand-50 text-brand-700' : 'bg-white text-ink/50'}`}>
            <span className={`grid size-6 place-items-center rounded-full text-xs ${i === step ? 'bg-white text-ink' : i < step ? 'bg-brand-600 text-white' : 'bg-black/5'}`}>{i < step ? <Check className="size-3.5" /> : i + 1}</span>
            {s}
          </button>
        ))}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/5">
        <motion.div className="h-full rounded-full bg-gradient-to-l from-brand-500 to-brand-700" animate={{ width: `${((step + 1) / steps.length) * 100}%` }} />
      </div>

      <div className="card mt-6 p-6 md:p-8">
        <h2 className="mb-6 text-xl font-semibold">{t('الخطوة', 'Step')} {step + 1}: {steps[step]}</h2>
        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, x: ar ? -20 : 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: ar ? 20 : -20 }} transition={{ duration: 0.2 }}>
            {body[step]}
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="mt-6 flex justify-between">
        <button className="btn-ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>{ar ? <ArrowRight className="size-4" /> : <ArrowLeft className="size-4" />}{t('رجوع', 'Back')}</button>
        {last ? (
          <button className="btn-primary px-8" disabled={busy || !valid.every(Boolean)} onClick={submit}>{busy && <Spinner />}{id ? t('احفظ التعديلات', 'Save changes') : t('انشر المكان', 'Submit listing')}</button>
        ) : (
          <button className="btn-primary px-8" disabled={!valid[step]} onClick={() => setStep(step + 1)}>{t('التالي', 'Next')}{ar ? <ArrowLeft className="size-4" /> : <ArrowRight className="size-4" />}</button>
        )}
      </div>
    </div>
  )
}
