import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, CheckCheck, ChevronDown, Flame, KeyRound, MessageCircle, Phone, Search, ShieldAlert, SlidersHorizontal, X, XCircle } from 'lucide-react'
import { Empty, Img, PageLoader, Stars } from '../../components/ui'
import Select from '../../components/Select'
import { CancelDialog, cancelledBy, errorText } from '../../components/kit'
import { api, qs } from '../../lib/api'
import { useFetch, usePagedFetch, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'

const PAGE_SIZE = 20
const STATUS = {
  Confirmed: ['مؤكد', 'Confirmed', 'bg-emerald-500 text-white', 'bg-emerald-50 text-emerald-700'],
  PendingPayment: ['جاري السداد', 'Awaiting payment', 'bg-slate-400 text-white', 'bg-slate-100 text-slate-700'],
  CheckedIn: ['مقيم الآن', 'Staying now', 'bg-brand-600 text-white', 'bg-brand-50 text-brand-700'],
  Cancelled: ['ملغي', 'Cancelled', 'bg-coral text-white', 'bg-coral/10 text-coral'],
  Refunded: ['ملغي مسترجع', 'Cancelled, refunded', 'bg-coral text-white', 'bg-coral/10 text-coral'],
  Completed: ['منتهي', 'Completed', 'bg-amber-400 text-ink', 'bg-amber-50 text-amber-700'],
}
const PAYMENT = { Card: ['بطاقة / مدى', 'Card / mada'], ApplePay: ['Apple Pay', 'Apple Pay'], Tamara: ['تمارا', 'Tamara'], Tabby: ['تابي', 'Tabby'], BankTransfer: ['تحويل بنكي', 'Bank transfer'] }

const statusKey = (b) => (b.status === 'Cancelled' && b.refund > 0 ? 'Refunded' : b.status)
const saudiDay = (value) => new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' })
const maskPhone = (phone) => (phone ? `${phone.slice(0, 2)}******${phone.slice(-2)}` : '')

function Row({ label, value, strong }) {
  return <div className={`flex items-baseline justify-between gap-4 py-2 ${strong ? 'mt-1 border-t border-black/10 pt-3 text-base font-bold' : 'text-sm'}`}><span>{label}</span><span className={`text-end ${strong ? '' : 'text-ink/60'}`}>{value}</span></div>
}

function Panel({ title, children }) {
  return <section className="rounded-2xl border border-black/10 p-5"><h3 className="mb-2 text-lg font-bold">{title}</h3>{children}</section>
}

function BookingDetails({ booking: b, onAction, onCancel }) {
  const { t, money, date, num, nightsText } = useLang()
  const toast = useToast()
  const [rate, setRate] = useState({ score: 5, comment: '' })
  // The host's earlier rating of this guest: shown in the form and editable for a while after posting.
  const [rated, setRated] = useState(null)
  useEffect(() => {
    if (!['Completed', 'CheckedIn'].includes(b.status)) return
    api.get(`/api/host/bookings/${b.id}/guest-rating`).then((r) => { if (r) { setRated(r); setRate({ score: r.score, comment: r.comment || '' }) } }).catch(() => {})
  }, [b.id, b.status])
  const key = statusKey(b)
  // Handover and damage claims only make sense once the check-in date has arrived.
  const [today] = useState(() => saudiDay(Date.now()))
  const started = String(b.checkIn) <= today
  const paid = b.status === 'PendingPayment' ? 0 : b.total
  const net = b.subtotal - (b.hostCommission || 0)
  const reachable = ['Confirmed', 'CheckedIn'].includes(b.status)
  const saveRating = async () => {
    try {
      const r = await api.post(`/api/host/bookings/${b.id}/rate-guest`, rate)
      toast(r?.updated ? t('تم تعديل التقييم', 'Rating updated') : t('تم حفظ التقييم', 'Rating saved'))
      setRated((x) => x || { canEdit: true })
    } catch (e) { toast(errorText(e, t), 'error') }
  }
  return (
    <div className="border-t border-black/5 p-4 md:p-6">
      <div className={`rounded-xl px-4 py-2.5 text-center text-sm font-bold ${STATUS[key][3]}`}>{t(`حجز ${b.code} ${STATUS[key][0]}`, `Booking ${b.code}: ${STATUS[key][1]}`)}</div>
      <div className="mt-5 grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <section className="rounded-2xl border border-black/10 p-5">
            <div className="flex items-center gap-3">
              <Img src={b.guest?.avatarUrl} className="size-14 shrink-0 rounded-full object-cover" />
              <div className="min-w-0"><div className="truncate text-lg font-bold">{b.guest?.fullName}</div>{reachable && b.guest?.phone && <div className="text-xs text-ink/55" dir="ltr" style={{ textAlign: 'start' }}>{maskPhone(b.guest.phone)}</div>}</div>
            </div>
            <div className={`mt-4 grid gap-3 ${reachable ? 'grid-cols-2' : ''}`}>
              <Link to={`/host/inbox?with=${b.guest?.id}`} className="flex items-center justify-center gap-2 rounded-xl bg-brand-50 py-3 font-semibold text-brand-800 transition hover:bg-brand-100"><MessageCircle className="size-4" />{t('إرسال رسالة', 'Message')}</Link>
              {reachable && b.guest?.phone && <a href={`tel:${b.guest.phone}`} className="flex items-center justify-center gap-2 rounded-xl bg-brand-50 py-3 font-semibold text-brand-800 transition hover:bg-brand-100"><Phone className="size-4" />{t('اتصال', 'Call')}</a>}
            </div>
          </section>
          <Panel title={t('بيانات الحجز', 'Booking details')}>
            <Row label={t('المكان', 'Place')} value={b.property.title} />
            <Row label={t('تاريخ الدخول', 'Check-in')} value={`${date(b.checkIn, { day: 'numeric', month: 'long', year: 'numeric' })} · ${b.property.checkInTime}`} />
            <Row label={t('تاريخ المغادرة', 'Check-out')} value={`${date(b.checkOut, { day: 'numeric', month: 'long', year: 'numeric' })} · ${b.property.checkOutTime}`} />
            <Row label={t('عدد الليالي', 'Nights')} value={num(b.nights)} />
            <Row label={t('عدد الضيوف', 'Guests')} value={num(b.guests)} />
          </Panel>
          {b.notes && <div className="rounded-2xl bg-gold/10 p-4 text-sm leading-6"><b>{t('ملاحظات الضيف:', 'Guest notes:')}</b> {b.notes}</div>}
        </div>
        <div className="space-y-4">
          <Panel title={t('بيانات الدفع', 'Payment details')}>
            <Row label={t('طريقة الدفع', 'Payment method')} value={t(...(PAYMENT[b.paymentMethod] || [b.paymentMethod, b.paymentMethod]))} />
            <Row label={t('المدفوع', 'Paid')} value={money(paid)} />
            <Row label={t('المتبقي تحصيله من الضيف', 'Left to collect')} value={money(b.total - paid)} />
            {b.refund > 0 && <Row label={t('المبلغ المسترجع', 'Refunded')} value={money(b.refund)} />}
            <Row strong label={t('المجموع', 'Total')} value={money(b.total)} />
          </Panel>
          <Panel title={t('ملخص الحجز', 'Booking summary')}>
            <Row label={`${nightsText(b.nights)} × ${money(b.nightPrice)}`} value={money(b.subtotal)} />
            {b.serviceFee > 0 && <Row label={t('رسوم الخدمة', 'Service fee')} value={money(b.serviceFee)} />}
            {b.vat > 0 && <Row label={t('ضريبة القيمة المضافة', 'VAT')} value={money(b.vat)} />}
            {b.deposit > 0 && <Row label={t('التأمين', 'Deposit')} value={money(b.deposit)} />}
            {b.extraFees > 0 && <Row label={t('رسوم إضافية', 'Extra fees')} value={money(b.extraFees)} />}
            <Row strong label={t('المجموع', 'Total')} value={money(b.total)} />
            {b.hostCommission > 0 && <Row label={t('عمولة المنصة', 'Platform commission')} value={`-${money(b.hostCommission)}`} />}
            <Row strong label={t('صافي مستحقك', 'Your net earning')} value={money(net)} />
          </Panel>
        </div>
      </div>
      {b.status === 'Cancelled' && b.cancelledBy && (
        <div className="mt-4 rounded-2xl bg-coral/5 p-4 text-sm leading-6">
          {t('تم الإلغاء بواسطة:', 'Cancelled by:')} <b>{t(...cancelledBy[b.cancelledBy])}</b> {b.cancellationReason && `— ${b.cancellationReason}`}
          {b.cancellationPenalty > 0 && b.cancelledBy === 'Host' && <div className="text-coral">{t('غرامة الإلغاء عليك:', 'Penalty:')} {money(b.cancellationPenalty)}</div>}
          {b.cancellationRuleApplied && <div className="text-ink/55">{b.cancellationRuleApplied}</div>}
        </div>
      )}
      {['Completed', 'CheckedIn'].includes(b.status) && (
        <div className="mt-4 rounded-2xl border border-black/10 p-4">
          <div className="mb-2 font-semibold">{rated ? t('تقييمك للضيف', 'Your rating of the guest') : t('قيّم الضيف', 'Rate the guest')}</div>
          {rated && !rated.canEdit ? (
            <>
              <Stars value={rate.score} size="size-6" />
              {rate.comment && <p className="mt-2 text-sm text-ink/70">{rate.comment}</p>}
              <p className="mt-2 text-xs text-ink/50">{t('انتهت مدة تعديل التقييم.', 'This rating can no longer be changed.')}</p>
            </>
          ) : (
            <>
              <Stars value={rate.score} onChange={(score) => setRate({ ...rate, score })} size="size-6" />
              <input className="input mt-2" placeholder={t('تعليق (اختياري)', 'Comment (optional)')} aria-label={t('تعليق على الضيف', 'Comment about the guest')} value={rate.comment} onChange={(e) => setRate({ ...rate, comment: e.target.value })} />
              <button type="button" className="btn-soft btn-sm mt-2" onClick={saveRating}>{rated ? t('حفظ التعديل', 'Save changes') : t('احفظ التقييم', 'Save rating')}</button>
              {rated?.editableUntil && <span className="ms-2 text-xs text-ink/50">{t('يمكنك التعديل حتى', 'Editable until')} {date(rated.editableUntil, { day: 'numeric', month: 'long' })}</span>}
            </>
          )}
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {b.status === 'Confirmed' && started && <button type="button" className="btn-primary" onClick={() => onAction(b, 'checkin')}><KeyRound className="size-4" />{t('أكّد تسليم الوحدة', 'Confirm handover')}</button>}
        {b.status === 'CheckedIn' && <button type="button" className="btn-primary" onClick={() => onAction(b, 'complete')}><CheckCheck className="size-4" />{t('أنهِ الإقامة', 'Complete stay')}</button>}
        {(['CheckedIn', 'Completed'].includes(b.status) || (b.status === 'Confirmed' && started)) && <Link to={`/host/claims?booking=${b.id}`} className="btn-ghost"><ShieldAlert className="size-4" />{t('طلب تعويض عن أضرار', 'Claim for damage')}</Link>}
        <Link to={`/support?booking=${b.id}`} className="btn-ghost">{t('هل تحتاج إلى مساعدة؟', 'Get help')}</Link>
        {b.status === 'Confirmed' && <button type="button" className="btn-danger ms-auto" onClick={() => onCancel(b)}><XCircle className="size-4" />{t('إلغاء الحجز', 'Cancel booking')}</button>}
      </div>
    </div>
  )
}

function BookingRow({ booking: b, first, open, onToggle, onAction, onCancel }) {
  const { t, money, date, nightsText } = useLang()
  const key = statusKey(b)
  const day = (value) => date(value, { weekday: 'long', day: 'numeric', month: 'long' })
  return (
    <div>
      {first && <div className="ms-6 inline-flex items-center gap-1.5 rounded-t-xl border border-b-0 border-coral/50 bg-coral/5 px-4 py-2 text-xs font-bold text-coral"><Flame className="size-4" />{t('أول حجز لهذا الضيف لديك', 'First booking with you')}</div>}
      <article className="overflow-hidden rounded-2xl bg-white shadow-sm">
        <div className="flex items-stretch">
          <span className={`flex w-8 shrink-0 items-center justify-center text-xs font-bold [writing-mode:vertical-rl] ${STATUS[key][2]}`}>{t(STATUS[key][0], STATUS[key][1])}</span>
          <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-4 p-4 text-start transition hover:bg-black/[.015] md:p-5">
            <Img src={b.property.image} alt="" className="hidden size-24 shrink-0 rounded-2xl object-cover sm:block" />
            <span className="min-w-0 flex-1 space-y-2">
              <span className="block truncate font-semibold"><b dir="ltr">#{b.code}</b> - {b.guest?.fullName}</span>
              <span className="block truncate text-sm text-ink/60">{b.property.title}</span>
              <span className="block text-sm leading-6 text-ink/60">{t(`من ${day(b.checkIn)} إلى ${day(b.checkOut)} (${nightsText(b.nights)})`, `${day(b.checkIn)} to ${day(b.checkOut)} (${nightsText(b.nights)})`)}</span>
            </span>
            <span className="shrink-0 text-end"><b className="block text-lg text-brand-700 md:text-xl">{money(b.total)}</b><span className="mt-1 block text-xs text-ink/50">{t('ديار', 'Diyar')}</span></span>
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-black/10 text-white"><ChevronDown className={`size-5 transition ${open ? 'rotate-180' : ''}`} /></span>
          </button>
        </div>
        {open && <BookingDetails booking={b} onAction={onAction} onCancel={onCancel} />}
      </article>
    </div>
  )
}

function Filters({ filters, setFilters, units, onClear }) {
  const { t } = useLang()
  const update = (patch) => setFilters({ ...filters, ...patch })
  const toggle = (key) => update({ statuses: filters.statuses.includes(key) ? filters.statuses.filter((x) => x !== key) : [...filters.statuses, key] })
  return (
    <div className="divide-y divide-black/10">
      <section className="pb-5">
        <h2 className="mb-3 font-bold">{t('تحديد فترة', 'Date range')}</h2>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-ink/55">{t('بداية الفترة', 'From')}<input type="date" className="input mt-1 !px-2 !py-2 text-sm" value={filters.from} max={filters.to || undefined} onChange={(e) => update({ from: e.target.value })} /></label>
          <label className="text-xs text-ink/55">{t('نهاية الفترة', 'To')}<input type="date" className="input mt-1 !px-2 !py-2 text-sm" value={filters.to} min={filters.from || undefined} onChange={(e) => update({ to: e.target.value })} /></label>
        </div>
      </section>
      <section className="py-5">
        <h2 className="mb-3 font-bold">{t('البحث', 'Search')}</h2>
        <div className="relative"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink/40" /><input className="input !py-2.5 ps-10 text-sm" placeholder={t('ابحث باسم الضيف أو رقم الحجز', 'Guest name or booking code')} aria-label={t('ابحث باسم الضيف أو رقم الحجز', 'Guest name or booking code')} value={filters.q} onChange={(e) => update({ q: e.target.value })} /></div>
      </section>
      <section className="py-5">
        <h2 className="mb-3 font-bold">{t('حالة الحجز', 'Booking status')}</h2>
        <div className="space-y-3">
          {Object.entries(STATUS).map(([key, value]) => <label key={key} className="flex cursor-pointer items-center justify-between gap-3 text-sm"><span>{t(value[0], value[1])}</span><input type="checkbox" className="size-5 accent-brand-600" checked={filters.statuses.includes(key)} onChange={() => toggle(key)} /></label>)}
        </div>
      </section>
      <section className="py-5">
        <h2 className="mb-3 font-bold">{t('المكان', 'Place')}</h2>
        <Select className="input !py-2.5 text-sm" value={filters.unit} onChange={(e) => update({ unit: e.target.value })}>
          <option value="">{t('كل الأماكن', 'All places')}</option>
          {units.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
        </Select>
      </section>
      <div className="pt-5"><button type="button" onClick={onClear} className="inline-flex items-center gap-2 rounded-xl border border-brand-600 px-5 py-2.5 text-sm font-semibold text-brand-700 transition hover:bg-brand-50"><X className="size-4" />{t('مسح', 'Clear')}</button></div>
    </div>
  )
}

const NO_FILTERS = { from: '', to: '', q: '', statuses: [], unit: '' }

/** The owner's bookings, grouped by day, with filters and full details inside each booking. */
export function HostBookings() {
  const { t, date, num } = useLang()
  const toast = useToast()
  const units = useFetch('/api/host/properties')
  const summary = useFetch('/api/host/bookings/summary')
  const [view, setView] = useState('latest')
  const [filters, setFilters] = useState(NO_FILTERS)
  const [openId, setOpenId] = useState(null)
  const [cancelling, setCancelling] = useState(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [q, setQ] = useState('')
  const today = saudiDay(new Date())

  // Typing in the search box waits a moment before asking the server.
  useEffect(() => { const id = setTimeout(() => setQ(filters.q.trim()), 350); return () => clearTimeout(id) }, [filters.q])

  // Bookings come from the server one page at a time; filters and sorting run there too.
  const pages = usePagedFetch(`/api/host/bookings${qs({ view, q, statuses: filters.statuses, from: filters.from, to: filters.to, propertyId: filters.unit })}`, PAGE_SIZE)
  const reload = () => { pages.reload(); summary.reload() }

  const list = pages.items
  const isFirst = (b) => !!b.firstStay && b.status !== 'Cancelled'
  const newGuests = summary.data?.newGuests || 0
  const remaining = pages.remaining

  const groups = []
  for (const b of list) {
    const day = view === 'latest' ? saudiDay(b.createdAt) : b.checkIn
    if (groups.at(-1)?.day !== day) groups.push({ day, items: [] })
    groups.at(-1).items.push(b)
  }
  const changeFilters = (next) => setFilters(next)
  const changeView = (next) => { setView(next); setOpenId(null) }
  const act = async (b, action) => {
    try {
      await api.post(`/api/host/bookings/${b.id}/${action}`)
      toast(action === 'checkin' ? t('تم تأكيد تسليم الوحدة', 'Handover confirmed') : t('انتهت الإقامة', 'Stay completed'))
      reload()
    } catch (e) { toast(errorText(e, t), 'error') }
  }
  const activeFilters = filters.statuses.length + [filters.from, filters.to, filters.q, filters.unit].filter(Boolean).length
  const views = [['latest', t('آخر الحجوزات', 'Latest bookings')], ['arrivals', t('الضيوف القادمون', 'Upcoming guests')]]

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="rounded-2xl bg-white p-5 shadow-sm max-lg:hidden lg:sticky lg:top-20"><Filters filters={filters} setFilters={changeFilters} units={units.data || []} onClear={() => changeFilters(NO_FILTERS)} /></aside>
      <div className="min-w-0">
        <div className="mb-5 flex flex-wrap items-center justify-center gap-3">
          <span className="text-sm font-bold">{t('الترتيب بـ', 'Sort by')}</span>
          <div className="flex rounded-xl bg-white p-1 shadow-sm" role="group" aria-label={t('طريقة عرض الحجوزات', 'Booking view')}>
            {views.map(([key, label]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => changeView(key)} className={`rounded-lg px-5 py-2.5 text-sm font-bold transition ${view === key ? 'bg-brand-700 text-white' : 'text-ink/70 hover:text-ink'}`}>{label}</button>)}
          </div>
          <button type="button" onClick={() => setFiltersOpen(true)} className="flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold shadow-sm lg:hidden"><SlidersHorizontal className="size-4" />{t('الفلاتر', 'Filters')}{activeFilters > 0 && <span className="grid size-5 place-items-center rounded-full bg-brand-700 text-[11px] text-white">{num(activeFilters)}</span>}</button>
        </div>
        {newGuests > 0 && (
          <div className="mb-5 flex items-center justify-between gap-4 rounded-2xl border border-coral/60 bg-coral/5 p-4">
            <div><h2 className="font-bold">{t('رحّب بضيوفك الجدد', 'Welcome your new guests')}</h2><p className="mt-1 text-sm text-ink/65">{t(`لديك ${num(newGuests)} ضيوف جدد قادمون`, `You have ${newGuests} new guests coming`)}</p></div>
            <Flame className="size-10 shrink-0 fill-coral/30 text-coral" />
          </div>
        )}
        {pages.loading && list.length === 0 ? <PageLoader /> : pages.error && list.length === 0 ? (
          <Empty icon="wifi-off" title={t('تعذر تحميل الحجوزات', 'Could not load bookings')} text={<button type="button" className="font-semibold text-brand-700" onClick={pages.reload}>{t('أعد المحاولة', 'Try again')}</button>} />
        ) : list.length === 0 ? (
          <Empty icon="calendar-x" title={t('لا توجد حجوزات هنا', 'No bookings here')} text={activeFilters ? t('جرّب تغيير الفلاتر', 'Try changing the filters') : t('ستظهر الحجوزات هنا فور وصولها', 'New bookings show up here')} />
        ) : (
          <div className="space-y-5">
            {groups.map((group) => (
              <section key={group.day} className="space-y-4">
                <h2 className="flex items-center gap-4 text-sm text-ink/55"><span className="h-px flex-1 bg-black/10" />{group.day === today ? t('اليوم', 'Today') : date(group.day, { day: 'numeric', month: 'long', year: 'numeric' })}<span className="h-px flex-1 bg-black/10" /></h2>
                {group.items.map((b) => <BookingRow key={b.id} booking={b} first={isFirst(b)} open={openId === b.id} onToggle={() => setOpenId(openId === b.id ? null : b.id)} onAction={act} onCancel={setCancelling} />)}
              </section>
            ))}
            {remaining > 0 && <button type="button" disabled={pages.loading} onClick={pages.more} className="mx-auto flex items-center gap-2 rounded-xl bg-white px-6 py-3 font-semibold shadow-sm hover:shadow-md disabled:opacity-60"><CalendarDays className="size-4" />{pages.loading ? t('جارٍ التحميل…', 'Loading…') : t(`عرض المزيد (${num(remaining)})`, `Show more (${remaining})`)}</button>}
            {pages.error && list.length > 0 && <p className="text-center text-sm text-coral">{t('تعذر تحميل المزيد، ', 'Could not load more, ')}<button type="button" className="font-semibold underline" onClick={pages.more}>{t('أعد المحاولة', 'try again')}</button></p>}
          </div>
        )}
      </div>
      {filtersOpen && (
        <div className="fixed inset-0 z-[1500] bg-black/45 lg:hidden" onMouseDown={(e) => e.target === e.currentTarget && setFiltersOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label={t('فلاتر الحجوزات', 'Booking filters')} className="absolute inset-x-0 bottom-0 max-h-[90dvh] overflow-y-auto rounded-t-3xl bg-white p-5">
            <div className="mb-3 flex items-center justify-between"><b className="text-lg">{t('الفلاتر', 'Filters')}</b><button type="button" onClick={() => setFiltersOpen(false)} className="grid size-10 place-items-center rounded-full bg-black/5" aria-label={t('إغلاق', 'Close')}><X className="size-5" /></button></div>
            <Filters filters={filters} setFilters={changeFilters} units={units.data || []} onClear={() => changeFilters(NO_FILTERS)} />
          </div>
        </div>
      )}
      <CancelDialog open={!!cancelling} booking={cancelling} url={cancelling && `/api/host/bookings/${cancelling.id}/cancel`} reasonRequired
        onClose={() => setCancelling(null)} onDone={() => { toast(t('تم إلغاء الحجز', 'Booking cancelled')); setCancelling(null); reload() }} />
    </div>
  )
}
