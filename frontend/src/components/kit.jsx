import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, ChevronLeft, ChevronRight, FileText, Paperclip, PlayCircle, RotateCw, Trash2, X } from 'lucide-react'
import { Modal, PageLoader, Spinner } from './ui'
import { api } from '../lib/api'
import { useLang } from '../lib/i18n'

/** Arabic/English text for the error codes the API returns. */
const errors = {
  reason_required: ['يجب كتابة السبب', 'A reason is required'],
  invalid_files: ['الملفات غير صالحة', 'Invalid files'],
  file_type_not_allowed: ['نوع الملف غير مدعوم (الصور وملفات PDF والفيديو فقط)', 'File type not allowed (images, PDF, video)'],
  file_too_large: ['حجم الملف كبير جدًا', 'File too large'],
  upload_rejected: ['تعذّر قبول الملفات', 'Files rejected'],
  ticket_closed: ['الطلب مغلق', 'Ticket is closed'],
  message_required: ['اكتب رسالة', 'Write a message'],
  subject_and_message_required: ['اكتب الموضوع والرسالة', 'Subject and message are required'],
  already_verified: ['حسابك موثّق مسبقًا', 'Already verified'],
  hidden_by_admin: ['الإدارة أخفت هذه الوحدة، ولا تظهر إلا بموافقتها. عدّلها ثم تواصل مع الدعم.', 'The admin hid this unit; only the admin can show it again.'],
  not_approved: ['الوحدة لم تُعتمد بعد من الإدارة', 'The unit is not approved yet'],
  already_pending: ['لديك طلب قيد المراجعة', 'A request is already under review'],
  document_expired: ['المستند منتهي', 'Document expired'],
  document_required: ['ارفع صورة الهوية', 'Upload the document'],
  missing_fields: ['أكمل البيانات المطلوبة', 'Fill in the required fields'],
  already_decided: ['صدر القرار مسبقًا', 'Already decided'],
  cancellation_not_allowed: ['سياسة الإلغاء لهذه الوحدة صارمة: لا يمكن إلغاء الحجز أو تغيير موعده', 'This unit has a strict policy: the booking can’t be cancelled or changed'],
  stay_started: ['الإقامة بدأت بالفعل', 'The stay has already started'],
  cannot_change_self: ['لا يمكنك تعديل حسابك من هنا', 'You cannot change your own account'],
  cannot_delete_admin: ['لا يمكن حذف حساب مسؤول', 'Admin accounts cannot be deleted'],
  has_active_bookings: ['توجد حجوزات حالية أو قادمة', 'There are active or upcoming bookings'],
  has_open_claims: ['توجد طلبات تعويض مفتوحة', 'There are open claims'],
  has_balance: ['يوجد رصيد مالي لم تتم تسويته', 'There is an unsettled balance'],
  has_bookings: ['توجد حجوزات سابقة على الوحدة: يمكنك إخفاؤها بدلًا من حذفها', 'The unit has bookings: hide it instead'],
  cannot_cancel: ['لا يمكن إلغاء هذا الحجز في حالته الحالية', 'This booking cannot be cancelled now'],
  nothing_to_release: ['لا يوجد تأمين للإفراج عنه', 'No deposit to release'],
  claim_window_open: ['لم تنتهِ مهلة مطالبات المالك (48 ساعة) بعد', 'The host claim window (48h) is still open'],
  claim_open: ['يوجد طلب تعويض من المالك قيد المراجعة', 'A host claim is under review'],
  invalid_rule: ['القاعدة غير صحيحة (النسب من 0 إلى 100)', 'Invalid rule (percentages 0–100)'],
  duplicate_rule: ['توجد قاعدتان للطرف نفسه والساعات نفسها', 'Two rules with the same party and hours'],
  name_required: ['اكتب الاسم', 'Name is required'],
  in_use: ['مستخدمة ولا يمكن حذفها', 'In use, cannot delete'],
  invalid_amount: ['المبلغ غير صحيح', 'Invalid amount'],
  exceeds_balance: ['المبلغ أكبر من الرصيد المتاح', 'Amount exceeds the available balance'],
  invalid_transition: ['لا يمكن نقله إلى هذه الحالة', 'Invalid status change'],
  reference_required: ['اكتب مرجع التحويل البنكي', 'Enter the bank reference'],
  not_enough_images: ['الصور أقل من العدد المطلوب', 'Not enough photos'],
  permit_required: ['يجب رفع تصريح الوحدة', 'The unit permit is required'],
  invalid_policy: ['سياسة الإلغاء غير صحيحة', 'Invalid cancellation policy'],
  claim_window_expired: ['انتهت مهلة المطالبة (48 ساعة بعد نهاية الحجز)', 'Claim window expired (48h after the stay)'],
  before_after_evidence_required: ['يحتاج كل بند إلى صورة أو فيديو قبل وبعد', 'Each item needs before and after evidence'],
  items_required: ['أضف بندًا واحدًا على الأقل مع مبلغه', 'Add at least one item with an amount'],
  claim_already_open: ['لديك طلب مفتوح على هذا الحجز', 'You already have an open claim for this booking'],
  stay_not_started: ['لم تبدأ الإقامة بعد', 'The stay has not started'],
  booking_not_stayed: ['الحجز ملغي أو لم يتم دفعه', 'Booking cancelled or unpaid'],
  verification_required: ['يجب توثيق هويتك قبل الحجز', 'Verify your identity before booking'],
  not_completed: ['لم ينتهِ الحجز بعد', 'The booking is not completed'],
  already_rated: ['تم التقييم مسبقًا', 'Already rated'],
  invalid_assignee: ['المسؤول غير صحيح', 'Invalid assignee'],
}

