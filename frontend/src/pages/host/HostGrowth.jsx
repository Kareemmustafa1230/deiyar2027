import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CalendarSync, Copy, Download, KeyRound, Lightbulb, Plus, RefreshCw, ShieldCheck, Sparkles, Trash2 } from 'lucide-react'
import { DashHeader } from '../../components/DashLayout'
import { PageLoader, Spinner } from '../../components/ui'
import Select from '../../components/Select'
import { api } from '../../lib/api'
import { useFetch, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'

export const CHECK_IN_METHODS = {
  SmartLock: ['دخول ذكي (قفل ذكي)', 'Smart lock'],
  Keypad: ['رمز على لوحة الباب', 'Door keypad code'],
  KeyBox: ['مفتاح في صندوق مفاتيح', 'Key in a lockbox'],
  Reception: ['استلام من الاستقبال', 'Reception desk'],
  HostMeets: ['يستقبلك المضيف ويسلّمك المفتاح', 'The host meets you with the key'],
}

/* ---------------- Per-listing extras: licence, arrival guide, iCal sync, auto-cleaning ---------------- */
export function PropertyExtras() {
  const { id } = useParams()
  const { data, loading, reload } = useFetch(`/api/host/properties/${id}/extras`, [id])
  const { data: suggestion } = useFetch(`/api/host/properties/${id}/price-suggestion`, [id])
  const { t, money, date } = useLang()
  const toast = useToast()
  const [f, setF] = useState(null)
  const [feed, setFeed] = useState({ name: '', url: '' })
  const [busy, setBusy] = useState(false)
  if (loading || !data) return <PageLoader />
  const v = f || data
  const set = (k) => (e) => setF({ ...v, [k]: e.target.value })
  const save = async () => {
    setBusy(true)
    try {
      await api.put(`/api/host/properties/${id}/extras`, { ...v, tourismLicenseExpiry: v.tourismLicenseExpiry || null, autoCleaningServiceId: v.autoCleaningServiceId || null })
      toast(t('تم الحفظ', 'Saved')); setF(null); reload()
    } finally { setBusy(false) }
  }
  const addFeed = async () => {
    try {
      const r = await api.post(`/api/host/properties/${id}/feeds`, feed)
      toast(r.error ? t('أُضيف الرابط لكن تعذّرت قراءته الآن', 'Added, but the link could not be read yet') : t(`تمت المزامنة: ${r.blockedNights} ليلة محجوزة`, `Synced: ${r.blockedNights} booked nights`), r.error ? 'error' : 'success')
      setFeed({ name: '', url: '' }); reload()
    } catch (e) { toast(e.code === 'invalid_url' ? t('الرابط غير صحيح (يجب أن يبدأ بـ https)', 'Invalid link (must be https)') : t('تعذّرت الإضافة', 'Could not add'), 'error') }
  }

  return (
    <div className="max-w-4xl space-y-6">
      <DashHeader title={t('إعدادات إضافية للوحدة', 'More listing settings')} subtitle={t('الترخيص، دليل الوصول، مزامنة التقويم والتنظيف التلقائي', 'Licence, arrival guide, calendar sync and auto-cleaning')}
        action={<Link to={`/host/properties/${id}`} className="btn-ghost">{t('تعديل بيانات الوحدة', 'Edit listing')}</Link>} />

      {suggestion && (
        <div className="card flex flex-wrap items-center gap-4 p-5">
          <Lightbulb className="size-8 text-gold" />
          <div className="flex-1">
            <div className="font-semibold">{t(`السعر المقترح: ${money(suggestion.suggested)} لليلة (${money(suggestion.weekend)} نهاية الأسبوع)`, `Suggested price: ${money(suggestion.suggested)}/night (${money(suggestion.weekend)} weekends)`)}</div>
            <div className="text-sm text-ink/60">{t(`سعرك الحالي ${money(suggestion.current)} · السوق ${money(suggestion.low)}–${money(suggestion.high)} من ${suggestion.peers} وحدة مشابهة · إشغالك آخر 60 يومًا ${suggestion.occupancy}%`, `You: ${money(suggestion.current)} · market ${money(suggestion.low)}–${money(suggestion.high)} from ${suggestion.peers} similar · your 60-day occupancy ${suggestion.occupancy}%`)}</div>
          </div>
          <Link to={`/host/calendar?property=${id}`} className="btn-soft btn-sm">{t('عدّل الأسعار', 'Adjust prices')}</Link>
        </div>
      )}

      <section className="card p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck className="size-5 text-mint" />{t('ترخيص وزارة السياحة', 'Ministry of Tourism licence')}</h2>
        <p className="mt-1 text-sm text-ink/60">{t('مطلوب نظامًا لوحدات الإيجار اليومي في المملكة، ويظهر للضيوف في صفحة الوحدة. سننبهك قبل انتهائه بـ 30 يومًا.', 'Required by law for short-term rentals in KSA and shown to guests. We remind you 30 days before it expires.')}</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div><label className="label">{t('رقم الترخيص', 'Licence number')}</label><input className="input" dir="ltr" value={v.tourismLicense || ''} onChange={set('tourismLicense')} /></div>
          <div><label className="label">{t('تاريخ الانتهاء', 'Expiry date')}</label><input className="input" type="date" value={v.tourismLicenseExpiry || ''} onChange={set('tourismLicenseExpiry')} /></div>
        </div>
      </section>

      <section className="card p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><KeyRound className="size-5 text-brand-600" />{t('دليل الوصول', 'Arrival guide')}</h2>
        <p className="mt-1 text-sm text-ink/60">{t('يظهر للضيف فقط في حجز مؤكد ابتداءً من يوم الوصول.', 'Shown only to a confirmed guest, from check-in day.')}</p>
        <div className="mt-4">
          <label className="label">{t('طريقة الدخول', 'How guests get in')}</label>
          <Select className="input" value={v.checkInMethod || ''} onChange={set('checkInMethod')}>
            <option value="">{t('لم تُحدد', 'Not set')}</option>
            {Object.entries(CHECK_IN_METHODS).map(([k, l]) => <option key={k} value={k}>{t(...l)}</option>)}
          </Select>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <div><label className="label">{t('رمز القفل / الدخول', 'Door / lock code')}</label><input className="input" dir="ltr" value={v.accessCode || ''} onChange={set('accessCode')} /></div>
          <div><label className="label">{t('اسم شبكة الواي فاي', 'Wi-Fi name')}</label><input className="input" dir="ltr" value={v.wifiName || ''} onChange={set('wifiName')} /></div>
          <div><label className="label">{t('كلمة مرور الواي فاي', 'Wi-Fi password')}</label><input className="input" dir="ltr" value={v.wifiPassword || ''} onChange={set('wifiPassword')} /></div>
          <div className="md:col-span-3"><label className="label">{t('تعليمات الوصول', 'Directions & house notes')}</label><textarea className="input min-h-28" value={v.arrivalGuide || ''} onChange={set('arrivalGuide')} placeholder={t('مثال: المدخل من البوابة الشرقية، المواقف خلف المبنى…', 'e.g. Enter from the east gate, parking behind the building…')} /></div>
          <div className="md:col-span-3"><label className="label">{t('تعليمات المغادرة', 'Check-out instructions')}</label><textarea className="input min-h-24" value={v.checkOutGuide || ''} onChange={set('checkOutGuide')} placeholder={t('مثال: اترك المفتاح داخل الوحدة وأطفئ المكيفات', 'e.g. leave the key inside and switch off the AC')} /></div>
        </div>
      </section>

      <section className="card p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Sparkles className="size-5 text-brand-600" />{t('تنظيف تلقائي بعد كل مغادرة', 'Automatic cleaning after each check-out')}</h2>
        <p className="mt-1 text-sm text-ink/60">{t('نحجز الخدمة المختارة تلقائيًا بعد موعد المغادرة بنصف ساعة لكل حجز مؤكد.', 'We book the chosen service 30 minutes after check-out for every confirmed stay.')}</p>
        <Select className="input mt-4 md:w-1/2" value={v.autoCleaningServiceId || ''} onChange={set('autoCleaningServiceId')}>
          <option value="">{t('بدون', 'Off')}</option>
          {data.cleaningServices.map((s) => <option key={s.id} value={s.id}>{s.title} · {s.provider} · {money(s.price)}</option>)}
        </Select>
      </section>

      <button className="btn-primary" disabled={busy || !f} onClick={save}>{busy && <Spinner />}{t('احفظ التغييرات', 'Save changes')}</button>

      <section className="card p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><CalendarSync className="size-5 text-brand-600" />{t('مزامنة التقويم مع المنصات الأخرى', 'Sync calendars with other platforms')}</h2>
        <p className="mt-1 text-sm text-ink/60">{t('انسخ رابط ديار وضعه في Airbnb أو Booking أو Gathern، وأضف روابطهم هنا. نحدّث التواريخ المحجوزة كل ساعة لمنع الحجز المزدوج.', 'Paste the Diyar link into Airbnb, Booking.com or Gathern, and add their links here. Booked dates refresh every hour to prevent double bookings.')}</p>
        <label className="label mt-4">{t('رابط تقويم ديار (للتصدير)', 'Diyar calendar link (export)')}</label>
        <div className="flex gap-2">
          <input className="input flex-1 text-xs" dir="ltr" readOnly value={data.icalUrl} />
          <button className="btn-ghost" onClick={async () => { await navigator.clipboard.writeText(data.icalUrl); toast(t('تم النسخ', 'Copied')) }}><Copy className="size-4" /></button>
        </div>
        <div className="mt-5 divide-y divide-black/5">
          {data.feeds.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{x.name}</div>
                <div className="truncate text-xs text-ink/45" dir="ltr">{x.url}</div>
                <div className={`text-xs ${x.lastError ? 'text-coral' : 'text-ink/55'}`}>{x.lastError ? t('تعذّرت القراءة', 'Could not read') : t(`${x.blockedNights} ليلة محجوزة`, `${x.blockedNights} booked nights`)}{x.lastSyncedAt && ` · ${date(x.lastSyncedAt)}`}</div>
              </div>
              <button className="btn-ghost btn-sm" onClick={async () => { await api.post(`/api/host/feeds/${x.id}/sync`); reload() }}><RefreshCw className="size-4" /></button>
              <button className="btn-ghost btn-sm text-coral" onClick={async () => { await api.del(`/api/host/feeds/${x.id}`); reload() }}><Trash2 className="size-4" /></button>
            </div>
          ))}
        </div>
        <div className="mt-3 grid gap-2 md:grid-cols-[160px_1fr_auto]">
          <input className="input" placeholder={t('الاسم (Airbnb)', 'Name (Airbnb)')} value={feed.name} onChange={(e) => setFeed({ ...feed, name: e.target.value })} />
          <input className="input" dir="ltr" placeholder="https://…/calendar.ics" value={feed.url} onChange={(e) => setFeed({ ...feed, url: e.target.value })} />
          <button className="btn-primary" disabled={!feed.url} onClick={addFeed}><Plus className="size-4" />{t('إضافة', 'Add')}</button>
        </div>
      </section>
    </div>
  )
}

