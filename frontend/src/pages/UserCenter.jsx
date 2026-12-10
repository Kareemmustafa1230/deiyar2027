import { useState } from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { BadgeCheck, Clock, Mail, Phone, ShieldAlert, ShieldCheck } from 'lucide-react'
import { Spinner } from '../components/ui'
import {
  FileUpload, KV, Loadable, StatusPill, docTypes, errorText, verificationStatus,
} from '../components/kit'
import { api } from '../lib/api'
import { useAuth, useFetch, useToast } from '../lib/store'
import { useLang } from '../lib/i18n'
import Select from '../components/Select'
import SupportChat from '../components/SupportChat'

const Page = ({ title, subtitle, children, action }) => (
  <div className="mx-auto max-w-6xl px-4 py-8 md:px-6">
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="text-3xl font-bold">{title}</h1>{subtitle && <p className="mt-1 text-ink/55">{subtitle}</p>}</div>
      {action}
    </div>
    {children}
  </div>
)

// ======================= Support =======================

const SUPPORT_HOME = { Host: '/host/support', Provider: '/provider/support' }

export function Support() {
  const { t } = useLang()
  const { user } = useAuth()
  const { pathname, search } = useLocation()
  const [params] = useSearchParams()
  const bookingId = params.get('booking')
  const home = SUPPORT_HOME[user?.role]
  const bookings = useFetch(bookingId ? (user?.role === 'Host' ? '/api/host/bookings' : '/api/bookings') : null, [bookingId, user?.role])
  const code = bookings.data?.find((b) => b.id === bookingId)?.code
  if (user?.role === 'Admin') return <Navigate to="/admin/tickets" replace />
  if (home && pathname !== home) return <Navigate to={home + search} replace />
  return (
    <div className={home ? '' : 'mx-auto max-w-4xl px-4 py-6 md:px-6'}>
      <div className="card h-[calc(100dvh-11rem)] min-h-[480px] overflow-hidden">
        <SupportChat bookingId={code ? bookingId : null} draft={code ? t(`بخصوص الحجز ${code}: `, `About booking ${code}: `) : ''} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm text-ink/55">
        <a href="mailto:Info@deiyar.com" className="flex items-center gap-1.5 hover:text-ink"><Mail className="size-4" />Info@deiyar.com</a>
        <a href="tel:+966556600279" dir="ltr" className="flex items-center gap-1.5 hover:text-ink"><Phone className="size-4" />+966 55 660 0279</a>
      </div>
    </div>
  )
}

// ======================= Identity verification =======================

