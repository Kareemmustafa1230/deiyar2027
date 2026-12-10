import { useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { CalendarClock, CalendarPlus, Camera, FileText, Headphones, ImagePlus, KeyRound, MessageSquare, Phone, Receipt, Star, X, XCircle } from 'lucide-react'
import PropertyCard from '../components/PropertyCard'
import DateRange from '../components/DateRange'
import { Counter, Empty, Img, Modal, PageLoader, Spinner, StatusBadge, Tabs } from '../components/ui'
import { CancelDialog, StatusPill, cancelledBy, verificationStatus } from '../components/kit'
import { api } from '../lib/api'
import { useAuth, useFetch, usePagedFetch, useToast } from '../lib/store'
import { useLang } from '../lib/i18n'
import { AccountExtras, ArrivalGuide, ContentPage, FaqPage } from './Growth'
import { hijri } from '../lib/hijri'

const Page = ({ title, subtitle, children, action }) => (
  <div className="mx-auto max-w-6xl px-4 py-8 md:px-6">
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

function ReviewForm({ booking, onDone }) {
  const { t } = useLang()
  const toast = useToast()
  const [r, setR] = useState({ overall: 5, accuracy: 5, cleanliness: 5, facilities: 5, hostScore: 5, comment: '' })
  const [photos, setPhotos] = useState([])
  const [uploading, setUploading] = useState(false)
  const keys = [['overall', t('التقييم العام', 'Overall')], ['accuracy', t('مصداقية المعلومات', 'Accuracy')], ['cleanliness', t('النظافة', 'Cleanliness')], ['facilities', t('المرافق', 'Facilities')], ['hostScore', t('المضيف', 'Host')]]
  return (
    <div className="space-y-4">
      {keys.map(([k, l]) => (
        <div key={k} className="flex items-center justify-between">
          <span>{l}</span>
          <div className="flex gap-1" dir="ltr">
            {Array.from({ length: 5 }, (_, i) => (
              <button key={i} onClick={() => setR({ ...r, [k]: i + 1 })}><Star className={`size-6 ${i < r[k] ? 'fill-gold text-gold' : 'text-black/15'}`} /></button>
            ))}
          </div>
        </div>
      ))}
      <textarea className="input min-h-24" placeholder={t('أخبرنا كيف كانت تجربتك…', 'Share your experience…')} value={r.comment} onChange={(e) => setR({ ...r, comment: e.target.value })} />
      <div className="flex flex-wrap gap-2">
        {photos.map((u) => (
          <div key={u} className="relative"><Img src={u} className="size-16 rounded-xl" /><button className="absolute -end-1 -top-1 rounded-full bg-ink p-0.5 text-white" onClick={() => setPhotos(photos.filter((x) => x !== u))}><X className="size-3" /></button></div>
        ))}
        {photos.length < 6 && (
          <label className="grid size-16 cursor-pointer place-items-center rounded-xl border-2 border-dashed border-black/10 text-ink/40 hover:border-brand-400">
            {uploading ? <Spinner /> : <ImagePlus className="size-5" />}
            <input type="file" accept="image/*" multiple className="hidden" onChange={async (e) => { setUploading(true); try { const urls = await api.upload([...e.target.files].slice(0, 6 - photos.length)); setPhotos([...photos, ...urls]) } finally { setUploading(false) } }} />
          </label>
        )}
        <span className="self-center text-xs text-ink/45">{t('أضف صورًا من إقامتك (اختياري)', 'Add photos from your stay (optional)')}</span>
      </div>
      <button className="btn-primary w-full" onClick={async () => {
        // UI uses 5 stars; the platform stores scores out of 10.
        const x = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? v * 2 : v]))
        try { await api.post(`/api/bookings/${booking.id}/review`, { ...x, photos }); toast(t('شكراً على تقييمك 🌟', 'Thanks for your review 🌟')); onDone() }
        catch (e) { toast(e.code === 'already_reviewed' ? t('لقد قيّمت هذا الحجز من قبل', 'Already reviewed') : t('لم يتم الإرسال، حاول مرة أخرى', 'Failed'), 'error') }
      }}>{t('أرسل تقييمك', 'Submit review')}</button>
    </div>
  )
}

