import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowRight, ShieldAlert, Star } from 'lucide-react'
import { BookingCard } from './Property'
import { blockedNotice, contactKind } from './Messages'
import { Empty, Img, PageLoader, Spinner } from '../components/ui'
import { api, qs } from '../lib/api'
import { useAuth, useFetch } from '../lib/store'
import { useLang } from '../lib/i18n'

function InfoGroup({ title, items }) {
  const rows = items.filter(Boolean)
  if (!rows.length) return null
  return (
    <div className="mt-7">
      <h3 className="text-lg font-bold">{title}</h3>
      <ul className="mt-3 list-disc space-y-2.5 ps-5 leading-7 text-ink/80">{rows.map((row) => <li key={row}>{row}</li>)}</ul>
    </div>
  )
}

/** Full page for asking a host a question, with the answers guests usually need and the booking summary beside it. */
export default function ContactHost() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { data: p, loading, error } = useFetch(`/api/properties/${id}`, [id])
  const { t, n, num, date, time } = useLang()
  const { requireAuth, user } = useAuth()
  const nav = useNavigate()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  if (loading) return <PageLoader />
  if (error || !p) return <div className="mx-auto max-w-3xl p-10"><Empty title={t('هذا المكان غير موجود', 'Property not found')} /></div>

  const hostName = p.host.fullName.split(' ')[0]
  const policies = (p.lookups || []).filter((l) => l.kind === 'Policy').map((l) => n(l))
  const hint = contactKind(text)
  const book = async (q) => {
    if (!(await requireAuth({ mode: 'login' }))) return
    nav(`/checkout/${p.id}` + qs({ checkIn: q.from, checkOut: q.to, guests: q.guests }))
  }
  const send = async () => {
    if (!text.trim() || busy || !(await requireAuth({ mode: 'login' }))) return
    setBusy(true); setErr('')
    try {
      await api.post('/api/messages', { to: p.host.id, propertyId: p.id, body: text.trim() })
      nav(`/messages?with=${p.host.id}`)
    } catch (e) {
      setErr(blockedNotice(e, t, (d) => `${date(d, { day: 'numeric', month: 'long' })} ${time(d)}`))
      if (e.code === 'contact_info_blocked') setText('')
    } finally { setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-6 md:px-6">
      <Link to={`/property/${p.id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink/60 hover:text-ink">
        <ArrowRight className="size-4 ltr:rotate-180" />{t('الرجوع للمكان', 'Back to listing')}
      </Link>
      <div className="mt-5 grid items-start gap-10 lg:grid-cols-[1fr_420px] lg:gap-16">
        <div className="min-w-0">
          <header className="flex items-center justify-between gap-4 border-b border-black/10 pb-6">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold md:text-3xl">{t(`تواصل مع ${hostName}`, `Contact ${hostName}`)}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink/60">
                <span>{t('مضيف من', 'Host since')} {date(p.host.since, { year: 'numeric', month: 'long' })}</span>
                {p.host.rating > 0 && <span className="flex items-center gap-1"><Star className="size-3.5 fill-gold text-gold" />{num(p.host.rating.toFixed(1))}</span>}
              </div>
            </div>
            <Img src={p.host.avatarUrl} className="size-16 shrink-0 rounded-full object-cover" />
          </header>

          <section className="border-b border-black/10 pb-8">
            <h2 className="mt-7 text-xl font-bold md:text-2xl">{t('أكثر ما يسأل عنه الضيوف', 'What guests usually ask')}</h2>
            <InfoGroup title={t('الوصول', 'Getting there')} items={[
              t(`الدخول من الساعة ${p.checkInTime} والخروج حتى الساعة ${p.checkOutTime}.`, `Check-in from ${p.checkInTime} and check-out by ${p.checkOutTime}.`),
              `${n(p.city)}، ${n(p.district)}`,
              !p.exact && t('يصلك الموقع الدقيق بعد تأكيد الحجز.', 'The exact location is shared after your booking is confirmed.'),
            ]} />
            <InfoGroup title={t('تفاصيل المكان وقوانينه', 'Place details and rules')} items={[
              t(`يستقبل حتى ${num(p.capacity)} ضيوف.`, `Hosts up to ${p.capacity} guests.`),
              p.deposit > 0 ? t(`يوجد تأمين مسترد بقيمة ${num(p.deposit)} ر.س.`, `Refundable deposit of SAR ${p.deposit}.`) : t('لا يوجد تأمين على هذا المكان.', 'No security deposit.'),
              ...policies,
            ]} />
            <InfoGroup title={t('السعر والإلغاء', 'Price and cancellation')} items={[
              p.liveDiscount && t(`${p.liveDiscount.discount}: خصم ${num(p.liveDiscount.percent)}% الآن.`, `${p.liveDiscount.discount}: ${p.liveDiscount.percent}% off now.`),
              p.discountPercent > 0 && t(`يوجد خصم ${num(p.discountPercent)}% على السعر الأساسي.`, `${p.discountPercent}% off the base price.`),
              p.freeCancellation && t('الإلغاء المجاني متاح لهذا المكان.', 'Free cancellation is available.'),
              p.cancellationPolicy,
            ]} />
          </section>

          <section className="mt-8">
            <label htmlFor="host-message" className="block text-xl font-bold md:text-2xl">{t('هل لديك سؤال آخر؟ راسل المضيف', 'Still have questions? Message the host')}</label>
            {user?.id === p.host.id ? <p className="mt-3 text-ink/60">{t('هذا مكانك، ولا يمكنك مراسلة نفسك.', 'This is your own listing.')}</p> : (
              <>
                <textarea id="host-message" rows={6} maxLength={1500} className="input mt-5 min-h-40 resize-y" value={text}
                  placeholder={t(`مرحبًا ${hostName}، أود سؤالك عن…`, `Hi ${hostName}, I'd like to ask about…`)}
                  onChange={(e) => { setText(e.target.value); setErr('') }} />
                {(err || hint) && (
                  <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-coral/10 px-3 py-2 text-sm leading-6 text-coral">
                    <ShieldAlert className="mt-1 size-4 shrink-0" />{err || t('لا يمكن إرسال أرقام الجوال أو الروابط أو الحسابات في الرسائل.', 'Phone numbers, links and accounts cannot be shared in messages.')}
                  </p>
                )}
                <button type="button" className="btn-primary mt-5 px-8 py-3" disabled={!text.trim() || busy} onClick={send}>
                  {busy && <Spinner className="size-4" />}{t('أرسل الرسالة', 'Send message')}
                </button>
              </>
            )}
          </section>
        </div>

        <aside className="lg:sticky lg:top-24">
          <BookingCard p={p} onBook={book} compactBar={false}
            initial={{ from: params.get('checkIn'), to: params.get('checkOut'), guests: Number(params.get('guests')) || 1 }}
            header={(
              <div className="mb-5 flex items-center gap-4 border-b border-black/5 pb-5">
                <Img src={p.images?.[0]} className="size-20 shrink-0 rounded-2xl object-cover" />
                <div className="min-w-0">
                  <div className="font-bold leading-6">{p.title}</div>
                  <div className="mt-1 text-sm text-ink/55">{n(p.type)} · {n(p.district)}</div>
                </div>
              </div>
            )} />
        </aside>
      </div>
    </div>
  )
}
