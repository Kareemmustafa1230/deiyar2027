import { Link } from 'react-router-dom'
import { BadgeCheck, Building2, CalendarDays, ChevronLeft, ChevronRight, CircleHelp, Flag, HandHeart, KeyRound, Pencil, ReceiptText, Star, UserRound, UsersRound, X } from 'lucide-react'
import { Img, StatusBadge } from './ui'
import { useFetch } from '../lib/store'
import { useLang } from '../lib/i18n'
import { guestsLabel } from '../lib/format'
import { stayPhase } from '../lib/inboxPrefs'

const Divider = () => <div className="my-7 h-2 rounded-full bg-black/[.06]" />

function Money({ label, value, strong }) {
  return (
    <div className={`flex items-center justify-between gap-4 ${strong ? 'mt-4 font-bold' : 'mt-3 text-sm'}`}>
      <span>{label}</span><span className="shrink-0" dir="ltr">{value}</span>
    </div>
  )
}

function Fact({ icon: I, children }) {
  return <li className="flex items-center gap-3 text-sm"><I className="size-5 shrink-0 stroke-[1.5]" />{children}</li>
}

function AboutHost({ host, name }) {
  const { t, date, num } = useLang()
  return (
    <section>
      <h3 className="text-xl font-bold">{t(`نبذة عن ${name}`, `About ${name}`)}</h3>
      <ul className="mt-4 space-y-4">
        {host?.rating > 0 && <Fact icon={Star}>{t(`متوسط التقييم ${num(host.rating.toFixed(1))}`, `Average rating ${host.rating.toFixed(1)}`)}</Fact>}
        {host?.since && <Fact icon={CalendarDays}>{t('مضيف من', 'Host since')} {date(host.since, { year: 'numeric', month: 'long' })}</Fact>}
        {host?.properties > 0 && <Fact icon={Building2}>{t(`${num(host.properties)} مكان على ديار`, `${host.properties} listings on Diyar`)}</Fact>}
      </ul>
      {host?.bio && <p className="mt-5 text-sm leading-7 text-ink/70">{host.bio}</p>}
    </section>
  )
}

function AboutGuest({ name, stays }) {
  const { t, date, num } = useLang()
  const first = stays.map((b) => b.createdAt).sort()[0]
  const done = stays.filter((b) => b.status === 'Completed').length
  return (
    <section>
      <h3 className="text-xl font-bold">{t(`نبذة عن ${name}`, `About ${name}`)}</h3>
      <ul className="mt-4 space-y-4">
        <Fact icon={UserRound}>{t('ضيف على ديار', 'Guest on Diyar')}</Fact>
        {stays.length > 0 && <Fact icon={CalendarDays}>{t(`${num(stays.length)} حجز لديك`, `${stays.length} bookings with you`)}</Fact>}
        {done > 0 && <Fact icon={BadgeCheck}>{t(`${num(done)} إقامة مكتملة`, `${done} completed stays`)}</Fact>}
        {first && <Fact icon={Building2}>{t('أول حجز لديك', 'First booking with you')} {date(first, { year: 'numeric', month: 'long' })}</Fact>}
      </ul>
    </section>
  )
}

function Earnings({ b }) {
  const { t, money, nightsText } = useLang()
  const earned = b.status === 'Completed'
  const net = b.subtotal - (b.hostCommission || 0)
  return (
    <section>
      <h3 className="text-xl font-bold">{earned ? t('أرباحك', 'Your earnings') : t('الأرباح المحتملة', 'Expected earnings')}</h3>
      <Money label={`${money(b.nightPrice)} × ${nightsText(b.nights)}`} value={money(b.subtotal)} />
      {b.hostCommission > 0 && <Money label={t('عمولة المنصة', 'Platform commission')} value={`-${money(b.hostCommission)}`} />}
      <Money strong label={t('الإجمالي', 'Total')} value={money(net)} />
    </section>
  )
}

