import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowRight, BadgeCheck, CalendarDays, CreditCard, Lock, Smartphone, Users } from 'lucide-react'
import { Img, PageLoader, RatingPill, Spinner } from '../components/ui'
import { api, qs } from '../lib/api'
import { useAuth, useFetch, useToast } from '../lib/store'
import { useLang } from '../lib/i18n'
import { hijri } from '../lib/hijri'
import { CouponBox } from './Growth'

const paymentErrors = {
  coupon_used_up: ['انتهت استخدامات كود الخصم', 'This promo code is used up'],
  coupon_invalid: ['كود الخصم غير صحيح', 'Invalid promo code'],
  coupon_expired: ['انتهت صلاحية كود الخصم', 'Promo code expired'],
  not_available: ['لم تعد هذه التواريخ متاحة', 'Those dates are no longer available'],
  payment_method_unavailable: ['طريقة الدفع هذه غير متاحة حاليًا', 'This payment method is not available right now'],
  email_required: ['أضف بريدك الإلكتروني في حسابك للدفع عبر تابي', 'Add your email to your account to pay with Tabby'],
  tabby_rejected: ['لم توافق تابي على هذا الطلب، اختر طريقة دفع أخرى', 'Tabby declined this order, choose another method'],
  gateway_error: ['لم تستجب بوابة الدفع، حاول مرة أخرى', 'The payment gateway did not respond, try again'],
}

