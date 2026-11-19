import { useMemo, useState } from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { BadgeCheck, Clock, Mail, Phone, Plus, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react'
import { Modal, Spinner } from '../components/ui'
import {
  EmptyRow, FileGrid, FileUpload, KV, Loadable, Section, StatusPill, claimStatus, docTypes, errorText, verificationStatus,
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

// ======================= Compensation claims (guest & host) =======================

function ClaimDetail({ id }) {
  const { t, money, date, time } = useLang()
  const st = useFetch(`/api/claims/${id}`, [id])
  return (
    <Loadable state={st}>
      {(c) => (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2"><b>{c.code}</b><StatusPill map={claimStatus} value={c.status} /></div>
          <KV items={[
            [t('الحجز', 'Booking'), `${c.booking.code} · ${c.booking.property.title}`],
            [t('المبلغ المطلوب', 'Requested'), money(c.amountRequested)],
            c.amountApproved != null && [t('المبلغ المقبول', 'Approved'), money(c.amountApproved)],
            [t('نهاية الحجز', 'Stay ended'), `${date(c.bookingEndAt)} ${time(c.bookingEndAt)}`],
            [t('تاريخ التقديم', 'Submitted'), `${date(c.submittedAt)} ${time(c.submittedAt)}`],
            c.decisionReason && [t('قرار الإدارة', 'Decision'), c.decisionReason],
          ]} />
          <p className="text-sm"><b>{c.reason}</b> — {c.description}</p>
          {c.items.map((i) => (
            <Section key={i.id} title={`${i.title} · ${money(i.amount)}`}>
              {i.description && <p className="mb-2 text-sm text-ink/60">{i.description}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <div><div className="mb-1 text-xs font-semibold text-ink/50">{t('قبل', 'Before')}</div><FileGrid files={i.before} small /></div>
                <div><div className="mb-1 text-xs font-semibold text-ink/50">{t('بعد', 'After')}</div><FileGrid files={i.after} small /></div>
              </div>
            </Section>
          ))}
          {c.documents.length > 0 && <Section title={t('مستندات', 'Documents')}><FileGrid files={c.documents} small /></Section>}
        </div>
      )}
    </Loadable>
  )
}

function NewClaim({ bookingId, onDone }) {
  const { t, date, time } = useLang()
  const toast = useToast()
  const el = useFetch(`/api/claims/eligibility/${bookingId}`, [bookingId])
  const [f, setF] = useState({ reason: '', description: '' })
  const [items, setItems] = useState([{ title: '', description: '', amount: '', before: [], after: [] }])
  const [docs, setDocs] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const setItem = (i, patch) => setItems(items.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  return (
    <Loadable state={el}>
      {(e) => {
        const host = e.role === 'Host'
        if (!e.eligible) return (
          <div className="rounded-2xl bg-coral/10 p-4 text-sm text-coral">
            <b>{t('لا يمكنك تقديم طلب تعويض', 'You cannot file a claim')}</b>
            <p className="mt-1">{e.reason}</p>
            {e.bookingEndAt && <p className="mt-2 text-xs">{t('نهاية الحجز:', 'Stay ended:')} {date(e.bookingEndAt)} {time(e.bookingEndAt)}{e.deadlineAt && <> · {t('آخر موعد:', 'Deadline:')} {date(e.deadlineAt)} {time(e.deadlineAt)}</>}</p>}
          </div>
        )
        return (
          <div className="space-y-3">
            {host && e.deadlineAt && (
              <div className="rounded-2xl bg-gold/15 p-3 text-sm text-amber-800">
                {t('يجب تقديم المطالبة خلال 48 ساعة من نهاية الحجز. آخر موعد:', 'Claims must be filed within 48h of the stay ending. Deadline:')} <b>{date(e.deadlineAt)} {time(e.deadlineAt)}</b>
              </div>
            )}
            <input className="input" placeholder={t('ما سبب المطالبة؟ (مثلًا: تلف أثاث)', 'Reason (e.g. damaged furniture)')} value={f.reason} onChange={(x) => setF({ ...f, reason: x.target.value })} />
            <textarea className="input min-h-20" placeholder={t('ماذا حدث؟', 'Describe what happened')} value={f.description} onChange={(x) => setF({ ...f, description: x.target.value })} />
            {items.map((it, i) => (
              <div key={i} className="rounded-2xl border border-black/10 p-3">
                <div className="flex gap-2">
                  <input className="input" placeholder={t('ما الشيء الذي تضرر؟', 'Damaged item')} value={it.title} onChange={(x) => setItem(i, { title: x.target.value })} />
                  <input className="input w-36" type="number" min="1" placeholder={t('المبلغ', 'Amount')} value={it.amount} onChange={(x) => setItem(i, { amount: x.target.value })} />
                  {items.length > 1 && <button className="btn-ghost btn-sm text-coral" onClick={() => setItems(items.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button>}
                </div>
                <input className="input mt-2" placeholder={t('تفاصيل (اختياري)', 'Details (optional)')} value={it.description} onChange={(x) => setItem(i, { description: x.target.value })} />
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div><div className="label">{t('صور/فيديو قبل الإقامة', 'Before the stay')}{host && ' *'}</div><FileUpload purpose="claim" small accept="image/*,video/*" value={it.before} onChange={(v) => setItem(i, { before: v })} /></div>
                  <div><div className="label">{t('صور/فيديو بعد الإقامة', 'After the stay')}{host && ' *'}</div><FileUpload purpose="claim" small accept="image/*,video/*" value={it.after} onChange={(v) => setItem(i, { after: v })} /></div>
                </div>
              </div>
            ))}
            <button className="btn-ghost btn-sm" onClick={() => setItems([...items, { title: '', description: '', amount: '', before: [], after: [] }])}><Plus className="size-4" />{t('إضافة بند', 'Add item')}</button>
            <div><div className="label">{t('مستندات إضافية (فواتير، عروض أسعار)', 'Extra documents (invoices, quotes)')}</div><FileUpload purpose="claim" small value={docs} onChange={setDocs} /></div>
            {err && <p className="text-sm text-coral">{err}</p>}
            <button className="btn-primary w-full" disabled={busy} onClick={async () => {
              setBusy(true); setErr(null)
              try {
                await api.post('/api/claims', {
                  bookingId, ...f, documentFileIds: docs.map((d) => d.id),
                  items: items.map((x) => ({ title: x.title, description: x.description, amount: Number(x.amount), beforeFileIds: x.before.map((d) => d.id), afterFileIds: x.after.map((d) => d.id) })),
                })
                toast(t('تم إرسال طلب التعويض', 'Claim submitted')); onDone()
              } catch (x) { setErr(x.body?.reason || errorText(x, t)) } finally { setBusy(false) }
            }}>{busy && <Spinner className="size-4" />}{t('أرسل الطلب', 'Submit claim')}</button>
          </div>
        )
      }}
    </Loadable>
  )
}

function GuestClaimsWrap({ children }) {
  const { t } = useLang()
  return <Page title={t('طلبات التعويض', 'Compensation claims')}>{children}</Page>
}
function HostClaimsWrap({ children }) {
  const { t } = useLang()
  return <div><h1 className="mb-6 text-2xl font-bold md:text-3xl">{t('طلبات التعويض', 'Compensation claims')}</h1>{children}</div>
}

/** Shared by guests (/claims) and hosts (/host/claims). */
export function Claims({ host = false }) {
  const { t, money, date } = useLang()
  const st = useFetch('/api/claims')
  const bookings = useFetch(host ? '/api/host/bookings?status=past' : '/api/bookings')
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState(null)
  const [newFor, setNewFor] = useState(params.get('booking'))
  const eligibleBookings = useMemo(() => (bookings.data || []).filter((b) => b.status !== 'Cancelled' && b.status !== 'PendingPayment'), [bookings.data])
  const Wrap = host ? HostClaimsWrap : GuestClaimsWrap
  return (
    <Wrap>
      <div className="mb-6 card flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-64 flex-1">
          <label className="label">{host ? t('اطلب تعويضًا عن أضرار في حجز', 'Claim for damage on a booking') : t('اطلب تعويضًا عن حجز', 'Claim about a booking')}</label>
          <Select className="input" value={newFor || ''} onChange={(e) => setNewFor(e.target.value || null)}>
            <option value="">{t('اختر الحجز', 'Choose a booking')}</option>
            {eligibleBookings.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.property.title} · {date(b.checkOut)}</option>)}
          </Select>
        </div>
        {host && <p className="text-xs text-ink/50">{t('يُقبل الطلب خلال 48 ساعة فقط من نهاية الحجز، ويجب إرفاق صور أو فيديو قبل وبعد لكل بند.', 'Accepted only within 48h of the stay ending, with before/after evidence for each item.')}</p>}
      </div>
      <Loadable state={st} empty={<EmptyRow text={t('لا توجد لديك طلبات تعويض', 'No claims')} />}>
        {(list) => (
          <div className="grid gap-3 md:grid-cols-2">
            {list.map((c) => (
              <button key={c.id} onClick={() => setOpen(c.id)} className="card p-4 text-start transition hover:shadow-float">
                <div className="flex items-center justify-between gap-2"><b>{c.code} · {c.reason}</b><StatusPill map={claimStatus} value={c.status} /></div>
                <div className="mt-1 text-xs text-ink/50">{c.booking} · {c.property} · {c.mine ? t(`ضد ${c.other}`, `against ${c.other}`) : t(`من ${c.other}`, `from ${c.other}`)}</div>
                <div className="mt-2 text-sm">{money(c.amountRequested)}{c.amountApproved != null && <span className="text-mint"> → {money(c.amountApproved)}</span>}</div>
              </button>
            ))}
          </div>
        )}
      </Loadable>
      <Modal open={!!open} onClose={() => setOpen(null)} wide title={t('تفاصيل الطلب', 'Claim details')}>{open && <ClaimDetail id={open} />}</Modal>
      <Modal open={!!newFor} onClose={() => { setNewFor(null); if (params.get('booking')) setParams({}) }} wide title={t('طلب تعويض جديد', 'New claim')}>
        {newFor && <NewClaim bookingId={newFor} onDone={() => { setNewFor(null); st.reload() }} />}
      </Modal>
    </Wrap>
  )
}
