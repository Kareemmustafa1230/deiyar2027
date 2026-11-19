import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CalendarSync, Copy, Download, KeyRound, Lightbulb, MessageSquareText, Plus, RefreshCw, ShieldCheck, Sparkles, Trash2, UserPlus } from 'lucide-react'
import { DashHeader } from '../../components/DashLayout'
import { Empty, Modal, PageLoader, Spinner } from '../../components/ui'
import Select from '../../components/Select'
import { api } from '../../lib/api'
import { useFetch, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'

const triggers = {
  BookingConfirmed: ['عند تأكيد الحجز', 'When a booking is confirmed'],
  DayBeforeCheckIn: ['قبل الوصول بيوم', 'Day before check-in'],
  CheckInDay: ['يوم الوصول', 'Check-in day'],
  CheckOutDay: ['يوم المغادرة', 'Check-out day'],
  AfterCheckOut: ['بعد المغادرة', 'After check-out'],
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
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <div><label className="label">{t('رمز القفل / الدخول', 'Door / lock code')}</label><input className="input" dir="ltr" value={v.accessCode || ''} onChange={set('accessCode')} /></div>
          <div><label className="label">{t('اسم شبكة الواي فاي', 'Wi-Fi name')}</label><input className="input" dir="ltr" value={v.wifiName || ''} onChange={set('wifiName')} /></div>
          <div><label className="label">{t('كلمة مرور الواي فاي', 'Wi-Fi password')}</label><input className="input" dir="ltr" value={v.wifiPassword || ''} onChange={set('wifiPassword')} /></div>
          <div className="md:col-span-3"><label className="label">{t('تعليمات الوصول', 'Directions & house notes')}</label><textarea className="input min-h-28" value={v.arrivalGuide || ''} onChange={set('arrivalGuide')} placeholder={t('مثال: المدخل من البوابة الشرقية، المواقف خلف المبنى…', 'e.g. Enter from the east gate, parking behind the building…')} /></div>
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

/* ---------------- Co-hosts ---------------- */
export function HostTeam() {
  const { data, loading, reload } = useFetch('/api/host/team')
  const { t, date } = useLang()
  const toast = useToast()
  const [phone, setPhone] = useState('')
  const errors = { not_registered: ['هذا الرقم غير مسجّل في ديار، اطلب منه إنشاء حساب أولًا', 'This number has no Diyar account yet'], already_member: ['موجود في فريقك', 'Already in your team'], self: ['هذا رقمك', 'That is your own number'], owner_only: ['صاحب الحساب فقط يدير الفريق', 'Only the owner manages the team'] }
  const add = async () => {
    try { await api.post('/api/host/team', { phone }); setPhone(''); toast(t('تمت الإضافة', 'Added')); reload() }
    catch (e) { toast(t(...(errors[e.code] || ['تعذّرت الإضافة', 'Could not add'])), 'error') }
  }
  if (loading) return <PageLoader />
  return (
    <div className="max-w-3xl">
      <DashHeader title={t('فريق الإدارة (مضيف مساعد)', 'Co-hosts')} subtitle={t('أضف من يساعدك في إدارة الحجوزات والتقويم والرسائل. لا يمكنهم تعديل حسابك البنكي أو الفريق.', 'Add people who help with bookings, calendar and messages. They cannot change your payouts or team.')} />
      <div className="card p-6">
        <div className="flex gap-2">
          <input className="input flex-1" dir="ltr" inputMode="numeric" placeholder="05xxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d]/g, '').slice(0, 10))} />
          <button className="btn-primary" disabled={phone.length < 9} onClick={add}><UserPlus className="size-4" />{t('إضافة', 'Add')}</button>
        </div>
        <div className="mt-5 divide-y divide-black/5">
          {!data?.length && <p className="py-6 text-center text-sm text-ink/50">{t('لا يوجد أعضاء بعد', 'No co-hosts yet')}</p>}
          {data?.map((m) => (
            <div key={m.memberId} className="flex items-center justify-between py-3">
              <div><div className="font-medium">{m.fullName}</div><div className="text-xs text-ink/50" dir="ltr">{m.phone} · {date(m.createdAt)}</div></div>
              <button className="btn-ghost btn-sm text-coral" onClick={async () => { await api.del(`/api/host/team/${m.memberId}`); reload() }}><Trash2 className="size-4" /></button>
            </div>
          ))}
        </div>
        <p className="mt-4 rounded-xl bg-sand p-3 text-xs text-ink/60">{t('يدخل المساعد من حسابه ← حسابي ← "الحسابات التي تديرها".', 'Co-hosts open it from their own account → Profile → "Hosts you help".')}</p>
      </div>
    </div>
  )
}

/* ---------------- Automatic messages ---------------- */
export function HostTemplates() {
  const { data, loading, reload } = useFetch('/api/host/templates')
  const { data: props } = useFetch('/api/host/properties')
  const { t } = useLang()
  const toast = useToast()
  const [edit, setEdit] = useState(null)
  const save = async () => {
    try {
      const body = { ...edit, propertyId: edit.propertyId || null }
      if (edit.id) await api.put(`/api/host/templates/${edit.id}`, body); else await api.post('/api/host/templates', body)
      setEdit(null); reload(); toast(t('تم الحفظ', 'Saved'))
    } catch { toast(t('اكتب نص الرسالة', 'Write the message'), 'error') }
  }
  const presets = [
    ['BookingConfirmed', t('أهلًا {guest}! تم تأكيد حجزك في {property}. موعد الدخول {checkin}. نتشرف بك 🌿', 'Hi {guest}! Your stay at {property} is confirmed. Check-in {checkin}.')],
    ['DayBeforeCheckIn', t('نذكّرك أن وصولك غدًا ({checkin}). ستجد رمز الدخول في "دليل الوصول" داخل حجزك.', 'Reminder: you arrive tomorrow ({checkin}). Your door code is in the arrival guide.')],
    ['CheckOutDay', t('نتمنى أنك استمتعت! موعد المغادرة {checkout}. فضلًا اترك المفتاح في مكانه.', 'Hope you enjoyed it! Check-out is {checkout}.')],
  ]
  if (loading) return <PageLoader />
  return (
    <div className="max-w-4xl">
      <DashHeader title={t('الرسائل التلقائية', 'Automatic messages')} subtitle={t('تُرسل للضيف في المحادثة تلقائيًا في الوقت المناسب', 'Sent to guests in chat at the right moment')}
        action={<button className="btn-primary" onClick={() => setEdit({ name: '', trigger: 'BookingConfirmed', body: '', propertyId: '', isActive: true })}><Plus className="size-4" />{t('رسالة جديدة', 'New message')}</button>} />
      {!data?.length ? (
        <Empty icon="message-square-text" title={t('لا توجد رسائل تلقائية', 'No automatic messages')} text={t('ابدأ بقالب جاهز:', 'Start from a preset:')}
          action={<div className="flex flex-wrap justify-center gap-2">{presets.map(([k, body]) => <button key={k} className="btn-ghost btn-sm" onClick={() => setEdit({ name: t(...triggers[k]), trigger: k, body, propertyId: '', isActive: true })}>{t(...triggers[k])}</button>)}</div>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.map((x) => (
            <button key={x.id} className="card p-5 text-start hover:shadow-float" onClick={() => setEdit({ ...x, propertyId: x.propertyId || '' })}>
              <div className="flex items-center justify-between"><span className="font-semibold">{x.name}</span><span className={`text-xs ${x.isActive ? 'text-mint' : 'text-ink/40'}`}>{x.isActive ? t('مفعّلة', 'On') : t('موقوفة', 'Off')}</span></div>
              <div className="mt-1 flex items-center gap-1 text-xs text-brand-700"><MessageSquareText className="size-3.5" />{t(...triggers[x.trigger])}</div>
              <p className="mt-2 line-clamp-3 text-sm text-ink/65">{x.body}</p>
            </button>
          ))}
        </div>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={t('رسالة تلقائية', 'Automatic message')}>
        {edit && (
          <div className="space-y-3">
            <div><label className="label">{t('الاسم', 'Name')}</label><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></div>
            <div><label className="label">{t('متى تُرسل', 'When')}</label>
              <Select className="input" value={edit.trigger} onChange={(e) => setEdit({ ...edit, trigger: e.target.value })}>{Object.entries(triggers).map(([k, l]) => <option key={k} value={k}>{t(...l)}</option>)}</Select></div>
            <div><label className="label">{t('الوحدة', 'Listing')}</label>
              <Select className="input" value={edit.propertyId} onChange={(e) => setEdit({ ...edit, propertyId: e.target.value })}><option value="">{t('كل وحداتي', 'All my listings')}</option>{props?.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</Select></div>
            <div><label className="label">{t('النص', 'Message')}</label><textarea className="input min-h-32" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
              <p className="mt-1 text-xs text-ink/50">{t('متغيرات: {guest} {property} {checkin} {checkout} {code}', 'Placeholders: {guest} {property} {checkin} {checkout} {code}')}</p></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={edit.isActive} onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })} />{t('مفعّلة', 'Active')}</label>
            <div className="flex gap-2">
              <button className="btn-primary flex-1" onClick={save}>{t('حفظ', 'Save')}</button>
              {edit.id && <button className="btn-danger" onClick={async () => { await api.del(`/api/host/templates/${edit.id}`); setEdit(null); reload() }}><Trash2 className="size-4" /></button>}
            </div>
          </div>
        )}
      </Modal>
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