// Saudi calendar date (UTC+3) as yyyy-MM-dd, to compare with booking dates.
const saudiToday = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10)
// Dates can't change once the stay has started (cancelling stays possible on check-in day).
const started = (b) => String(b.checkIn) <= saudiToday()
const payMethodNames = { Card: ['بطاقة ائتمانية / مدى', 'Card / mada'], ApplePay: ['Apple Pay', 'Apple Pay'], Tamara: ['تمارا', 'Tamara'], Tabby: ['تابي', 'Tabby'] }

const BOOKING_TABS = { active: 'upcoming', past: 'past', cancelled: 'cancelled' }

export function Bookings() {
  const { t, n, num, money, date, nightsText, lang } = useLang()
  const toast = useToast()
  const [tab, setTab] = useState('active')
  // Each tab asks the server for its own bookings, 20 at a time (upcoming soonest first, the others newest first).
  const pages = usePagedFetch(`/api/bookings?status=${BOOKING_TABS[tab]}`)
  const { reload } = pages
  const list = pages.items
  const [sel, setSel] = useState(null)
  const [action, setAction] = useState(null)
  const [range, setRange] = useState({})
  const [extend, setExtend] = useState(1)
  const [busy, setBusy] = useState(false)

  const run = async (fn, okMsg) => {
    setBusy(true)
    try { await fn(); toast(okMsg); setAction(null); setSel(null); reload() }
    catch (e) {
      const msg = {
        not_available: ['هذه التواريخ غير متاحة', 'Dates unavailable'],
        change_needs_support: ['تعديل الحجز يتم عن طريق الدعم حاليًا', 'Please contact support to change this booking'],
        stay_started: ['الإقامة بدأت بالفعل، تواصل مع الدعم لأي تعديل', 'The stay has started, contact support for changes'],
        cancellation_not_allowed: ['سياسة الإلغاء لهذه الوحدة صارمة: لا يمكن تغيير موعد الحجز', 'This unit has a strict policy: dates can’t be changed'],
        invalid_dates: ['اختر تواريخ صحيحة في المستقبل', 'Pick valid future dates'],
      }[e.code] || ['لم تكتمل العملية، حاول مرة أخرى', 'Action failed']
      toast(t(...msg), 'error')
    }
    finally { setBusy(false) }
  }

  return (
    <Page title={t('حجوزاتي', 'My bookings')} subtitle={t('كل حجوزاتك الحالية والسابقة', 'Manage your current and past stays')}>
      <Tabs value={tab} onChange={setTab} tabs={[['active', t('الحالية والقادمة', 'Upcoming')], ['past', t('السابقة', 'Past')], ['cancelled', t('الملغاة', 'Cancelled')]]} />
      {pages.loading && list.length === 0 ? <PageLoader /> : (
      <div className="mt-6 grid gap-5 md:grid-cols-2">
        {list.length === 0 && pages.error && <div className="md:col-span-2"><Empty icon="wifi-off" title={t('تعذر تحميل الحجوزات', 'Could not load bookings')} action={<button type="button" className="btn-primary" onClick={reload}>{t('أعد المحاولة', 'Try again')}</button>} /></div>}
        {list.length === 0 && !pages.error && <div className="md:col-span-2"><Empty icon="calendar-x" title={t('لا توجد حجوزات هنا', 'Nothing here yet')} action={<Link to="/search" className="btn-primary">{t('ابدأ الاستكشاف', 'Start exploring')}</Link>} /></div>}
        {list.map((b, i) => (
          <motion.button key={b.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: (i % 20) * 0.04 }}
            onClick={() => setSel(b)} className="card flex gap-4 overflow-hidden p-3 text-start transition hover:shadow-float">
            <Img src={b.property.image} className="h-32 w-32 shrink-0 rounded-2xl" />
            <div className="min-w-0 flex-1 py-1">
              <div className="flex items-start justify-between gap-2">
                <div className="line-clamp-1 font-semibold">{b.property.title}</div>
                <StatusBadge status={b.status} />
              </div>
              <div className="mt-1 text-sm text-ink/55">{n(b.property.city)} · #{b.code}</div>
              <div className="mt-2 text-sm">{date(b.checkIn)} → {date(b.checkOut)} <span className="text-ink/50">({nightsText(b.nights)})</span></div>
              <div className="mt-1 font-semibold">{money(b.total)}</div>
            </div>
          </motion.button>
        ))}
        {pages.remaining > 0 && (
          <button type="button" disabled={pages.loading} onClick={pages.more} className="btn-soft mx-auto md:col-span-2">
            {pages.loading ? t('جارٍ التحميل…', 'Loading…') : t(`عرض المزيد (${num(pages.remaining)})`, `Show more (${pages.remaining})`)}
          </button>
        )}
        {pages.error && list.length > 0 && <p className="text-center text-sm text-coral md:col-span-2">{t('تعذر تحميل المزيد، ', 'Could not load more, ')}<button type="button" className="font-semibold underline" onClick={pages.more}>{t('أعد المحاولة', 'try again')}</button></p>}
      </div>
      )}

      <Modal open={!!sel} onClose={() => setSel(null)} title={sel && `${t('حجز', 'Booking')} #${sel.code}`}>
        {sel && (
          <div>
            <div className="flex gap-4">
              <Img src={sel.property.image} className="size-20 rounded-2xl" />
              <div>
                <Link to={`/property/${sel.property.id}`} className="font-semibold hover:text-brand-700">{sel.property.title}</Link>
                <div className="text-sm text-ink/60">{sel.property.address}</div>
                <div className="mt-1"><StatusBadge status={sel.status} /></div>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-2xl bg-sand p-3"><div className="text-ink/50">{t('الدخول', 'Check-in')}</div><b>{date(sel.checkIn)}</b> · {sel.property.checkInTime}<div className="text-xs text-ink/45">{hijri(sel.checkIn, lang)}</div></div>
              <div className="rounded-2xl bg-sand p-3"><div className="text-ink/50">{t('الخروج', 'Check-out')}</div><b>{date(sel.checkOut)}</b> · {sel.property.checkOutTime}<div className="text-xs text-ink/45">{hijri(sel.checkOut, lang)}</div></div>
            </div>
            <div className="mt-5 space-y-2 rounded-2xl border border-black/5 p-4 text-sm">
              <div className="mb-1 flex items-center gap-2 font-semibold"><Receipt className="size-4" />{t('المبلغ المدفوع', 'Payment details')}</div>
              <div className="flex justify-between"><span>{money(sel.nightPrice)} × {sel.nights}</span><span>{money(sel.subtotal)}</span></div>
              <div className="flex justify-between"><span>{t('رسوم الخدمة', 'Service fee')}</span><span>{money(sel.serviceFee)}</span></div>
              <div className="flex justify-between"><span>{t('الضريبة', 'VAT')}</span><span>{money(sel.vat)}</span></div>
              {sel.deposit > 0 && <div className="flex justify-between"><span>{t('التأمين', 'Deposit')}</span><span>{money(sel.deposit)}</span></div>}
              {sel.extraFees > 0 && <div className="flex justify-between"><span>{t('رسوم تغيير الموعد', 'Change fees')}</span><span>{money(sel.extraFees)}</span></div>}
              <div className="flex justify-between border-t border-black/5 pt-2 font-bold"><span>{t('المجموع', 'Total')}</span><span>{money(sel.total)}</span></div>
              {sel.refund > 0 && <div className="flex justify-between text-mint"><span>{t('المبلغ المسترد', 'Refunded')}</span><span>{money(sel.refund)}</span></div>}
              {sel.status === 'Cancelled' && sel.cancelledBy && (
                <div className="mt-2 rounded-xl bg-coral/5 p-2 text-xs text-ink/70">
                  {t('تم الإلغاء بواسطة:', 'Cancelled by:')} <b>{t(...cancelledBy[sel.cancelledBy])}</b>{sel.cancelledAt && <> · {date(sel.cancelledAt)}</>}
                  {sel.cancellationReason && <div>{t('السبب:', 'Reason:')} {sel.cancellationReason}</div>}
                  {sel.cancellationRuleApplied && <div className="text-ink/50">{sel.cancellationRuleApplied}</div>}
                </div>
              )}
              <div className="text-xs text-ink/50">{t('طريقة الدفع:', 'Paid with:')} {t(...(payMethodNames[sel.paymentMethod] || [sel.paymentMethod, sel.paymentMethod]))}</div>
            </div>
            {sel.status === 'Confirmed' && sel.guestCanCancel === false && (
              <p className="mt-4 rounded-2xl bg-coral/10 p-3 text-sm text-coral">{t('سياسة الإلغاء لهذه الوحدة صارمة: لا يمكن إلغاء الحجز أو تغيير موعده ولا يُسترد المبلغ.', 'This unit has a strict policy: the booking can’t be cancelled or changed and isn’t refundable.')}</p>
            )}
            {sel.property.host && (
              <div className="mt-4 flex items-center justify-between rounded-2xl bg-brand-50 p-3 text-sm">
                <span>{t('المضيف:', 'Host:')} <b>{sel.property.host.fullName}</b></span>
                <div className="flex gap-2">
                  <Link to={`/messages?with=${sel.property.host.id}`} className="btn-soft btn-sm"><MessageSquare className="size-4" />{t('راسل المضيف', 'Message host')}</Link>
                  <a href={`tel:${sel.property.host.phone}`} className="btn-soft btn-sm"><Phone className="size-4" />{t('اتصل', 'Call')}</a>
                </div>
              </div>
            )}
            <div className="mt-5 grid grid-cols-2 gap-2">
              {sel.status === 'PendingPayment' && <Link to={`/payment/${sel.id}`} className="btn-primary btn-sm col-span-2">{t('أكمل الدفع', 'Complete payment')}</Link>}
              {['Confirmed', 'CheckedIn'].includes(sel.status) && <button className="btn-primary btn-sm col-span-2" onClick={() => setAction('arrival')}><KeyRound className="size-4" />{t('دليل الوصول ورمز الدخول', 'Arrival guide & door code')}</button>}
              {!['PendingPayment'].includes(sel.status) && <Link to={`/invoice/${sel.id}`} className="btn-ghost btn-sm"><FileText className="size-4" />{t('الفاتورة الضريبية', 'Tax invoice')}</Link>}
              {sel.status === 'Confirmed' && !started(sel) && sel.guestCanCancel !== false && <button className="btn-ghost btn-sm" onClick={() => { setRange({ from: sel.checkIn, to: sel.checkOut }); setAction('change') }}><CalendarClock className="size-4" />{t('تغيير الموعد', 'Change dates')}</button>}
              {['Confirmed', 'CheckedIn'].includes(sel.status) && <button className="btn-ghost btn-sm" onClick={() => setAction('extend')}><CalendarPlus className="size-4" />{t('تمديد الإقامة', 'Extend stay')}</button>}
              {sel.status === 'Confirmed' && String(sel.checkIn) >= saudiToday() && sel.guestCanCancel !== false && <button className="btn-danger btn-sm" onClick={() => setAction('cancel')}><XCircle className="size-4" />{t('إلغاء الحجز', 'Cancel')}</button>}
              {['Completed', 'CheckedIn'].includes(sel.status) && <button className="btn-soft btn-sm" onClick={() => setAction('review')}><Star className="size-4" />{t('قيّم إقامتك', 'Leave a review')}</button>}
              <Link to={`/support?booking=${sel.id}`} className="btn-ghost btn-sm"><Headphones className="size-4" />{t('هل تحتاج إلى مساعدة؟', 'Get help')}</Link>
              {sel.status !== 'Cancelled' && sel.status !== 'PendingPayment' && <Link to={`/claims?booking=${sel.id}`} className="btn-ghost btn-sm">{t('طلب تعويض', 'File a claim')}</Link>}
            </div>
          </div>
        )}
      </Modal>

      <CancelDialog open={action === 'cancel'} booking={sel} url={sel && `/api/bookings/${sel.id}/cancel`} reasonRequired={false}
        onClose={() => setAction(null)} onDone={() => { toast(t('تم إلغاء الحجز', 'Booking cancelled')); setSel(null); reload() }} />

      <Modal open={action === 'change'} onClose={() => setAction(null)} wide title={t('تغيير موعد الحجز', 'Change dates')}>
        <p className="mb-4 rounded-xl bg-gold/15 p-3 text-sm text-amber-800">{t('قد تترتب على تغيير الموعد رسوم إضافية تحددها الإدارة.', 'Changing dates may incur an additional fee.')}</p>
        <DateRange value={range} onChange={setRange} />
        <button className="btn-primary mt-4 w-full" disabled={!range.to || busy}
          onClick={() => run(() => api.post(`/api/bookings/${sel.id}/change-dates`, { checkIn: range.from, checkOut: range.to }), t('تم تعديل الموعد', 'Dates updated'))}>
          {busy && <Spinner />}{t('أكّد الموعد الجديد', 'Confirm new dates')}
        </button>
      </Modal>

      <Modal open={action === 'extend'} onClose={() => setAction(null)} title={t('تمديد الإقامة', 'Extend your stay')}>
        <div className="flex items-center justify-between"><span>{t('كم ليلة تريد إضافتها؟', 'Extra nights')}</span><Counter value={extend} min={1} max={30} onChange={setExtend} /></div>
        <p className="mt-3 text-sm text-ink/60">{t('تُخصم قيمة التمديد بطريقة الدفع نفسها، دون تأمين جديد.', 'Charged to the original payment method, without a new deposit.')}</p>
        <button className="btn-primary mt-5 w-full" disabled={busy} onClick={() => run(() => api.post(`/api/bookings/${sel.id}/extend`, { nights: extend }), t('تم تمديد حجزك', 'Stay extended'))}>{busy && <Spinner />}{t('تمديد', 'Extend')}</button>
      </Modal>

      <Modal open={action === 'arrival'} onClose={() => setAction(null)} title={t('دليل الوصول', 'Arrival guide')}>
        {sel && action === 'arrival' && <ArrivalGuide bookingId={sel.id} />}
      </Modal>

      <Modal open={action === 'review'} onClose={() => setAction(null)} title={t('قيّم إقامتك', 'Rate your stay')}>
        {sel && <ReviewForm booking={sel} onDone={() => { setAction(null); setSel(null) }} />}
      </Modal>
    </Page>
  )
}