function GuestCost({ b }) {
  const { t, money, nightsText } = useLang()
  return (
    <section>
      <h3 className="text-xl font-bold">{t('تفاصيل المبلغ', 'Price details')}</h3>
      <Money label={`${money(b.nightPrice)} × ${nightsText(b.nights)}`} value={money(b.subtotal)} />
      {b.serviceFee > 0 && <Money label={t('رسوم الخدمة', 'Service fee')} value={money(b.serviceFee)} />}
      {b.vat > 0 && <Money label={t('ضريبة القيمة المضافة', 'VAT')} value={money(b.vat)} />}
      {b.deposit > 0 && <Money label={t('التأمين (مسترد)', 'Refundable deposit')} value={money(b.deposit)} />}
      {b.extraFees > 0 && <Money label={t('رسوم إضافية', 'Extra fees')} value={money(b.extraFees)} />}
      <Money strong label={t('الإجمالي', 'Total')} value={money(b.total)} />
    </section>
  )
}

function HelpLink({ to, icon: I, children }) {
  const { ar } = useLang()
  const Arrow = ar ? ChevronLeft : ChevronRight
  return (
    <Link to={to} className="flex items-center gap-3 border-b border-black/10 py-4 font-medium transition last:border-b-0 hover:text-brand-700">
      <I className="size-5 shrink-0" /><span className="flex-1">{children}</span><Arrow className="size-5 shrink-0" />
    </Link>
  )
}

function Faq({ isHost }) {
  const { t } = useLang()
  const items = [
    [t('تفاصيل عن حالة الحجز', 'Understanding booking status'), t('يمكنك معرفة حالة الحجز (مؤكد أو مكتمل أو ملغي) من صفحة الحجوزات.', 'The bookings page shows whether a booking is confirmed, completed or cancelled.')],
    isHost
      ? [t('إذا احتجت إلى إلغاء حجز', 'If you need to cancel a booking'), t('تُطبَّق عند الإلغاء من طرفك سياسة الإلغاء المحددة للمكان، وقد تترتب عليه غرامة.', 'Cancelling applies the listing’s cancellation policy and may carry a penalty.')]
      : [t('تعديل الحجز أو إلغاؤه', 'Changing or cancelling a booking'), t('يعتمد المبلغ المسترد على سياسة إلغاء المكان ووقت الإلغاء.', 'Your refund depends on the listing’s cancellation policy and when you cancel.')],
    [t('أبقِ تواصلك داخل ديار', 'Keep conversations on Diyar'), t('تُحجب الرسائل التي تحتوي على أرقام أو روابط أو حسابات خارجية حمايةً للطرفين.', 'Messages with phone numbers, links or outside accounts are blocked to protect both sides.')],
  ]
  return (
    <section>
      <h3 className="text-xl font-bold">{t('الأسئلة الشائعة', 'Frequently asked questions')}</h3>
      <div className="mt-2 divide-y divide-black/10">
        {items.map(([title, text]) => (
          <div key={title} className="py-5">
            <h4 className="font-semibold">{title}</h4>
            <p className="mt-1.5 text-sm leading-7 text-ink/65">{text}</p>
            <Link to="/faq" className="mt-2 inline-block text-sm font-semibold underline">{t('قراءة المزيد من التفاصيل', 'Read more')}</Link>
          </div>
        ))}
      </div>
      <Link to="/faq" className="mt-1 inline-block font-semibold underline">{t('عرض المزيد من المواضيع', 'Browse more topics')}</Link>
    </section>
  )
}

function Card({ children, className = '' }) {
  return <div className={`rounded-2xl bg-white p-5 shadow-[0_6px_20px_rgba(0,0,0,.08)] ring-1 ring-black/5 ${className}`}>{children}</div>
}

function IconRow({ icon: I, label, value, to }) {
  const { ar } = useLang()
  const Arrow = ar ? ChevronLeft : ChevronRight
  const inner = (
    <>
      <I className="size-6 shrink-0 stroke-[1.5]" />
      <span className="min-w-0 flex-1"><span className="block font-medium">{label}</span>{value && <span className="mt-0.5 block text-sm text-ink/60">{value}</span>}</span>
      {to && <Arrow className="size-5 shrink-0 text-ink/60" />}
    </>
  )
  return to
    ? <Link to={to} className="flex items-center gap-4 rounded-2xl bg-black/[.04] px-5 py-5 transition hover:bg-black/[.07]">{inner}</Link>
    : <div className="flex items-center gap-4 py-4">{inner}</div>
}