/* ---------------- Monthly statement ---------------- */
export function HostStatement() {
  const now = new Date()
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
  const { data, loading } = useFetch(`/api/host/statement?month=${month}`, [month])
  const { t, money, date } = useLang()
  const download = async () => {
    const res = await fetch(`/api/host/statement?month=${month}&format=csv`, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } })
    const url = URL.createObjectURL(await res.blob())
    Object.assign(document.createElement('a'), { href: url, download: `deiyar-statement-${month}.csv` }).click()
    URL.revokeObjectURL(url)
  }
  return (
    <div>
      <DashHeader title={t('كشف الحساب الشهري', 'Monthly statement')} subtitle={t('كل إقامة انتهت في الشهر مع صافي مستحقك', 'Every stay that ended in the month, with your net')}
        action={<div className="flex gap-2 print:hidden"><input type="month" className="input !w-auto" value={month} onChange={(e) => setMonth(e.target.value)} />
          <button className="btn-ghost" onClick={download}><Download className="size-4" />Excel</button>
          <button className="btn-ghost" onClick={() => window.print()}>PDF</button></div>} />
      {loading || !data ? <PageLoader /> : (
        <>
          <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[[t('الليالي', 'Nights'), data.totals.nights], [t('الإجمالي', 'Gross'), money(data.totals.gross)], [t('العمولة', 'Commission'), money(data.totals.commission)], [t('صافي مستحقك', 'Your net'), money(data.totals.net)]].map(([l, v]) => (
              <div key={l} className="card p-5"><div className="text-sm text-ink/55">{l}</div><div className="mt-1 text-2xl font-bold">{v}</div></div>
            ))}
          </div>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-sand text-ink/55"><tr>{[t('الحجز', 'Booking'), t('الوحدة', 'Listing'), t('الضيف', 'Guest'), t('التاريخ', 'Dates'), t('الإجمالي', 'Gross'), t('العمولة', 'Commission'), t('الصافي', 'Net')].map((h) => <th key={h} className="p-3 text-start font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-black/5">
                {!data.lines.length && <tr><td colSpan={7} className="p-8 text-center text-ink/50">{t('لا توجد إقامات في هذا الشهر', 'No stays this month')}</td></tr>}
                {data.lines.map((l) => (
                  <tr key={l.code} className={l.status === 'Cancelled' ? 'text-ink/45' : ''}>
                    <td className="p-3" dir="ltr">{l.code}</td><td className="p-3">{l.property}</td><td className="p-3">{l.guest}</td>
                    <td className="p-3">{date(l.checkIn)} → {date(l.checkOut)}</td><td className="p-3">{money(l.gross)}</td><td className="p-3">{money(l.commission)}</td><td className="p-3 font-semibold">{money(l.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.payouts.length > 0 && <p className="mt-4 text-sm text-ink/60">{t(`تحويلات هذا الشهر: ${money(data.totals.paidOut)}`, `Paid out this month: ${money(data.totals.paidOut)}`)}</p>}
        </>
      )}
    </div>
  )
}