export function errorText(e, t) {
  const code = e?.code || e?.message
  if (errors[code]) return t(...errors[code])
  if (e?.status === 403) return t('ليست لديك صلاحية', 'Not allowed')
  if (e?.status === 404) return t('غير موجود', 'Not found')
  return t('حدث خطأ، حاول مرة أخرى', 'Something went wrong, try again')
}

export function ErrorState({ error, onRetry }) {
  const { t } = useLang()
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl border border-coral/20 bg-coral/5 px-6 py-10 text-center">
      <AlertTriangle className="size-8 text-coral" />
      <div className="font-semibold">{t('تعذّر تحميل البيانات', 'Could not load data')}</div>
      <div className="text-sm text-ink/60">{errorText(error, t)}</div>
      {onRetry && <button className="btn-ghost btn-sm" onClick={onRetry}><RotateCw className="size-4" />{t('حاول مرة أخرى', 'Retry')}</button>}
    </div>
  )
}

/** Renders loading / error / empty / content for a useFetch() result. */
export function Loadable({ state, empty, isEmpty, children }) {
  if (state.loading && !state.data) return <PageLoader />
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />
  const d = state.data
  const blank = isEmpty ? isEmpty(d) : Array.isArray(d) ? d.length === 0 : d?.items ? d.items.length === 0 : !d
  if (blank && empty) return empty
  return children(d)
}

export function EmptyRow({ text }) {
  return <div className="rounded-3xl border border-dashed border-black/10 bg-white/60 px-6 py-12 text-center text-sm text-ink/45">{text}</div>
}

export function Pager({ page, total, pageSize, onChange }) {
  const { t, num } = useLang()
  const pages = Math.max(1, Math.ceil((total || 0) / (pageSize || 20)))
  if (!total) return null
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-ink/60">
      <span>{t(`${num(total)} نتيجة`, `${num(total)} results`)}</span>
      <div className="flex items-center gap-2">
        <button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => onChange(page - 1)}><ChevronRight className="size-4 ltr:rotate-180" /></button>
        <span>{num(page)} / {num(pages)}</span>
        <button className="btn-ghost btn-sm" disabled={page >= pages} onClick={() => onChange(page + 1)}><ChevronLeft className="size-4 ltr:rotate-180" /></button>
      </div>
    </div>
  )
}