/** Side panel of a conversation: the stay at a glance, quick host actions, money, and where to get help. */
export default function ConversationPanel({ conv, booking: b, stays, isHost, onWelcome, onClose }) {
  const { t, n, date, num, nightsText, ar } = useLang()
  const propertyId = b?.property?.id || conv.property?.id
  const { data: place } = useFetch(!isHost && propertyId ? `/api/properties/${propertyId}` : null, [propertyId])
  const { data: extras } = useFetch(isHost && b && propertyId ? `/api/host/properties/${propertyId}/extras` : null, [propertyId])
  const name = conv.user.fullName.split(' ')[0]
  const day = (d) => date(d, { weekday: 'long', day: 'numeric', month: 'long' })
  const phase = stayPhase(b)
  const extra = b ? Math.max(0, b.guests - 1) : 0
  const title = b && isHost && b.guests > 1 ? t(`مجموعة ${name} تضم ${num(b.guests)} ضيوف`, `${name}'s group of ${b.guests}`) : conv.user.fullName
  const range = b && `${date(b.checkIn, { day: 'numeric', month: 'short' })}–${date(b.checkOut, { day: 'numeric', month: 'short' })}`
  const sendWelcome = () => { onWelcome?.(); if (window.innerWidth < 1280) onClose() }

  return (
    <aside className="absolute inset-0 z-20 flex min-h-0 flex-col bg-white xl:static xl:w-[400px] xl:shrink-0 xl:border-s xl:border-black/10" aria-label={t('تفاصيل الحجز', 'Booking details')}>
      <header className="flex h-[76px] shrink-0 items-center justify-between border-b border-black/10 px-6">
        <h2 className="text-2xl font-bold">{b ? t('الحجز', 'Booking') : t('التفاصيل', 'Details')}</h2>
        <button type="button" onClick={onClose} className="grid size-10 place-items-center rounded-full bg-black/5 transition hover:bg-black/10" aria-label={t('إغلاق', 'Close')}><X className="size-5" /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8 pt-8">
        <section className="text-center">
          <div className="relative mx-auto mb-5 h-24 w-28">
            {extra > 0 && <span className="absolute start-0 top-0 grid size-14 place-items-center rounded-full bg-black/[.06] text-xs font-semibold text-ink/60">+{num(extra)}</span>}
            <Img src={conv.user.avatarUrl} className="absolute bottom-0 end-0 size-20 rounded-full border-4 border-white object-cover" />
          </div>
          {b && <StatusBadge status={b.status} />}
          <h3 className="mt-3 text-3xl font-bold leading-snug">{title}</h3>
          {b && <p className="mt-3 text-ink/60">{range} · {nightsText(b.nights)}</p>}
          {(b?.property?.title || conv.property?.title) && <p className="mt-1 text-ink/60">{b?.property?.title || conv.property.title}{b?.property?.city ? ` · ${n(b.property.city)}` : ''}</p>}
          {!b && <p className="mt-2 text-sm text-ink/55">{t('استفسار عن المكان', 'Inquiry about this place')}</p>}
          {!b && propertyId && <Link to={`/property/${propertyId}`} className="mt-5 block rounded-2xl bg-black/5 py-3.5 text-center font-semibold transition hover:bg-black/10">{t('عرض المكان', 'View listing')}</Link>}
        </section>

        {b && (
          <div className="mt-8 space-y-4">
            {isHost && onWelcome && (phase === 'upcoming' || phase === 'current') && (
              <button type="button" onClick={sendWelcome} className="block w-full text-start">
                <Card className="flex items-start gap-4 transition hover:shadow-[0_8px_26px_rgba(0,0,0,.12)]">
                  <span className="min-w-0 flex-1"><span className="block text-lg font-semibold">{t('إرسال رسالة ترحيب', 'Send a welcome message')}</span><span className="mt-1 block text-sm leading-6 text-ink/60">{t('اسأل ضيوفك إن كان لديهم أي أسئلة قبل الوصول', 'Check whether your guests have any questions')}</span></span>
                  <HandHeart className="size-6 shrink-0 stroke-[1.5]" />
                </Card>
              </button>
            )}
            <Card>
              <div className="grid grid-cols-2 divide-x divide-black/10 rtl:divide-x-reverse">
                <div className="pe-4">
                  <div className="font-semibold">{t('تسجيل الوصول', 'Check-in')}</div>
                  <div className="mt-1 text-sm text-ink/60">{day(b.checkIn)}</div>
                  {b.property?.checkInTime && <div className="mt-1 text-sm text-ink/60" dir="ltr" style={{ textAlign: 'start' }}>{b.property.checkInTime}</div>}
                </div>
                <div className="ps-4">
                  <div className="font-semibold">{t('تسجيل المغادرة', 'Check-out')}</div>
                  <div className="mt-1 text-sm text-ink/60">{day(b.checkOut)}</div>
                  {b.property?.checkOutTime && <div className="mt-1 text-sm text-ink/60" dir="ltr" style={{ textAlign: 'start' }}>{b.property.checkOutTime}</div>}
                </div>
              </div>
              {isHost && (
                <div className="mt-5 flex items-center gap-4 border-t border-black/10 pt-5">
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-black/[.05]"><KeyRound className="size-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{t('كود الباب', 'Door code')}</span>
                    <span className="mt-0.5 block text-sm text-ink/60" dir="ltr" style={{ textAlign: 'start' }}>{extras?.accessCode || t('لم يُحدد بعد', 'Not set yet')}</span>
                  </span>
                  <Link to={`/host/properties/${propertyId}/extras`} className="text-sm font-semibold underline">{extras?.accessCode ? t('تعديل', 'Edit') : t('إضافة', 'Add')}</Link>
                </div>
              )}
            </Card>
          </div>
        )}

        <Divider />
        {isHost ? <AboutGuest name={name} stays={stays} /> : <AboutHost host={place?.host} name={name} />}
        {b && (
          <>
            <Divider />
            <section>
              <h3 className="text-xl font-bold">{t('الضيوف', 'Guests')}</h3>
              <div className="mt-3 flex items-center gap-3">
                <Img src={isHost ? conv.user.avatarUrl : b.guest?.avatarUrl} className="size-12 rounded-full object-cover" />
                <div><div className="font-medium">{isHost ? conv.user.fullName : t('أنت', 'You')}</div><div className="text-sm text-ink/60">{guestsLabel(b.guests, ar, num)}</div></div>
                <UsersRound className="ms-auto size-5 text-ink/40" />
              </div>
            </section>
            {b.property?.cancellationPolicy && (
              <>
                <Divider />
                <section>
                  <h3 className="text-xl font-bold">{t('سياسة الإلغاء', 'Cancellation policy')}</h3>
                  <p className="mt-2 text-sm leading-7 text-ink/65">{b.property.cancellationPolicy}</p>
                </section>
              </>
            )}
            <Divider />
            {isHost ? <Earnings b={b} /> : <GuestCost b={b} />}
            <div className="mt-6 space-y-3">
              <IconRow icon={Pencil} label={t('إدارة الحجز', 'Manage booking')} to={isHost ? '/host/bookings' : '/bookings'} />
              {b.status !== 'PendingPayment' && b.status !== 'Cancelled' && <IconRow icon={ReceiptText} label={t('الفاتورة', 'Invoice')} to={`/invoice/${b.id}`} />}
              <div className="rounded-2xl bg-black/[.04] px-5">
                <div className="divide-y divide-black/10">
                  <IconRow icon={CalendarDays} label={t('تاريخ الحجز', 'Booking date')} value={date(b.createdAt, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} />
                  <IconRow icon={BadgeCheck} label={t('رقم الحجز', 'Confirmation code')} value={<span dir="ltr">{b.code}</span>} />
                </div>
              </div>
              {isHost && b.property?.id && <Link to={`/host/calendar?property=${b.property.id}`} className="inline-block pt-1 font-semibold underline">{t('عرض التقويم', 'View calendar')}</Link>}
            </div>
          </>
        )}
        <Divider />
        <section>
          <h3 className="text-xl font-bold">{t('الدعم', 'Support')}</h3>
          <div className="mt-2">
            <HelpLink to={{ search: '?with=support' }} icon={Flag}>{isHost ? t('الإبلاغ عن هذا الضيف', 'Report this guest') : t('الإبلاغ عن هذا المضيف', 'Report this host')}</HelpLink>
            <HelpLink to="/faq" icon={CircleHelp}>{t('انتقل إلى مركز المساعدة', 'Go to the help center')}</HelpLink>
          </div>
        </section>
        <Divider />
        <Faq isHost={isHost} />
      </div>
    </aside>
  )
}