export default function Checkout() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const checkIn = params.get('checkIn'), checkOut = params.get('checkOut'), guests = +params.get('guests') || 1
  const { data: p } = useFetch(`/api/properties/${id}`, [id])
  const { user, requireAuth } = useAuth()
  const { t, n, money, date, ar, nightsText, lang } = useLang()
  const toast = useToast()
  const nav = useNavigate()
  const [quote, setQuote] = useState(null)
  const [method, setMethod] = useState('Card')
  const [notes, setNotes] = useState('')
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [coupon, setCoupon] = useState(null)
  const { data: gatewayMethods } = useFetch('/api/payments/methods')

  useEffect(() => {
    if (!user) requireAuth()
    // Missing or unavailable dates: send the guest back to pick dates instead of an endless loader.
    api.get(`/api/properties/${id}/quote` + qs({ checkIn, checkOut })).then(setQuote).catch(() => {
      if (checkIn && checkOut) toast(t('هذه التواريخ غير متاحة، اختر تواريخ أخرى', 'Those dates are not available, pick other dates'), 'error')
      nav(`/property/${id}` + qs({ checkIn, checkOut, guests: params.get('guests') }), { replace: true })
    })
  }, [id, checkIn, checkOut]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!p || !quote) return <PageLoader />
  const q = quote.quote
  const total = coupon ? coupon.total : q.total

  const methods = [
    ['Card', CreditCard, t('بطاقة ائتمانية / مدى', 'Credit card / mada'), 'VISA · MC · mada'],
    ['ApplePay', Smartphone, 'Apple Pay', ''],
    ['Tamara', CalendarDays, t('تمارا — التقسيط على 4 دفعات', 'Tamara — pay in 4'), t(`كل شهر ${money(q.total / 4)}`, `${money(q.total / 4)} / month`)],
    ['Tabby', CalendarDays, t('تابي — ادفع لاحقًا', 'Tabby — pay later'), t('بدون فوائد', 'Interest-free')],
  ]

  const isOn = (key) => gatewayMethods?.some((m) => m.method === key && m.available)
  const chosen = isOn(method) ? method : methods.map(([k]) => k).find(isOn)
  const demo = gatewayMethods?.some((m) => m.demo)

  const pay = async () => {
    if (!(await requireAuth())) return
    setBusy(true)
    try {
      const r = await api.post('/api/bookings', { propertyId: id, checkIn, checkOut, guests, paymentMethod: chosen, notes, couponCode: coupon?.code })
      if (r.redirectUrl) window.location.assign(r.redirectUrl)
      else nav(`/payment/${r.paymentId}`)
    } catch (e) {
      toast(t(...(paymentErrors[e.code] || ['تعذّر إكمال الحجز، حاول مرة أخرى', 'Could not complete booking'])), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 md:px-6">
      <button onClick={() => nav(-1)} className="mb-6 flex items-center gap-2 text-sm text-ink/60 hover:text-ink">
        <ArrowRight className={`size-4 ${ar ? '' : 'rotate-180'}`} /> {t('رجوع', 'Back')}
      </button>
      <h1 className="text-3xl font-bold">{t('أكّد الحجز وادفع', 'Confirm and pay')}</h1>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_400px]">
        <div className="space-y-8">
          <section className="card p-6">
            <h2 className="text-lg font-semibold">{t('رحلتك', 'Your trip')}</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <div><div className="text-sm text-ink/50">{t('الدخول', 'Check-in')}</div><div className="font-medium">{date(checkIn)}</div><div className="text-xs text-ink/50">{hijri(checkIn, lang)} · {p.checkInTime}</div></div>
              <div><div className="text-sm text-ink/50">{t('الخروج', 'Check-out')}</div><div className="font-medium">{date(checkOut)}</div><div className="text-xs text-ink/50">{hijri(checkOut, lang)} · {p.checkOutTime}</div></div>
              <div><div className="text-sm text-ink/50">{t('الضيوف', 'Guests')}</div><div className="flex items-center gap-1 font-medium"><Users className="size-4" />{guests}</div></div>
            </div>
            {!quote.available && <p className="mt-4 rounded-xl bg-coral/10 p-3 text-sm text-coral">{t('للأسف هذه التواريخ محجوزة، اختر تواريخ أخرى', 'Sorry, these dates are booked')}</p>}
          </section>

          <section className="card p-6">
            <h2 className="text-lg font-semibold">{t('كيف تريد الدفع؟', 'Payment method')}</h2>
            <div className="mt-4 space-y-3">
              {methods.map(([k, I, label, hint]) => (
                <label key={k} className={`flex items-center gap-4 rounded-2xl border-2 p-4 transition ${!isOn(k) ? 'cursor-not-allowed border-black/5 opacity-50' : chosen === k ? 'cursor-pointer border-brand-500 bg-brand-50/50' : 'cursor-pointer border-black/5 hover:border-black/15'}`}>
                  <input type="radio" name="m" className="accent-brand-600" disabled={!isOn(k)} checked={chosen === k} onChange={() => setMethod(k)} />
                  <I className="size-5 text-brand-600" />
                  <span className="flex-1 font-medium">{label}</span>
                  <span className="text-xs text-ink/50">{isOn(k) ? hint : t('قريبًا', 'Coming soon')}</span>
                </label>
              ))}
            </div>
            <p className="mt-4 flex items-center gap-2 text-xs text-ink/50"><Lock className="size-3.5" />{demo ? t('وضع تجريبي: لا يوجد خصم حقيقي', 'Demo mode: no real charge') : t('سننقلك إلى بوابة الدفع الآمنة لإتمام العملية', 'You will be redirected to a secure payment gateway')}</p>
          </section>

          <section className="card p-6">
            <h2 className="text-lg font-semibold">{t('ملاحظات للمضيف (اختياري)', 'Notes for the host (optional)')}</h2>
            <textarea className="input mt-3 min-h-24" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('ما موعد وصولك المتوقع؟ هل لديك طلبات خاصة؟', 'Expected arrival time, special requests…')} />
          </section>

          <section className="card p-6">
            <h2 className="text-lg font-semibold">{t('سياسة الإلغاء', 'Cancellation policy')}</h2>
            <p className="mt-2 text-sm text-ink/70">{p.freeCancellation && <b className="text-mint">{t('يمكنك الإلغاء مجانًا. ', 'Free cancellation. ')}</b>}{p.cancellationPolicy}</p>
            <label className="mt-4 flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 accent-brand-600" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              {t('أوافق على شروط الحجز وسياسة الإلغاء وقوانين المكان', 'I agree to the booking terms, cancellation policy and house rules')}
            </label>
          </section>
        </div>

        <aside>
          <div className="card sticky top-24 p-6">
            <div className="flex gap-4">
              <Img src={p.images[0]} className="size-24 shrink-0 rounded-2xl" />
              <div>
                <div className="text-xs text-ink/50">{n(p.type)} · {n(p.city)}</div>
                <div className="font-semibold leading-snug">{p.title}</div>
                <div className="mt-1"><RatingPill value={p.rating} count={p.reviewsCount} dark /></div>
              </div>
            </div>
            <div className="mt-6 space-y-2.5 border-t border-black/5 pt-5 text-sm">
              <div className="flex justify-between"><span className="text-ink/70">{money(q.nightPrice)} × {nightsText(q.nights)}</span><span>{money(q.subtotal)}</span></div>
              {coupon && <div className="flex justify-between text-mint"><span>{t('خصم', 'Discount')} {coupon.code}</span><span>−{money(coupon.discount)}</span></div>}
              <div className="flex justify-between"><span className="text-ink/70">{t('رسوم الخدمة', 'Service fee')}</span><span>{money(coupon ? coupon.serviceFee : q.serviceFee)}</span></div>
              <div className="flex justify-between"><span className="text-ink/70">{t('ضريبة القيمة المضافة', 'VAT')}</span><span>{money(coupon ? coupon.vat : q.vat)}</span></div>
              {q.deposit > 0 && <div className="flex justify-between"><span className="text-ink/70">{t('التأمين (مسترد)', 'Refundable deposit')}</span><span>{money(q.deposit)}</span></div>}
              <div className="flex justify-between border-t border-black/10 pt-3 text-lg font-bold"><span>{t('المجموع', 'Total')}</span><span>{money(total)}</span></div>
            </div>
            <div className="mt-4"><CouponBox propertyId={id} checkIn={checkIn} checkOut={checkOut} value={coupon} onChange={setCoupon} /></div>
            <button className="btn-primary mt-6 w-full py-4 text-base" disabled={!agree || busy || !quote.available || !chosen} onClick={pay}>
              {busy ? <Spinner /> : <Lock className="size-4" />} {t(`ادفع ${money(total)}`, `Pay ${money(total)}`)}
            </button>
            <p className="mt-3 flex items-center justify-center gap-1 text-xs text-ink/50"><BadgeCheck className="size-4 text-mint" />{t('يتأكد حجزك بعد نجاح الدفع', 'Your booking is confirmed once payment succeeds')}</p>
          </div>
        </aside>
      </div>
    </div>
  )
}
