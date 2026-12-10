import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Building, CheckCircle2, Clock, CreditCard, XCircle } from 'lucide-react'
import { PageLoader, Spinner } from '../components/ui'
import { errorText } from '../components/kit'
import { api } from '../lib/api'
import { useToast } from '../lib/store'
import { useLang } from '../lib/i18n'

const POLL_MS = 3000
const MAX_POLLS = 20

function Shell({ icon, tone, title, text, children }) {
  return (
    <div className="mx-auto max-w-xl px-4 py-16 text-center">
      <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 200 }} className={`mx-auto grid size-24 place-items-center rounded-full text-white shadow-float ${tone}`}>{icon}</motion.div>
      <h1 className="mt-6 text-3xl font-bold">{title}</h1>
      {text && <p className="mt-2 leading-7 text-ink/60">{text}</p>}
      {children}
    </div>
  )
}

function BankInstructions({ payment: p, onSaved }) {
  const { t, money, date, time } = useLang()
  const toast = useToast()
  const [reference, setReference] = useState(p.transferReference || '')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { onSaved(await api.post(`/api/payments/${p.id}/bank-reference`, { reference })); toast(t('تم استلام مرجع التحويل', 'Transfer reference received')) }
    catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(false) }
  }
  const rows = [[t('البنك', 'Bank'), p.bank.bankName], [t('اسم الحساب', 'Account name'), p.bank.accountName], ['IBAN', p.bank.iban], [t('المبلغ', 'Amount'), money(p.amount)], [t('رقم الحجز', 'Booking'), p.bookingCode]]
  return (
    <Shell icon={<Building className="size-11" />} tone="bg-gradient-to-br from-brand-400 to-brand-700" title={t('حوّل المبلغ لتأكيد حجزك', 'Transfer the amount to confirm your booking')}
      text={t(`التواريخ محجوزة لك حتى ${date(p.expiresAt)} ${time(p.expiresAt)}.`, `Your dates are held until ${date(p.expiresAt)} ${time(p.expiresAt)}.`)}>
      <dl className="card mt-8 divide-y divide-black/5 p-2 text-start text-sm">
        {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 p-3"><dt className="text-ink/55">{k}</dt><dd className="break-all font-semibold" dir="ltr">{v}</dd></div>)}
      </dl>
      <label className="mt-6 block text-start text-sm font-semibold" htmlFor="transfer-ref">{t('مرجع التحويل', 'Transfer reference')}</label>
      <input id="transfer-ref" className="input mt-2" dir="ltr" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
      <button type="button" className="btn-primary mt-4 w-full py-3.5" disabled={!reference.trim() || busy} onClick={save}>{busy && <Spinner className="size-4" />}{t('تم تحويل المبلغ', 'I have transferred')}</button>
      {p.transferReference && <p className="mt-3 flex items-center justify-center gap-1.5 text-sm text-ink/60"><Clock className="size-4" />{t('بانتظار تأكيد الإدارة لوصول التحويل', 'Waiting for the team to confirm your transfer')}</p>}
    </Shell>
  )
}

/** Where guests land after a gateway, and where bank-transfer guests find their instructions. */
const methodNames = { Card: ['بطاقة ائتمانية / مدى', 'card / mada'], ApplePay: ['Apple Pay', 'Apple Pay'], Tamara: ['تمارا', 'Tamara'], Tabby: ['تابي', 'Tabby'] }