export function useDebounced(value, ms = 350) {
  const [v, setV] = useState(value)
  useEffect(() => { const h = setTimeout(() => setV(value), ms); return () => clearTimeout(h) }, [value, ms])
  return v
}

/** Side panel for record details. */
export function Drawer({ open, onClose, title, children, wide }) {
  const { ar } = useLang()
  const off = ar ? '-100%' : '100%'
  useEffect(() => {
    if (!open) return
    const h = (e) => e.key === 'Escape' && onClose?.()
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [open, onClose])
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[1400] bg-ink/40 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
          <motion.aside initial={{ x: off }} animate={{ x: 0 }} exit={{ x: off }} transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            className={`absolute inset-y-0 end-0 flex w-full flex-col bg-sand shadow-float ${wide ? 'max-w-4xl' : 'max-w-2xl'}`}>
            <div className="flex items-center justify-between gap-3 border-b border-black/5 bg-white px-5 py-4">
              <h3 className="text-lg font-semibold">{title}</h3>
              <button onClick={onClose} className="rounded-full p-2 hover:bg-black/5" aria-label="close"><X className="size-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">{children}</div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export function Section({ title, children, action, className = '' }) {
  return (
    <div className={`card p-5 ${className}`}>
      {(title || action) && <div className="mb-3 flex items-center justify-between gap-2"><h4 className="font-semibold">{title}</h4>{action}</div>}
      {children}
    </div>
  )
}

export function KV({ items }) {
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      {items.filter(Boolean).map(([k, v], i) => (
        <div key={i} className="flex justify-between gap-3 border-b border-black/5 py-1.5">
          <dt className="text-ink/50">{k}</dt><dd className="text-end font-medium">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Timeline({ items }) {
  const { t, date, time } = useLang()
  if (!items?.length) return <p className="text-sm text-ink/40">{t('لا يوجد سجل', 'No history')}</p>
  return (
    <ol className="space-y-3 border-s-2 border-brand-100 ps-4">
      {items.map((h, i) => (
        <li key={i} className="relative text-sm">
          <span className="absolute -start-[1.4rem] top-1.5 size-2.5 rounded-full bg-brand-500" />
          <div className="font-medium">{h.summary || h.action}</div>
          <div className="text-xs text-ink/45">{h.actorName} · {date(h.createdAt)} {time(h.createdAt)}</div>
        </li>
      ))}
    </ol>
  )
}

/** Private file thumbnails (signed links from the API). */
export function FileGrid({ files, onRemove, small }) {
  const { t } = useLang()
  if (!files?.length) return <p className="text-sm text-ink/40">{t('لا توجد ملفات', 'No files')}</p>
  const size = small ? 'size-20' : 'size-28'
  return (
    <div className="flex flex-wrap gap-2">
      {files.filter(Boolean).map((f) => (
        <div key={f.id} className={`group relative ${size} overflow-hidden rounded-2xl border border-black/10 bg-white`}>
          <a href={f.url} target="_blank" rel="noreferrer" className="block size-full" title={f.fileName}>
            {f.contentType?.startsWith('image/') ? <img src={f.url} alt={f.fileName} className="size-full object-cover" />
              : f.contentType?.startsWith('video/') ? <div className="relative size-full"><video src={f.url} className="size-full object-cover" muted preload="metadata" /><PlayCircle className="absolute inset-0 m-auto size-8 text-white drop-shadow" /></div>
              : <div className="flex size-full flex-col items-center justify-center gap-1 p-2 text-center text-[10px] text-ink/60"><FileText className="size-7 text-brand-600" /><span className="line-clamp-2 break-all">{f.fileName}</span></div>}
          </a>
          {onRemove && <button type="button" onClick={() => onRemove(f)} className="absolute end-1 top-1 rounded-full bg-white/90 p-1 text-coral shadow"><Trash2 className="size-3.5" /></button>}
        </div>
      ))}
    </div>
  )
}

/** Uploads to the private store (/api/files) and keeps a list of {id, url, contentType, fileName}. */
export function FileUpload({ purpose, value = [], onChange, accept = 'image/*,application/pdf', label, max = 10, small }) {
  const { t } = useLang()
  const ref = useRef()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const pick = async (list) => {
    if (!list?.length) return
    setBusy(true); setErr('')
    try {
      const r = await api.uploadPrivate([...list].slice(0, max - value.length), purpose)
      onChange([...value, ...r.files])
      if (r.errors?.length) setErr(r.errors.map((x) => `${x.name}: ${errorText({ code: x.error }, t)}`).join(' · '))
    } catch (e) {
      setErr(errorText({ code: e.body?.errors?.[0]?.error || e.code }, t))
    } finally { setBusy(false); if (ref.current) ref.current.value = '' }
  }
  return (
    <div className="space-y-2">
      <FileGrid files={value} small={small} onRemove={(f) => onChange(value.filter((x) => x.id !== f.id))} />
      {value.length < max && (
        <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => ref.current?.click()}>
          {busy ? <Spinner className="size-4" /> : <Paperclip className="size-4" />}{label || t('أرفق ملفات', 'Attach files')}
        </button>
      )}
      <input ref={ref} type="file" multiple accept={accept} className="hidden" onChange={(e) => pick(e.target.files)} />
      {err && <p className="text-xs text-coral">{err}</p>}
    </div>
  )
}

/** Confirmation dialog that collects a mandatory (or optional) reason. */
export function ReasonModal({ open, onClose, title, text, onSubmit, required = true, confirmText, danger, children }) {
  const { t } = useLang()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { if (open) { setReason(''); setErr('') } }, [open])
  return (
    <Modal open={open} onClose={onClose} title={title}>
      {text && <p className="mb-3 text-sm text-ink/70">{text}</p>}
      {children}
      <label className="label">{t('السبب', 'Reason')}{required && ' *'}</label>
      <textarea className="input min-h-24" value={reason} onChange={(e) => setReason(e.target.value)} />
      {err && <p className="mt-2 text-sm text-coral">{err}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>{t('رجوع', 'Back')}</button>
        <button className={danger ? 'btn bg-coral text-white' : 'btn-primary'} disabled={busy || (required && !reason.trim())}
          onClick={async () => {
            setBusy(true); setErr('')
            try { await onSubmit(reason.trim()); onClose() } catch (e) { setErr(errorText(e, t)) } finally { setBusy(false) }
          }}>
          {busy && <Spinner className="size-4" />}{confirmText || t('أكّد', 'Confirm')}
        </button>
      </div>
    </Modal>
  )
}

/** Small colored pill with explicit text (for statuses whose wording differs per section). */
export function Pill({ tone = 'gray', children }) {
  const c = {
    gray: 'bg-black/5 text-black/60', blue: 'bg-brand-50 text-brand-700', green: 'bg-mint/10 text-mint', amber: 'bg-gold/15 text-amber-700', red: 'bg-coral/10 text-coral',
  }[tone]
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${c}`}>{children}</span>
}

export const ticketStatus = {
  Open: ['مفتوح', 'Open', 'amber'], InProgress: ['قيد المعالجة', 'In progress', 'blue'], Answered: ['بانتظار رد المستخدم', 'Awaiting user', 'blue'],
  Resolved: ['تم الحل', 'Resolved', 'green'], Closed: ['مغلق', 'Closed', 'gray'],
}
export const ticketCategory = {
  Booking: ['حجز', 'Booking'], Payment: ['الدفع والاسترجاع', 'Payment & refunds'], Property: ['المكان', 'Property'], Account: ['الحساب', 'Account'],
  Compensation: ['تعويض', 'Compensation'], Technical: ['مشكلة تقنية', 'Technical'], Other: ['أخرى', 'Other'],
}
export const ticketPriority = { Low: ['منخفضة', 'Low', 'gray'], Normal: ['عادية', 'Normal', 'blue'], High: ['عالية', 'High', 'amber'], Urgent: ['عاجلة', 'Urgent', 'red'] }
export const verificationStatus = {
  Unverified: ['غير موثّق', 'Not verified', 'gray'], Pending: ['تحت المراجعة', 'Under review', 'amber'], Verified: ['موثق', 'Verified', 'green'], Rejected: ['مرفوض', 'Rejected', 'red'],
  Approved: ['مقبول', 'Approved', 'green'],
}
export const claimStatus = {
  UnderReview: ['تحت المراجعة', 'Under review', 'amber'], NeedsInfo: ['مطلوب معلومات إضافية', 'More info needed', 'amber'], Approved: ['مقبول', 'Approved', 'green'], PartiallyApproved: ['قُبل جزئيًا', 'Partially approved', 'blue'], Rejected: ['مرفوض', 'Rejected', 'red'],
}
export const transferStatus = {
  Pending: ['ينتظر', 'Pending', 'amber'], Processing: ['جاري', 'Processing', 'blue'], Paid: ['تم التحويل', 'Paid', 'green'], Failed: ['فشل', 'Failed', 'red'], Cancelled: ['ملغي', 'Cancelled', 'gray'],
}
export const cancelledBy = { Guest: ['الضيف', 'Guest'], Host: ['المالك', 'Host'], Platform: ['المنصة', 'Platform'] }
export const docTypes = { NationalId: ['هوية وطنية', 'National ID'], Iqama: ['إقامة', 'Iqama'], Passport: ['جواز سفر', 'Passport'], GccId: ['هوية خليجية', 'GCC ID'] }

export function StatusPill({ map, value }) {
  const { t } = useLang()
  const m = map[value]
  return <Pill tone={m?.[2] || 'gray'}>{m ? t(m[0], m[1]) : value}</Pill>
}

/** Cancel a booking: shows the refund the admin-defined policy gives right now, then cancels through `url`. */
export function CancelDialog({ booking, open, onClose, onDone, url, reasonRequired }) {
  const { t, money } = useLang()
  const [p, setP] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    if (!open || !booking) return
    setP(null); setErr(null)
    api.get(`/api/bookings/${booking.id}/cancel-preview`).then(setP).catch(setErr)
  }, [open, booking])
  return (
    <ReasonModal open={open} onClose={onClose} danger required={reasonRequired} title={t('هل تريد إلغاء الحجز؟', 'Cancel booking?')}
      confirmText={t('نعم، إلغاء الحجز', 'Yes, cancel')}
      onSubmit={async (reason) => { const r = await api.post(url, { reason }); onDone?.(r) }}>
      {err ? <p className="mb-3 text-sm text-coral">{errorText(err, t)}</p> : !p ? <div className="mb-3"><Spinner /></div> : (
        <div className="mb-4 space-y-1.5 rounded-2xl bg-sand p-4 text-sm">
          <div className="text-xs text-ink/60">{p.ruleText}</div>
          <div className="flex justify-between font-semibold"><span>{t('المبلغ المسترد للضيف', 'Refund to guest')}</span><span className="text-mint">{money(p.refund)}</span></div>
          {p.penalty > 0 && <div className="flex justify-between text-coral"><span>{t('غرامة الإلغاء على المالك', 'Host cancellation penalty')}</span><span>{money(p.penalty)}</span></div>}
          {p.compensation > 0 && <div className="flex justify-between"><span>{t('تعويض للطرف الآخر', 'Compensation to the other party')}</span><span>{money(p.compensation)}</span></div>}
        </div>
      )}
    </ReasonModal>
  )
}