export function Verification() {
  const { t, date } = useLang()
  const toast = useToast()
  const { refresh } = useAuth()
  const st = useFetch('/api/verification')
  const [f, setF] = useState({ documentType: 'NationalId', documentNumber: '', fullNameOnDocument: '', birthDate: '', expiryDate: '', nationality: '' })
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  return (
    <Page title={t('توثيق الهوية', 'Identity verification')} subtitle={t('ارفع صورة هويتك لنراجعها ونطابقها مع بيانات حسابك', 'Upload your ID to be reviewed against your account details')}>
      <Loadable state={st}>
        {(d) => (
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="card p-6 lg:col-span-1">
              <div className="mb-3 flex items-center gap-3">
                {d.status === 'Verified' ? <BadgeCheck className="size-10 text-mint" /> : d.status === 'Rejected' ? <ShieldAlert className="size-10 text-coral" /> : d.status === 'Pending' ? <Clock className="size-10 text-amber-600" /> : <ShieldCheck className="size-10 text-ink/30" />}
                <div><div className="text-sm text-ink/50">{t('وضع حسابك', 'Account status')}</div><StatusPill map={verificationStatus} value={d.status} /></div>
              </div>
              {d.last && (
                <KV items={[
                  [t('نوع الهوية', 'Document'), t(...docTypes[d.last.documentType])],
                  [t('الرقم', 'Number'), <span dir="ltr">{d.last.number}</span>],
                  [t('تاريخ الإرسال', 'Submitted'), date(d.last.submittedAt)],
                  d.last.reviewedAt && [t('تاريخ المراجعة', 'Reviewed'), date(d.last.reviewedAt)],
                ]} />
              )}
              {d.status === 'Rejected' && d.last?.reason && <div className="mt-4 rounded-2xl bg-coral/10 p-3 text-sm text-coral"><b>{t('سبب الرفض:', 'Reason:')}</b> {d.last.reason}</div>}
              <p className="mt-4 text-xs leading-6 text-ink/50">{t('مستنداتك محفوظة لدينا بسرية، ولا يطّلع عليها إلا فريق المراجعة.', 'Your documents are stored privately and only seen by the review team.')}</p>
            </div>
            {(d.status === 'Unverified' || d.status === 'Rejected') ? (
              <div className="card space-y-3 p-6 lg:col-span-2">
                <h2 className="text-lg font-semibold">{d.status === 'Rejected' ? t('إعادة إرسال التوثيق', 'Resubmit') : t('بيانات الهوية', 'Document details')}</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div><label className="label">{t('نوع الهوية', 'Document type')}</label>
                    <Select className="input" value={f.documentType} onChange={(e) => setF({ ...f, documentType: e.target.value })}>{Object.entries(docTypes).map(([k, v]) => <option key={k} value={k}>{t(...v)}</option>)}</Select></div>
                  <div><label className="label">{t('رقم الهوية', 'Document number')} *</label><input className="input" dir="ltr" value={f.documentNumber} onChange={(e) => setF({ ...f, documentNumber: e.target.value })} /></div>
                  <div className="sm:col-span-2"><label className="label">{t('الاسم كما في الهوية', 'Name as on the document')} *</label><input className="input" value={f.fullNameOnDocument} onChange={(e) => setF({ ...f, fullNameOnDocument: e.target.value })} /></div>
                  <div><label className="label">{t('تاريخ ميلادك', 'Date of birth')}</label><input type="date" className="input" value={f.birthDate} onChange={(e) => setF({ ...f, birthDate: e.target.value })} /></div>
                  <div><label className="label">{t('تنتهي في', 'Expiry date')}</label><input type="date" className="input" value={f.expiryDate} onChange={(e) => setF({ ...f, expiryDate: e.target.value })} /></div>
                  <div><label className="label">{t('جنسيتك', 'Nationality')}</label><input className="input" value={f.nationality} onChange={(e) => setF({ ...f, nationality: e.target.value })} /></div>
                </div>
                <div><label className="label">{t('صورة الهوية (الوجهان الأمامي والخلفي)', 'Document photos (front and back)')} *</label>
                  <FileUpload purpose="identity" value={files} onChange={setFiles} accept="image/*,application/pdf" max={4} label={t('ارفع صورة الهوية', 'Upload document')} /></div>
                <button className="btn-primary" disabled={busy || !f.documentNumber || !f.fullNameOnDocument || !files.length} onClick={async () => {
                  setBusy(true)
                  try {
                    await api.post('/api/verification', { ...f, birthDate: f.birthDate || null, expiryDate: f.expiryDate || null, fileIds: files.map((x) => x.id) })
                    toast(t('تم إرسال طلب التوثيق', 'Verification submitted')); st.reload(); refresh?.()
                  } catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(false) }
                }}>{busy && <Spinner className="size-4" />}{t('إرسال للمراجعة', 'Submit for review')}</button>
              </div>
            ) : (
              <div className="card grid place-items-center p-10 text-center lg:col-span-2">
                <div>
                  <div className="text-lg font-semibold">{d.status === 'Verified' ? t('حسابك موثق ✅', 'Your account is verified ✅') : t('طلبك قيد المراجعة', 'Your request is under review')}</div>
                  <p className="mt-1 text-sm text-ink/55">{d.status === 'Pending' && t('سيصلك إشعار فور صدور القرار.', 'You will be notified of the decision.')}</p>
                </div>
              </div>
            )}
          </div>
        )}
      </Loadable>
    </Page>
  )
}

