import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { CHECK_IN_METHODS } from './host/HostGrowth'
import { BellRing, BookmarkPlus, Copy, Gift, KeyRound, MapPin, Printer, Search as SearchIcon, Share2, Trash2, Wifi } from 'lucide-react'
import { Empty, Modal, PageLoader, Spinner } from '../components/ui'
import { api, qs } from '../lib/api'
import { useAuth, useFetch, useToast } from '../lib/store'
import { useLang } from '../lib/i18n'
import { hijri } from '../lib/hijri'
import { disablePush, enablePush, pushState } from '../lib/pwa'

const Page = ({ title, subtitle, children, action }) => (
  <div className="mx-auto max-w-5xl px-4 py-8 md:px-6">
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-bold">{title}</h1>
        {subtitle && <p className="mt-1 text-ink/55">{subtitle}</p>}
      </div>
      {action}
    </div>
    {children}
  </div>
)

/* ---------------- ZATCA simplified tax invoice ---------------- */
export function InvoicePage() {
  const { id } = useParams()
  const { data: inv, loading, error } = useFetch(`/api/bookings/${id}/invoice`)
  const { t, money, date, lang } = useLang()
  if (loading) return <PageLoader />
  if (error || !inv) return <Page title={t('الفاتورة', 'Invoice')}><Empty icon="file-x" title={t('الفاتورة غير متاحة لهذا الحجز', 'No invoice for this booking yet')} /></Page>
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 print:p-0">
      <div className="mb-4 flex justify-end gap-2 print:hidden">
        <button className="btn-primary btn-sm" onClick={() => window.print()}><Printer className="size-4" />{t('طباعة / حفظ PDF', 'Print / save PDF')}</button>
      </div>
      <div className="card p-8 print:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <div className="text-2xl font-bold text-brand-700">{inv.seller.name}</div>
            <div className="mt-1 text-sm text-ink/60">{inv.seller.address}</div>
            {inv.seller.vatNumber && <div className="text-sm">{t('الرقم الضريبي:', 'VAT no.:')} <b dir="ltr">{inv.seller.vatNumber}</b></div>}
            {inv.seller.crNumber && <div className="text-sm">{t('السجل التجاري:', 'CR no.:')} <b dir="ltr">{inv.seller.crNumber}</b></div>}
          </div>
          <div className="w-36 shrink-0 [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: inv.qrSvg }} />
        </div>
        <div className="mt-6 rounded-2xl bg-sand p-4">
          <div className="text-lg font-semibold">{inv.type}</div>
          <div className="mt-1 grid gap-1 text-sm sm:grid-cols-2">
            <div>{t('رقم الفاتورة:', 'Invoice no.:')} <b dir="ltr">{inv.number}</b></div>
            <div>{t('تاريخ الإصدار:', 'Issued:')} <b>{date(inv.issuedAt)}</b> <span className="text-ink/50">({hijri(inv.issuedAt, lang)})</span></div>
            <div>{t('العميل:', 'Customer:')} <b>{inv.buyer.fullName}</b></div>
            <div>{t('الحجز:', 'Booking:')} <b dir="ltr">{inv.booking.code}</b> · {date(inv.booking.checkIn)} → {date(inv.booking.checkOut)}</div>
          </div>
        </div>
        <table className="mt-6 w-full text-sm">
          <thead><tr className="border-b border-black/10 text-ink/50"><th className="py-2 text-start font-medium">{t('البند', 'Item')}</th><th className="py-2 text-end font-medium">{t('المبلغ', 'Amount')}</th></tr></thead>
          <tbody>
            {inv.lines.map((l, i) => <tr key={i} className="border-b border-black/5"><td className="py-2">{l.label}</td><td className="py-2 text-end">{money(l.amount)}</td></tr>)}
            <tr><td className="py-2 text-ink/60">{t('المبلغ الخاضع للضريبة', 'Taxable amount')}</td><td className="py-2 text-end">{money(inv.taxable)}</td></tr>
            <tr><td className="py-2 text-ink/60">{t(`ضريبة القيمة المضافة ${inv.vatPercent}%`, `VAT ${inv.vatPercent}%`)}</td><td className="py-2 text-end">{money(inv.vat)}</td></tr>
            {inv.deposit > 0 && <tr><td className="py-2 text-ink/60">{t('مبلغ تأمين مسترد (غير خاضع للضريبة)', 'Refundable deposit (not taxed)')}</td><td className="py-2 text-end">{money(inv.deposit)}</td></tr>}
            <tr className="border-t-2 border-ink/80 text-base font-bold"><td className="py-3">{t('الإجمالي شامل الضريبة', 'Total incl. VAT')}</td><td className="py-3 text-end">{money(inv.total)}</td></tr>
            {inv.refunded > 0 && <tr className="text-mint"><td className="py-1">{t('مسترد', 'Refunded')}</td><td className="py-1 text-end">{money(inv.refunded)}</td></tr>}
          </tbody>
        </table>
        {!inv.zatcaReady && <p className="mt-6 rounded-xl bg-gold/15 p-3 text-xs text-amber-800 print:hidden">{t('لم يُضف الرقم الضريبي للمنصة بعد (الإعدادات ← seller.vatNumber)، لذلك رمز QR غير مكتمل لهيئة الزكاة.', 'The platform VAT number is not set yet (Settings → seller.vatNumber), so the QR is not ZATCA-complete.')}</p>}
      </div>
    </div>
  )
}

