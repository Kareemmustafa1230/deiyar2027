import { Link } from 'react-router-dom'
import { BadgeCheck, Building2, CalendarDays, ChevronLeft, ChevronRight, CircleHelp, Flag, Star, UserRound, X } from 'lucide-react'
import { Img, StatusBadge } from './ui'
import { useFetch } from '../lib/store'
import { useLang } from '../lib/i18n'
import { guestsLabel } from '../lib/format'

const Divider = () => <div className="my-7 h-2 rounded-full bg-black/[.06]" />

function Row({ label, value }) {
  return (
    <div className="border-b border-black/10 py-4 last:border-b-0">
      <div className="font-medium">{label}</div>
      <div className="mt-1 text-sm text-ink/60">{value}</div>
    </div>
  )
}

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

/** Side panel of a conversation: who the other person is, the stay being discussed, its money and where to get help. */
export default function ConversationPanel({ conv, booking: b, stays, isHost, onClose }) {
  const { t, n, date, money, num, nightsText, ar } = useLang()
  const propertyId = b?.property?.id || conv.property?.id
  const { data: place } = useFetch(!isHost && propertyId ? `/api/properties/${propertyId}` : null, [propertyId])
  const name = conv.user.fullName.split(' ')[0]
  const longDate = (d) => date(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const range = b && `${date(b.checkIn, { day: 'numeric', month: 'short' })} – ${date(b.checkOut, { day: 'numeric', month: 'short' })}`

  return (
    <aside className="absolute inset-0 z-20 flex min-h-0 flex-col bg-white xl:static xl:w-[390px] xl:shrink-0 xl:border-s xl:border-black/10" aria-label={t('تفاصيل الحجز', 'Booking details')}>
      <header className="flex items-center justify-between border-b border-black/10 px-6 py-4">
        <h2 className="text-xl font-bold">{b ? t('الحجز', 'Booking') : t('التفاصيل', 'Details')}</h2>
        <button type="button" onClick={onClose} className="grid size-10 place-items-center rounded-full bg-black/5 transition hover:bg-black/10" aria-label={t('إغلاق', 'Close')}><X className="size-5" /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <section>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              {b ? <StatusBadge status={b.status} /> : <span className="text-sm text-ink/55">{t('استفسار عن المكان', 'Inquiry about this place')}</span>}
              <div className="mt-2 truncate text-3xl font-bold">{conv.user.fullName}</div>
            </div>
            <Img src={conv.user.avatarUrl} className="size-16 shrink-0 rounded-full object-cover" />
          </div>
          <div className="mt-5 space-y-1 leading-7">
            {(b?.property?.title || conv.property?.title) && <div>{b?.property?.title || conv.property.title}</div>}
            {b?.property?.city && <div className="text-ink/70">{n(b.property.city)}</div>}
            {b && <div className="text-ink/70">{range} ({nightsText(b.nights)})</div>}
            {b && <div className="text-ink/70">{money(isHost ? b.subtotal - (b.hostCommission || 0) : b.total)} · {guestsLabel(b.guests, ar, num)}</div>}
          </div>
          {b && <Link to={isHost ? '/host/bookings' : '/bookings'} className="mt-5 block rounded-2xl bg-black/5 py-3.5 text-center font-semibold transition hover:bg-black/10">{t('فتح الحجز', 'Open booking')}</Link>}
          {!b && propertyId && <Link to={`/property/${propertyId}`} className="mt-5 block rounded-2xl bg-black/5 py-3.5 text-center font-semibold transition hover:bg-black/10">{t('عرض المكان', 'View listing')}</Link>}
        </section>
        <Divider />
        {isHost ? <AboutGuest name={name} stays={stays} /> : <AboutHost host={place?.host} name={name} />}
        {b && (
          <>
            <Divider />
            <section>
              <h3 className="text-xl font-bold">{t('تفاصيل الحجز', 'Booking details')}</h3>
              <div className="mt-1">
                <Row label={t('رقم الحجز', 'Booking code')} value={<span dir="ltr">{b.code}</span>} />
                <Row label={t('الضيوف', 'Guests')} value={guestsLabel(b.guests, ar, num)} />
                <Row label={t('تسجيل الوصول', 'Check-in')} value={`${longDate(b.checkIn)}${b.property?.checkInTime ? ` · ${b.property.checkInTime}` : ''}`} />
                <Row label={t('تسجيل المغادرة', 'Check-out')} value={`${longDate(b.checkOut)}${b.property?.checkOutTime ? ` · ${b.property.checkOutTime}` : ''}`} />
              </div>
              {isHost && b.property?.id && <Link to={`/host/calendar?property=${b.property.id}`} className="mt-2 inline-block font-semibold underline">{t('عرض التقويم', 'View calendar')}</Link>}
            </section>
            <Divider />
            {isHost ? <Earnings b={b} /> : <GuestCost b={b} />}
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