export function Favorites() {
  const { data, loading } = useFetch('/api/favorites')
  const { t } = useLang()
  if (loading) return <PageLoader />
  return (
    <Page title={t('المفضلة', 'Favorites')} subtitle={t('الأماكن التي حفظتها للرجوع إليها بسهولة', 'Stays you saved for later')}>
      {data?.length ? (
        <div className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">{data.map((p, i) => <PropertyCard key={p.id} p={p} fav index={i} />)}</div>
      ) : <Empty icon="heart" title={t('لا توجد لديك أماكن مفضلة حتى الآن', 'No favorites yet')} text={t('اضغط ♥ على أي مكان لحفظه هنا', 'Tap ♥ on any stay to save it')} action={<Link to="/search" className="btn-primary">{t('استكشف', 'Explore')}</Link>} />}
    </Page>
  )
}

export function Profile() {
  const { user, refresh } = useAuth()
  const { t } = useLang()
  const toast = useToast()
  const [f, setF] = useState(() => ({ fullName: user?.fullName || '', email: user?.email || '', address: user?.address || '', birthDate: user?.birthDate || '', avatarUrl: user?.avatarUrl || '', bio: user?.bio || '' }))
  const [busy, setBusy] = useState(false)
  if (!user) return null
  const save = async () => {
    setBusy(true)
    try { await api.put('/api/me', { ...f, birthDate: f.birthDate || null }); await refresh(); toast(t('تم حفظ التغييرات', 'Saved')) } finally { setBusy(false) }
  }
  return (
    <Page title={t('حسابي', 'Profile')}>
      <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
        <div className="card flex flex-col items-center p-6 text-center">
          <label className="group relative cursor-pointer">
            <Img src={f.avatarUrl} className="size-28 rounded-full ring-4 ring-brand-100" />
            <span className="absolute inset-0 grid place-items-center rounded-full bg-black/40 text-white opacity-0 transition group-hover:opacity-100"><Camera /></span>
            <input type="file" accept="image/*" className="hidden" onChange={async (e) => { const [url] = await api.upload(e.target.files); setF({ ...f, avatarUrl: url }) }} />
          </label>
          <div className="mt-4 text-lg font-semibold">{user.fullName}</div>
          <div className="text-sm text-ink/50" dir="ltr">{user.phone}</div>
          <Link to="/verification" className="mt-3"><StatusPill map={verificationStatus} value={user.verificationStatus || 'Unverified'} /></Link>
          <div className="mt-6 grid w-full gap-2">
            <Link to="/verification" className="btn-ghost btn-sm">{t('توثيق الهوية', 'Verify identity')}</Link>
            <Link to="/claims" className="btn-ghost btn-sm">{t('طلبات التعويض', 'Claims')}</Link>
            <Link to="/bookings" className="btn-ghost btn-sm">{t('حجوزاتي', 'My bookings')}</Link>
            <Link to="/favorites" className="btn-ghost btn-sm">{t('المفضلة', 'Favorites')}</Link>
            <Link to="/support" className="btn-ghost btn-sm">{t('الدعم', 'Support')}</Link>
          </div>
        </div>
        <div className="card p-6">
          <h2 className="text-lg font-semibold">{t('معلوماتك', 'Personal info')}</h2>
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div><label className="label">{t('اسمك الكامل', 'Full name')}</label><input className="input" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></div>
            <div><label className="label">{t('البريد الإلكتروني', 'Email')}</label><input className="input" dir="ltr" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
            <div><label className="label">{t('رقم الجوال', 'Phone')}</label><input className="input bg-black/5" dir="ltr" value={user.phone} disabled /></div>
            <div><label className="label">{t('تاريخ ميلادك', 'Birth date')}</label><input className="input" type="date" value={f.birthDate || ''} onChange={(e) => setF({ ...f, birthDate: e.target.value })} /></div>
            <div className="md:col-span-2"><label className="label">{t('عنوانك', 'Address')}</label><input className="input" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>
            {user.role !== 'Guest' && <div className="md:col-span-2"><label className="label">{t('نبذة عنك', 'Bio')}</label><textarea className="input min-h-24" value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} /></div>}
          </div>
          <h2 className="mt-8 text-lg font-semibold">{t('بطاقاتك المحفوظة', 'Saved payment methods')}</h2>
          <p className="mt-2 rounded-2xl bg-sand p-4 text-sm text-ink/60">{t('تُحفظ بطاقتك بأمان لدى بوابة الدفع عند أول عملية دفع، ويمكنك إدارتها من هنا.', 'Cards are tokenized by the payment gateway on your first payment and can be managed here.')}</p>
          <button className="btn-primary mt-6" disabled={busy} onClick={save}>{busy && <Spinner />}{t('احفظ التغييرات', 'Save changes')}</button>
        </div>
      </div>
      <AccountExtras />
    </Page>
  )
}

export { Support } from './UserCenter'

/** Site pages are edited by admins (Content in the admin panel); the FAQ has its own list. */
export function StaticPage({ kind }) {
  return kind === 'faq' ? <FaqPage /> : <ContentPage kind={kind} />
}