/* ---------------- Arrival guide (lock code, Wi-Fi, directions) ---------------- */
export function ArrivalGuide({ bookingId }) {
  const { data: a, loading } = useFetch(`/api/bookings/${bookingId}/arrival`)
  const { t, date } = useLang()
  if (loading || !a) return <div className="py-6 text-center"><Spinner /></div>
  if (!a.open) return (
    <div className="rounded-2xl bg-sand p-5 text-center text-sm text-ink/70">
      <KeyRound className="mx-auto mb-2 size-7 text-brand-600" />
      {a.hasGuide
        ? t(`تظهر تعليمات الدخول ورمز القفل يوم ${date(a.opensOn)} (موعد الدخول ${a.checkInTime}).`, `Entry instructions and the lock code appear on ${date(a.opensOn)} (check-in ${a.checkInTime}).`)
        : t('سيرسل لك المضيف تعليمات الدخول قبل الوصول.', 'The host will send you entry instructions before arrival.')}
    </div>
  )
  return (
    <div className="space-y-3 text-sm">
      {a.checkInMethod && CHECK_IN_METHODS[a.checkInMethod] && <div className="rounded-2xl bg-sand p-4"><span className="text-ink/60">{t('طريقة الدخول: ', 'How to get in: ')}</span><b>{t(...CHECK_IN_METHODS[a.checkInMethod])}</b></div>}
      {a.access && (a.access.floor != null || a.access.unitNumber) && <div className="rounded-2xl bg-sand p-4"><span className="text-ink/60">{t('الوحدة: ', 'Unit: ')}</span><b>{[a.access.floor == null ? null : a.access.floor === 0 ? t('الأرضي', 'Ground floor') : t(`الدور ${a.access.floor}`, `Floor ${a.access.floor}`), a.access.unitNumber && t(`شقة ${a.access.unitNumber}`, `Apt ${a.access.unitNumber}`)].filter(Boolean).join(' · ')}</b></div>}
      {a.access && (() => {
        const ph = [[a.access.buildingPhoto, t('المبنى', 'Building')], [a.access.entrancePhoto, t('المدخل', 'Entrance')], [a.access.doorPhoto, a.access.hasInnerDoor ? t('الباب الخارجي', 'Outer door') : t('الباب', 'Door')], [a.access.innerDoorPhoto, t('الباب الداخلي', 'Inner door')]].filter(([u]) => u)
        return ph.length > 0 && <div className="grid grid-cols-2 gap-2">{ph.map(([u, l]) => <a key={u} href={u} target="_blank" rel="noreferrer" className="block"><img src={u} alt={l} className="h-28 w-full rounded-xl object-cover" /><div className="mt-1 text-center text-xs text-ink/55">{l}</div></a>)}</div>
      })()}
      {a.accessCode && <div className="flex items-center justify-between rounded-2xl bg-brand-50 p-4"><span className="flex items-center gap-2"><KeyRound className="size-5 text-brand-700" />{t('رمز الدخول', 'Door code')}</span><b className="text-xl tracking-widest" dir="ltr">{a.accessCode}</b></div>}
      {a.wifiName && <div className="flex items-center justify-between rounded-2xl bg-sand p-4"><span className="flex items-center gap-2"><Wifi className="size-5" />{a.wifiName}</span><b dir="ltr">{a.wifiPassword}</b></div>}
      {a.guide && <div className="whitespace-pre-line rounded-2xl border border-black/5 p-4 leading-7">{a.guide}</div>}
      {a.checkOutGuide && <div className="whitespace-pre-line rounded-2xl border border-black/5 p-4 leading-7"><b className="mb-1 block">{t('عند المغادرة', 'When you leave')}</b>{a.checkOutGuide}</div>}
      <a className="btn-ghost btn-sm w-full" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}`}><MapPin className="size-4" />{t('الاتجاهات في الخرائط', 'Directions')}</a>
      <div className="text-center text-xs text-ink/50">{t(`الدخول ${a.checkInTime} · الخروج ${a.checkOutTime}`, `Check-in ${a.checkInTime} · Check-out ${a.checkOutTime}`)}</div>
    </div>
  )
}

/* ---------------- Coupon box (checkout) ---------------- */
export function CouponBox({ propertyId, checkIn, checkOut, value, onChange }) {
  const { t, money } = useLang()
  const [code, setCode] = useState(value?.code || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const errors = {
    coupon_invalid: ['الكود غير صحيح', 'Invalid code'], coupon_expired: ['انتهت صلاحية الكود', 'Code expired'], coupon_not_applicable: ['الكود لا ينطبق على هذا الحجز', 'Code not valid for this stay'],
    coupon_min_subtotal: ['قيمة الحجز أقل من الحد الأدنى للكود', 'Stay is below the minimum for this code'], coupon_used_up: ['انتهت استخدامات الكود', 'Code fully used'], coupon_already_used: ['استخدمت هذا الكود من قبل', 'You already used this code'],
  }
  const apply = async () => {
    setBusy(true); setErr(null)
    try { onChange(await api.get('/api/coupons/check' + qs({ code, propertyId, checkIn, checkOut }))) }
    catch (e) { setErr(errors[e.code] || ['تعذّر التحقق من الكود', 'Could not check the code']); onChange(null) }
    finally { setBusy(false) }
  }
  if (value) return (
    <div className="flex items-center justify-between rounded-2xl bg-mint/10 p-3 text-sm">
      <span className="flex items-center gap-2"><Gift className="size-4 text-mint" /><b dir="ltr">{value.code}</b> · {t('وفّرت', 'You save')} {money(value.discount)}</span>
      <button className="text-xs text-coral" onClick={() => { onChange(null); setCode('') }}>{t('إزالة', 'Remove')}</button>
    </div>
  )
  return (
    <div>
      <div className="flex gap-2">
        <input className="input flex-1 uppercase" dir="ltr" placeholder={t('كود الخصم', 'Promo code')} value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && code && apply()} />
        <button className="btn-ghost" disabled={!code || busy} onClick={apply}>{busy ? <Spinner /> : t('تطبيق', 'Apply')}</button>
      </div>
      {err && <p className="mt-1 text-xs text-coral">{t(...err)}</p>}
    </div>
  )
}

/* ---------------- Account extras: referral, push, saved searches ---------------- */
export function ReferralCard() {
  const { data } = useFetch('/api/me/referral')
  const { t, money, date } = useLang()
  const toast = useToast()
  if (!data) return null
  const link = `${window.location.origin}/?ref=${data.code}`
  const share = async () => {
    const text = t(`احجز إقامتك على ديار واحصل على خصم ${data.welcomePercent}% بكود الدعوة ${data.code}`, `Book on Diyar and get ${data.welcomePercent}% off with my invite code ${data.code}`)
    if (navigator.share) navigator.share({ title: 'Diyar', text, url: link }).catch(() => {})
    else { await navigator.clipboard.writeText(`${text}\n${link}`); toast(t('تم نسخ رابط الدعوة', 'Invite link copied')) }
  }
  return (
    <div className="card p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Gift className="size-5 text-brand-600" />{t('ادعُ أصدقاءك', 'Invite friends')}</h2>
      <p className="mt-1 text-sm text-ink/60">{t(`صديقك يحصل على خصم ${data.welcomePercent}% على أول حجز، وأنت تحصل على خصم بعد أول إقامة له.`, `Your friend gets ${data.welcomePercent}% off their first stay; you get a reward after it.`)}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <code className="rounded-xl bg-sand px-4 py-2 text-lg font-bold tracking-widest" dir="ltr">{data.code}</code>
        <button className="btn-ghost btn-sm" onClick={async () => { await navigator.clipboard.writeText(link); toast(t('تم النسخ', 'Copied')) }}><Copy className="size-4" />{t('نسخ الرابط', 'Copy link')}</button>
        <button className="btn-primary btn-sm" onClick={share}><Share2 className="size-4" />{t('مشاركة', 'Share')}</button>
      </div>
      {data.invited.length > 0 && <div className="mt-4 text-sm text-ink/60">{t(`دعوت ${data.invited.length} أشخاص`, `${data.invited.length} friends joined`)}</div>}
      {data.coupons.length > 0 && (
        <div className="mt-4 space-y-2">
          <div className="text-sm font-semibold">{t('أكواد الخصم الخاصة بك', 'Your promo codes')}</div>
          {data.coupons.map((c) => (
            <div key={c.code} className="flex items-center justify-between rounded-xl bg-mint/10 p-3 text-sm">
              <span><b dir="ltr">{c.code}</b> · {c.kind === 'Percent' ? `${c.value}%` : money(c.value)}{c.note && <span className="text-ink/50"> · {c.note}</span>}</span>
              {c.endsAt && <span className="text-xs text-ink/50">{t('حتى', 'until')} {date(c.endsAt)}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function PushCard() {
  const { t } = useLang()
  const toast = useToast()
  const [state, setState] = useState('loading')
  useEffect(() => { pushState().then(setState) }, [])
  if (state === 'unsupported' || state === 'loading') return null
  const toggle = async () => {
    try { const s = state === 'on' ? await disablePush() : await enablePush(); setState(s); if (s === 'denied') toast(t('الإشعارات محظورة في إعدادات المتصفح', 'Notifications are blocked in your browser settings'), 'error') }
    catch { toast(t('تعذّر تفعيل الإشعارات', 'Could not enable notifications'), 'error') }
  }
  return (
    <div className="card flex flex-wrap items-center justify-between gap-4 p-6">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold"><BellRing className="size-5 text-brand-600" />{t('إشعارات الجهاز', 'Device notifications')}</h2>
        <p className="mt-1 text-sm text-ink/60">{t('تنبيه فوري على هذا الجهاز بالحجوزات والرسائل والمدفوعات، حتى والموقع مغلق.', 'Instant alerts on this device for bookings, messages and payments, even when the site is closed.')}</p>
      </div>
      <button className={state === 'on' ? 'btn-ghost' : 'btn-primary'} disabled={state === 'denied'} onClick={toggle}>
        {state === 'on' ? t('إيقاف', 'Turn off') : state === 'denied' ? t('محظورة', 'Blocked') : t('تفعيل', 'Turn on')}
      </button>
    </div>
  )
}

export function SavedSearchesCard() {
  const { data, reload } = useFetch('/api/me/saved-searches')
  const { t, date } = useLang()
  if (!data?.length) return null
  return (
    <div className="card p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><SearchIcon className="size-5 text-brand-600" />{t('عمليات البحث المحفوظة', 'Saved searches')}</h2>
      <p className="mt-1 text-sm text-ink/60">{t('نرسل لك إشعارًا عند إضافة أماكن جديدة تطابقها.', 'We notify you when new places match.')}</p>
      <div className="mt-4 divide-y divide-black/5">
        {data.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-3 py-3">
            <Link to={`/search?${s.query}`} className="min-w-0 flex-1 truncate font-medium hover:text-brand-700">{s.name}<span className="ms-2 text-xs text-ink/40">{date(s.createdAt)}</span></Link>
            <button className="rounded-full p-2 text-coral hover:bg-coral/10" onClick={async () => { await api.del(`/api/me/saved-searches/${s.id}`); reload() }}><Trash2 className="size-4" /></button>
          </div>
        ))}
      </div>
    </div>
  )
}

export function AccountExtras() {
  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-2">
      <ReferralCard />
      <div className="space-y-6"><PushCard /><SavedSearchesCard /></div>
    </div>
  )
}

/* ---------------- Search: save this search ---------------- */
export function SaveSearchButton({ label }) {
  const { user, requireAuth } = useAuth()
  const [params] = useSearchParams()
  const { t } = useLang()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(label || '')
  const save = async () => {
    const q = new URLSearchParams(params); q.delete('page'); q.delete('bbox')
    try { await api.post('/api/me/saved-searches', { name: name || t('بحثي', 'My search'), query: q.toString() }); toast(t('حفظنا البحث، وسننبهك بالأماكن الجديدة', 'Search saved — we will alert you about new places')); setOpen(false) }
    catch { toast(t('تعذّر الحفظ', 'Could not save'), 'error') }
  }
  return (
    <>
      <button className="btn-ghost btn-sm" onClick={async () => { if (user || (await requireAuth())) { setName(label || ''); setOpen(true) } }}><BookmarkPlus className="size-4" />{t('احفظ البحث', 'Save search')}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('حفظ البحث', 'Save search')}>
        <label className="label">{t('اسم البحث', 'Name')}</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('مثال: شاليه في الرياض', 'e.g. Chalet in Riyadh')} />
        <button className="btn-primary mt-4 w-full" onClick={save}>{t('حفظ وتنبيهي', 'Save & alert me')}</button>
      </Modal>
    </>
  )
}

/* ---------------- CMS pages and FAQ ---------------- */
export function ContentPage({ kind }) {
  const { data, loading } = useFetch(`/api/content/${kind}`)
  const { t, lang } = useLang()
  if (loading) return <PageLoader />
  const title = data ? (lang === 'ar' ? data.titleAr : data.titleEn || data.titleAr) : kind
  const body = data ? (lang === 'ar' ? data.bodyAr : data.bodyEn || data.bodyAr) : ''
  return (
    <Page title={title}>
      <div className="card whitespace-pre-line p-8 leading-8 text-ink/75">{body || t('يُضاف المحتوى قريبًا.', 'Content coming soon.')}</div>
    </Page>
  )
}

export function FaqPage() {
  const [audience, setAudience] = useState('guest')
  const { data, loading } = useFetch(`/api/faq?audience=${audience}`, [audience])
  const { t, lang } = useLang()
  return (
    <Page title={t('الأسئلة الشائعة', 'FAQ')}>
      <div className="mb-5 flex gap-2">
        {[['guest', t('للضيوف', 'Guests')], ['host', t('للمضيفين', 'Hosts')], ['provider', t('لمقدمي الخدمات', 'Providers')]].map(([k, l]) => (
          <button key={k} className={audience === k ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'} onClick={() => setAudience(k)}>{l}</button>
        ))}
      </div>
      {loading ? <PageLoader /> : !data?.length ? <Empty icon="help-circle" title={t('لا توجد أسئلة بعد', 'No questions yet')} /> : (
        <div className="space-y-3">
          {data.map((f) => (
            <details key={f.id} className="card group p-5 open:shadow-float">
              <summary className="cursor-pointer list-none font-semibold">{lang === 'ar' ? f.questionAr : f.questionEn || f.questionAr}</summary>
              <p className="mt-3 leading-7 text-ink/70">{lang === 'ar' ? f.answerAr : f.answerEn || f.answerAr}</p>
            </details>
          ))}
        </div>
      )}
    </Page>
  )
}