export default function PaymentResult() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { t, money } = useLang()
  const [payment, setPayment] = useState(null)
  const [failed, setFailed] = useState(false)
  const [polls, setPolls] = useState(0)
  const cancelled = params.get('cancelled') === '1'

  const load = useCallback(() => api.get(`/api/payments/${id}`).then(setPayment).catch(() => setFailed(true)), [id])
  useEffect(() => {
    if (cancelled) api.post(`/api/payments/${id}/abandon`).then(setPayment).catch(() => setFailed(true))
    else load()
  }, [id, cancelled, load])
  const waiting = payment?.status === 'Pending' && payment.provider !== 'bank'
  useEffect(() => {
    if (!waiting || polls >= MAX_POLLS) return undefined
    const timer = setTimeout(() => { load(); setPolls((n) => n + 1) }, POLL_MS)
    return () => clearTimeout(timer)
  }, [waiting, polls, load])

  if (failed) return <Shell icon={<XCircle className="size-11" />} tone="bg-coral" title={t('لم نعثر على عملية الدفع', 'Payment not found')}><Link to="/bookings" className="btn-primary mt-8">{t('عرض حجوزاتي', 'View my bookings')}</Link></Shell>
  if (!payment) return <PageLoader />

  if (payment.status === 'Paid') {
    return (
      <Shell icon={<CheckCircle2 className="size-12" />} tone="bg-gradient-to-br from-mint to-emerald-600" title={t('تم تأكيد حجزك! 🎉', 'Your booking is confirmed! 🎉')} text={t(`رقم حجزك ${payment.bookingCode} · المبلغ ${money(payment.amount)}`, `Booking ${payment.bookingCode} · ${money(payment.amount)}`)}>
        <div className="mt-8 flex justify-center gap-3"><Link to="/bookings" className="btn-primary">{t('عرض حجوزاتي', 'View my bookings')}</Link><Link to="/" className="btn-ghost">{t('الرئيسية', 'Home')}</Link></div>
      </Shell>
    )
  }
  if (payment.provider === 'bank' && payment.status === 'Pending') return <BankInstructions payment={payment} onSaved={setPayment} />
  if (payment.status === 'Pending') {
    return (
      <Shell icon={<CreditCard className="size-11" />} tone="bg-gradient-to-br from-brand-400 to-brand-700" title={t('جارٍ التحقق من عملية الدفع…', 'Checking your payment…')} text={t('لا تغلق الصفحة، سيتم تحديثها تلقائيًا.', 'Keep this page open. It updates by itself.')}>
        {payment.redirectUrl && <a href={payment.redirectUrl} className="btn-primary mt-8">{t('أكمل الدفع', 'Continue payment')}</a>}
      </Shell>
    )
  }
  return (
    <Shell icon={<XCircle className="size-11" />} tone="bg-coral" title={payment.status === 'Refunded' ? t('تم رد المبلغ', 'Your payment was refunded') : t('لم يكتمل الدفع', 'Payment was not completed')}
      text={payment.status === 'Refunded' ? t('انتهت مهلة الحجز قبل وصول الدفع، وتم رد المبلغ.', 'The booking expired before payment arrived, so the amount was returned.') : t('لم يُخصم أي مبلغ، وأصبحت التواريخ متاحة مجددًا. يمكنك الحجز من جديد.', 'You were not charged and the dates were released. You can book again.')}>
      <div className="mt-8 flex justify-center gap-3">
        {payment.propertyId && <Link to={`/property/${payment.propertyId}`} className="btn-primary">{t('احجز من جديد', 'Book again')}</Link>}
        <Link to="/bookings" className="btn-ghost">{t('عرض حجوزاتي', 'View my bookings')}</Link>
      </div>
    </Shell>
  )
}

/** Stand-in for a gateway's hosted page. The API only allows it on a developer machine in demo mode. */
export function PaymentDemo() {
  const { id } = useParams()
  const nav = useNavigate()
  const { t, money } = useLang()
  const toast = useToast()
  const [payment, setPayment] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.get(`/api/payments/${id}`).then(setPayment).catch(() => nav('/bookings')) }, [id, nav])
  const finish = async (paid) => {
    setBusy(true)
    try { await api.post(`/api/payments/${id}/demo`, { paid }); nav(`/payment/${id}`, { replace: true }) }
    catch (e) { toast(errorText(e, t), 'error'); setBusy(false) }
  }
  if (!payment) return <PageLoader />
  return (
    <Shell icon={<CreditCard className="size-11" />} tone="bg-gradient-to-br from-gold to-amber-600" title={t('بوابة دفع تجريبية', 'Demo payment gateway')} text={t(`لا يوجد خصم حقيقي. المبلغ ${money(payment.amount)} عن طريق ${methodNames[payment.method]?.[0] || payment.method}.`, `No real charge. ${money(payment.amount)} by ${methodNames[payment.method]?.[1] || payment.method}.`)}>
      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        <button type="button" className="btn-primary py-3.5" disabled={busy} onClick={() => finish(true)}>{t('نجاح الدفع', 'Simulate success')}</button>
        <button type="button" className="btn-ghost py-3.5" disabled={busy} onClick={() => finish(false)}>{t('فشل الدفع', 'Simulate failure')}</button>
      </div>
    </Shell>
  )
}
