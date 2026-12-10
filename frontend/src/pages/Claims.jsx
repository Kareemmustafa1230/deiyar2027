import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowRight, Check, ChevronLeft, CircleAlert, Clock, FileText, Gavel, Hourglass, ImagePlus, MessageSquareText, Paperclip, PlayCircle,
  Plus, Send, ShieldAlert, Trash2, UploadCloud, X,
} from 'lucide-react'
import { Img, Spinner } from '../components/ui'
import { EmptyRow, Loadable, StatusPill, claimStatus, errorText, Pager } from '../components/kit'
import { api } from '../lib/api'
import { useAuth, useFetch, useToast, usePagedTable } from '../lib/store'
import { useLang } from '../lib/i18n'

const HOST_WINDOW_HOURS = 48
const MAX_FILES = 20
const HOST_TYPES = [
  ['تلف في الأثاث', 'Damaged furniture'], ['تلف في الأجهزة', 'Damaged appliances'], ['كسر أو تلف في المبنى', 'Damage to the building'],
  ['أغراض مفقودة', 'Missing items'], ['تنظيف إضافي مطلوب', 'Extra cleaning needed'], ['مخالفة قواعد المكان', 'House rules broken'], ['أخرى', 'Other'],
]
const GUEST_TYPES = [
  ['المكان لا يطابق الوصف', 'Not as described'], ['مشكلة في النظافة', 'Cleanliness problem'], ['عطل في المرافق', 'Something broken'],
  ['لم أتمكن من الدخول', 'Couldn’t get in'], ['أخرى', 'Other'],
]

/** When the host's 48-hour claim window for a stay closes (check-out date + time, Saudi time). */
const stayEnd = (b) => new Date(`${b.checkOut}T${b.property?.checkOutTime || '12:00'}:00+03:00`)
const stayStart = (b) => new Date(`${b.checkIn}T${b.property?.checkInTime || '16:00'}:00+03:00`)
function windowState(b, host) {
  if (b.status === 'Cancelled' || b.status === 'PendingPayment') return { ok: false, kind: 'invalid' }
  if (!host) return { ok: true }
  const now = Date.now()
  const deadline = new Date(stayEnd(b).getTime() + HOST_WINDOW_HOURS * 3600e3)
  if (now < stayStart(b).getTime()) return { ok: false, kind: 'early' }
  if (now > deadline.getTime()) return { ok: false, kind: 'expired', deadline }
  return { ok: true, deadline }
}

const isVideo = (f) => f.contentType?.startsWith('video/')
const isImage = (f) => f.contentType?.startsWith('image/')

/** Photos open full screen; videos play in place. */
function MediaGallery({ files, onRemove, compact }) {
  const { t } = useLang()
  const [view, setView] = useState(null)
  const list = (files || []).filter(Boolean)
  if (!list.length) return null
  const size = compact ? 'size-24' : 'aspect-square w-full'
  return (
    <>
      <div className={compact ? 'flex flex-wrap gap-2' : 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4'}>
        {list.map((f) => (
          <div key={f.id} className={`group relative overflow-hidden rounded-2xl border border-black/10 bg-black/[.03] ${size}`}>
            {isImage(f) ? (
              <button type="button" onClick={() => setView(f)} className="block size-full"><img src={f.url} alt={f.fileName} className="size-full object-cover" /></button>
            ) : isVideo(f) ? (
              compact
                ? <button type="button" onClick={() => setView(f)} className="relative block size-full"><video src={f.url} muted preload="metadata" className="size-full object-cover" /><PlayCircle className="absolute inset-0 m-auto size-9 text-white drop-shadow" /></button>
                : <video src={f.url} controls preload="metadata" className="size-full bg-black object-contain" />
            ) : (
              <a href={f.url} target="_blank" rel="noreferrer" className="flex size-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-ink/60"><FileText className="size-7 text-brand-600" /><span className="line-clamp-2 break-all">{f.fileName}</span></a>
            )}
            {isVideo(f) && !compact && <span className="pointer-events-none absolute start-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">{t('فيديو', 'Video')}</span>}
            {onRemove && <button type="button" onClick={() => onRemove(f)} className="absolute end-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-white/95 text-coral shadow" aria-label={t('حذف', 'Remove')}><Trash2 className="size-3.5" /></button>}
          </div>
        ))}
      </div>
      <AnimatePresence>
        {view && (
          <motion.div className="fixed inset-0 z-[1700] grid place-items-center bg-black/90 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setView(null)}>
            <button type="button" className="absolute end-4 top-4 grid size-10 place-items-center rounded-full bg-white/15 text-white" aria-label={t('إغلاق', 'Close')}><X className="size-5" /></button>
            {isVideo(view)
              ? <video src={view.url} controls autoPlay className="max-h-[85vh] max-w-full rounded-xl" onClick={(e) => e.stopPropagation()} />
              : <img src={view.url} alt={view.fileName} className="max-h-[85vh] max-w-full rounded-xl object-contain" />}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

/** Drop zone for many photos and videos at once; uploads straight to the private store. */
function EvidenceUploader({ value, onChange, max = MAX_FILES, compact }) {
  const { t, num } = useLang()
  const ref = useRef()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [over, setOver] = useState(false)
  const pick = async (list) => {
    if (!list?.length) return
    setBusy(true); setErr('')
    try {
      const r = await api.uploadPrivate([...list].slice(0, max - value.length), 'claim')
      onChange([...value, ...r.files])
      if (r.errors?.length) setErr(r.errors.map((x) => `${x.name}: ${errorText({ code: x.error }, t)}`).join(' · '))
    } catch (e) { setErr(errorText({ code: e.body?.errors?.[0]?.error || e.code }, t)) } finally { setBusy(false); if (ref.current) ref.current.value = '' }
  }
  const photos = value.filter(isImage).length
  const videos = value.filter(isVideo).length
  return (
    <div className="space-y-3">
      {value.length < max && (
        <button type="button" onClick={() => ref.current?.click()} disabled={busy}
          onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files) }}
          className={`flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-center transition ${compact ? 'py-4' : 'py-8'} ${over ? 'border-brand-500 bg-brand-50' : 'border-black/20 hover:border-ink/50 hover:bg-black/[.02]'}`}>
          {busy ? <Spinner className="size-6" /> : <UploadCloud className="size-8 text-brand-600" />}
          <span className="font-semibold">{busy ? t('جاري الرفع…', 'Uploading…') : t('اسحب الصور والفيديو هنا أو اضغط للاختيار', 'Drop photos and videos here, or tap to choose')}</span>
          <span className="text-xs text-ink/55">{t(`صور أو فيديو أو الاثنين · حتى ${num(max)} ملف`, `Photos, videos or both · up to ${max} files`)}</span>
        </button>
      )}
      <input ref={ref} type="file" multiple accept="image/*,video/*" className="hidden" onChange={(e) => pick(e.target.files)} />
      {value.length > 0 && <p className="text-xs font-semibold text-ink/60">{t(`${num(photos)} صورة · ${num(videos)} فيديو`, `${photos} photo(s) · ${videos} video(s)`)}</p>}
      <MediaGallery files={value} compact onRemove={(f) => onChange(value.filter((x) => x.id !== f.id))} />
      {err && <p className="text-xs text-coral">{err}</p>}
    </div>
  )
}

function Steps({ step, labels }) {
  return (
    <ol className="flex items-center gap-2">
      {labels.map((label, i) => (
        <li key={label} className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className={`h-1.5 rounded-full ${i <= step ? 'bg-ink' : 'bg-black/10'}`} />
          <span className={`truncate text-[11px] font-semibold ${i === step ? 'text-ink' : 'text-ink/45'}`}>{label}</span>
        </li>
      ))}
    </ol>
  )
}

/** New claim: unit → booking → what happened → photos/videos → review. */
function NewClaim({ host, presetBooking, onClose, onDone }) {
  const { t, money, date, num, ar } = useLang()
  const toast = useToast()
  const bookings = useFetch(host ? '/api/host/bookings' : '/api/bookings')
  const [step, setStep] = useState(0)
  const [unit, setUnit] = useState(null)
  const [booking, setBooking] = useState(null)
  const [check, setCheck] = useState(null)
  const [showClosed, setShowClosed] = useState(false)
  const [f, setF] = useState({ type: '', description: '', amount: '' })
  const [before, setBefore] = useState([])
  const [evidence, setEvidence] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const types = host ? HOST_TYPES : GUEST_TYPES
  const labels = [t('الوحدة', 'Listing'), t('الحجز', 'Booking'), t('ماذا حدث', 'What happened'), t('الإثباتات', 'Evidence'), t('المراجعة', 'Review')]

  const all = useMemo(() => (bookings.data || []).filter((b) => b.status !== 'PendingPayment'), [bookings.data])
  const units = useMemo(() => {
    const map = new Map()
    for (const b of all) {
      const u = map.get(b.property.id) || { ...b.property, bookings: [], open: 0 }
      u.bookings.push(b)
      if (windowState(b, host).ok) u.open += 1
      map.set(b.property.id, u)
    }
    return [...map.values()].sort((a, b) => b.open - a.open || a.title.localeCompare(b.title))
  }, [all, host])

  const chooseBooking = async (b) => {
    setBooking(b); setCheck(null)
    try { setCheck(await api.get(`/api/claims/eligibility/${b.id}`)) } catch (e) { setCheck({ eligible: false, reason: errorText(e, t) }) }
  }
  useEffect(() => {
    if (!presetBooking || !all.length || booking) return
    const b = all.find((x) => x.id === presetBooking)
    if (b) { setUnit(units.find((u) => u.id === b.property.id)); chooseBooking(b); setStep(2) }
  }, [presetBooking, all.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const amount = Number(f.amount)
  const canNext = [!!unit, !!booking && check?.eligible, !!f.type && f.description.trim().length >= 15 && amount > 0, !host || evidence.length + before.length > 0, true][step]
  const submit = async () => {
    setBusy(true); setErr('')
    try {
      const r = await api.post('/api/claims', {
        bookingId: booking.id, reason: f.type, description: f.description.trim(), documentFileIds: [],
        items: [{ title: f.type, description: null, amount, beforeFileIds: before.map((x) => x.id), afterFileIds: evidence.map((x) => x.id) }],
      })
      toast(t('تم إرسال طلب التعويض، وسنبلغك بكل تحديث', 'Claim submitted — we’ll keep you posted'))
      onDone(r.id)
    } catch (e) { setErr(e.body?.reason || errorText(e, t)) } finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 z-[1500] flex items-end justify-center bg-black/45 sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t('طلب تعويض جديد', 'New claim')} className="flex h-[94dvh] w-full flex-col overflow-hidden rounded-t-[2rem] bg-white shadow-float sm:h-[88vh] sm:max-w-3xl sm:rounded-[2rem]">
        <header className="shrink-0 space-y-4 border-b border-black/10 px-6 pb-4 pt-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold">{t('طلب تعويض جديد', 'New claim')}</h2>
            <button type="button" onClick={onClose} className="grid size-9 place-items-center rounded-full hover:bg-black/5" aria-label={t('إغلاق', 'Close')}><X className="size-5" /></button>
          </div>
          <Steps step={step} labels={labels} />
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
          {step === 0 && (
            <Loadable state={bookings}>
              {() => (
                <section>
                  <h3 className="text-2xl font-bold">{t('أي وحدة حصلت فيها المشكلة؟', 'Which listing is this about?')}</h3>
                  {host && <p className="mt-1 text-sm text-ink/60">{t('يُقبل الطلب خلال 48 ساعة من نهاية الحجز.', 'Claims are accepted within 48 hours of a stay ending.')}</p>}
                  {!units.length && <div className="mt-6"><EmptyRow text={t('لا توجد حجوزات يمكن تقديم طلب عليها', 'No bookings to claim on')} /></div>}
                  <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    {units.map((u) => (
                      <button key={u.id} type="button" onClick={() => { setUnit(u); setBooking(null); setCheck(null) }}
                        className={`flex items-center gap-3 rounded-2xl p-3 text-start transition ${unit?.id === u.id ? 'ring-2 ring-ink' : 'border border-black/15 hover:border-ink/50'}`}>
                        <Img src={u.image} className="size-16 shrink-0 rounded-xl object-cover" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{u.title}</span>
                          <span className="mt-0.5 block text-xs text-ink/55">{u.city ? `${ar ? u.city.ar : u.city.en} · ` : ''}{t(`${num(u.bookings.length)} حجز`, `${u.bookings.length} booking(s)`)}</span>
                          {host && <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${u.open ? 'bg-mint/15 text-emerald-700' : 'bg-black/5 text-ink/50'}`}>{u.open ? t(`${num(u.open)} ضمن المهلة`, `${u.open} within the window`) : t('لا يوجد حجز ضمن المهلة', 'None within the window')}</span>}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </Loadable>
          )}

          {step === 1 && unit && (
            <section>
              <h3 className="text-2xl font-bold">{t('اختر الحجز', 'Choose the booking')}</h3>
              <p className="mt-1 text-sm text-ink/60">{unit.title}</p>
              {booking && !check && <div className="mt-4 flex items-center gap-2 text-sm text-ink/60"><Spinner className="size-4" />{t('نتحقق من إمكانية التقديم…', 'Checking…')}</div>}
              {check && !check.eligible && <p className="mt-4 rounded-2xl bg-coral/10 p-4 text-sm text-coral">{check.reason}</p>}
              {check?.eligible && check.deadlineAt && <p className="mt-4 rounded-2xl bg-gold/15 p-4 text-sm text-amber-800">{t('آخر موعد للتقديم:', 'Deadline:')} <b>{date(check.deadlineAt, { weekday: 'long', day: 'numeric', month: 'long' })}</b></p>}
              <div className="mt-5 space-y-3">
                {[...unit.bookings].sort((a, b) => Number(windowState(b, host).ok) - Number(windowState(a, host).ok) || String(b.checkOut).localeCompare(String(a.checkOut)))
                  .filter((b) => showClosed || windowState(b, host).ok || windowState(b, host).kind === 'early').map((b) => {
                  const w = windowState(b, host)
                  const who = host ? b.guest?.fullName : b.property?.host?.fullName
                  return (
                    <button key={b.id} type="button" disabled={!w.ok} onClick={() => chooseBooking(b)}
                      className={`flex w-full items-center gap-4 rounded-2xl p-4 text-start transition disabled:cursor-not-allowed disabled:opacity-50 ${booking?.id === b.id ? 'ring-2 ring-ink' : 'border border-black/15 enabled:hover:border-ink/50'}`}>
                      {host && b.guest?.avatarUrl ? <Img src={b.guest.avatarUrl} className="size-12 shrink-0 rounded-full object-cover" /> : <span className="grid size-12 shrink-0 place-items-center rounded-full bg-black/5"><Clock className="size-5" /></span>}
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{who || b.code}</span>
                        <span className="mt-0.5 block text-sm text-ink/60">{date(b.checkIn, { day: 'numeric', month: 'short' })} – {date(b.checkOut, { day: 'numeric', month: 'short', year: 'numeric' })} · <span dir="ltr">{b.code}</span></span>
                      </span>
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${w.ok ? 'bg-mint/15 text-emerald-700' : 'bg-black/5 text-ink/55'}`}>
                        {w.ok ? (w.deadline ? t(`حتى ${date(w.deadline, { day: 'numeric', month: 'short' })}`, `until ${date(w.deadline, { day: 'numeric', month: 'short' })}`) : t('متاح', 'Available'))
                          : w.kind === 'early' ? t('لم تبدأ الإقامة', 'Not started') : w.kind === 'expired' ? t('انتهت المهلة', 'Window closed') : t('ملغي', 'Cancelled')}
                      </span>
                    </button>
                  )
                })}
              </div>
              {(() => { const closed = unit.bookings.filter((b) => !windowState(b, host).ok && windowState(b, host).kind !== 'early').length; return closed > 0 && (
                <button type="button" onClick={() => setShowClosed(!showClosed)} className="mt-4 text-sm font-semibold underline">{showClosed ? t('إخفاء الحجوزات المنتهية', 'Hide closed bookings') : t(`عرض الحجوزات المنتهية (${num(closed)})`, `Show closed bookings (${closed})`)}</button>
              ) })()}
            </section>
          )}

          {step === 2 && (
            <section className="space-y-6">
              <div>
                <h3 className="text-2xl font-bold">{t('ماذا حدث؟', 'What happened?')}</h3>
                <div className="mt-4 flex flex-wrap gap-2">
                  {types.map(([a, e]) => { const v = ar ? a : e; return (
                    <button key={a} type="button" onClick={() => setF({ ...f, type: a })} aria-pressed={f.type === a}
                      className={`rounded-full border px-4 py-2 text-sm font-medium transition ${f.type === a ? 'border-ink bg-ink text-white' : 'border-black/15 hover:border-ink/50'}`}>{v}</button>
                  ) })}
                </div>
              </div>
              <label className="block">
                <span className="label">{t('اشرح ما حدث بالتفصيل', 'Describe what happened')}</span>
                <textarea rows={6} maxLength={4000} className="input min-h-36" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })}
                  placeholder={host ? t('مثال: عند تسجيل خروج الضيف وجدنا الكنبة الرئيسية ممزقة وطاولة الطعام مكسورة…', 'e.g. after check-out we found the main sofa torn and the dining table broken…') : t('اشرح المشكلة ومتى حدثت وكيف أثرت على إقامتك…', 'Explain the problem, when it happened and how it affected your stay…')} />
                <span className="mt-1 block text-xs text-ink/45">{f.description.trim().length < 15 ? t('15 حرفًا على الأقل', 'At least 15 characters') : t(`${num(f.description.length)} حرف`, `${f.description.length} characters`)}</span>
              </label>
              <label className="block max-w-xs">
                <span className="label">{t('المبلغ المطلوب (ر.س)', 'Amount requested (SAR)')}</span>
                <input type="number" min="1" inputMode="decimal" className="input" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
              </label>
            </section>
          )}

          {step === 3 && (
            <section className="space-y-6">
              <div>
                <h3 className="text-2xl font-bold">{t('ارفع الإثباتات', 'Add your evidence')}</h3>
                <p className="mt-1 text-sm text-ink/60">{t('أرفق صورًا أو فيديو أو الاثنين، ويمكنك رفع أكثر من صورة وأكثر من فيديو. كلما كانت الإثباتات أوضح كان القرار أسرع.', 'Add photos, videos or both — as many as you need. Clear evidence means a faster decision.')}{host && <b> {t('مطلوب ملف واحد على الأقل.', 'At least one file is required.')}</b>}</p>
              </div>
              <div>
                <div className="mb-2 font-semibold">{host ? t('صور وفيديو الضرر', 'Photos and videos of the damage') : t('صور وفيديو المشكلة', 'Photos and videos of the problem')}</div>
                <EvidenceUploader value={evidence} onChange={setEvidence} />
              </div>
              {host && (
                <div>
                  <div className="mb-2 font-semibold">{t('صور قبل الإقامة', 'Before the stay')} <span className="text-sm font-normal text-ink/50">({t('اختياري، يقوّي طلبك', 'optional, strengthens your claim')})</span></div>
                  <EvidenceUploader value={before} onChange={setBefore} max={10} compact />
                </div>
              )}
            </section>
          )}

          {step === 4 && booking && (
            <section className="space-y-5">
              <h3 className="text-2xl font-bold">{t('راجع طلبك', 'Review your claim')}</h3>
              <div className="flex items-center gap-3 rounded-2xl bg-black/[.04] p-4">
                <Img src={unit.image} className="size-14 rounded-xl object-cover" />
                <div className="min-w-0"><div className="truncate font-semibold">{unit.title}</div><div className="text-sm text-ink/60">{date(booking.checkIn, { day: 'numeric', month: 'short' })} – {date(booking.checkOut, { day: 'numeric', month: 'short' })} · <span dir="ltr">{booking.code}</span></div></div>
              </div>
              <dl className="divide-y divide-black/10 rounded-2xl border border-black/10 px-4">
                <div className="flex justify-between gap-4 py-3"><dt className="text-ink/60">{t('النوع', 'Type')}</dt><dd className="font-semibold">{f.type}</dd></div>
                <div className="flex justify-between gap-4 py-3"><dt className="text-ink/60">{t('المبلغ المطلوب', 'Requested')}</dt><dd className="font-semibold">{money(amount)}</dd></div>
                <div className="py-3"><dt className="text-ink/60">{t('الوصف', 'Description')}</dt><dd className="mt-1 whitespace-pre-wrap text-sm leading-7">{f.description}</dd></div>
              </dl>
              <MediaGallery files={[...evidence, ...before]} compact />
              {err && <p className="rounded-2xl bg-coral/10 p-4 text-sm text-coral">{err}</p>}
            </section>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-black/10 px-6 py-4">
          {step > 0 ? <button type="button" onClick={() => setStep(step - 1)} className="flex items-center gap-1 font-semibold underline-offset-2 hover:underline"><ArrowRight className="size-4 ltr:rotate-180" />{t('رجوع', 'Back')}</button> : <span />}
          {step < 4
            ? <button type="button" disabled={!canNext} onClick={() => setStep(step + 1)} className="rounded-xl bg-ink px-8 py-3 font-semibold text-white transition hover:bg-black disabled:bg-black/10 disabled:text-ink/35">{t('التالي', 'Next')}</button>
            : <button type="button" disabled={busy} onClick={submit} className="flex items-center gap-2 rounded-xl bg-ink px-8 py-3 font-semibold text-white transition hover:bg-black disabled:opacity-60">{busy && <Spinner className="size-4" />}{t('إرسال الطلب', 'Submit claim')}</button>}
        </footer>
      </div>
    </div>
  )
}

/** Where the claim stands, as four steps. */
function Progress({ c }) {
  const { t } = useLang()
  const decided = ['Approved', 'PartiallyApproved', 'Rejected'].includes(c.status)
  const asked = c.status === 'NeedsInfo' || c.messages?.some((m) => m.requestsInfo)
  const steps = [
    [t('تم الإرسال', 'Submitted'), Send, true],
    [t('قيد المراجعة', 'In review'), Hourglass, true],
    asked && [t('معلومات إضافية', 'More info'), MessageSquareText, c.status !== 'NeedsInfo' || decided, c.status === 'NeedsInfo'],
    [decided ? claimStatus[c.status][0] : t('القرار', 'Decision'), Gavel, decided],
  ].filter(Boolean)
  return (
    <ol className="flex items-start">
      {steps.map(([label, I, done, current], i) => (
        <li key={label} className="flex flex-1 flex-col items-center gap-2 text-center">
          <div className="flex w-full items-center">
            <span className={`h-0.5 flex-1 ${i === 0 ? 'invisible' : done ? 'bg-ink' : 'bg-black/10'}`} />
            <span className={`grid size-10 shrink-0 place-items-center rounded-full ${current ? 'bg-gold text-white ring-4 ring-gold/25' : done ? 'bg-ink text-white' : 'bg-black/[.06] text-ink/40'}`}>{done && !current ? <Check className="size-5" /> : <I className="size-5" />}</span>
            <span className={`h-0.5 flex-1 ${i === steps.length - 1 ? 'invisible' : steps[i + 1][2] ? 'bg-ink' : 'bg-black/10'}`} />
          </div>
          <span className={`text-xs font-semibold ${current ? 'text-amber-700' : done ? 'text-ink' : 'text-ink/45'}`}>{label}</span>
        </li>
      ))}
    </ol>
  )
}

/** One claim: progress, what was asked, the evidence and the conversation with the platform. */
function ClaimTracker({ id, onBack, onChanged }) {
  const { t, money, date, time } = useLang()
  const { user } = useAuth()
  const toast = useToast()
  const st = useFetch(`/api/claims/${id}`, [id])
  const [text, setText] = useState('')
  const [files, setFiles] = useState([])
  const [attach, setAttach] = useState(false)
  const [busy, setBusy] = useState(false)
  const end = useRef(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [st.data?.messages?.length])
  const send = async () => {
    setBusy(true)
    try {
      await api.post(`/api/claims/${id}/messages`, { body: text.trim(), fileIds: files.map((f) => f.id) })
      setText(''); setFiles([]); setAttach(false); st.reload(); onChanged()
      toast(t('تم إرسال ردك', 'Reply sent'))
    } catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(false) }
  }
  return (
    <Loadable state={st}>
      {(c) => {
        const mine = c.claimant.id === user?.id
        const open = c.status === 'UnderReview' || c.status === 'NeedsInfo'
        const question = [...(c.messages || [])].reverse().find((m) => m.requestsInfo)
        const who = (m) => (m.senderRole === 'Admin' ? t('فريق ديار', 'Diyar team') : m.senderId === user?.id ? t('أنت', 'You') : m.sender)
        return (
          <div className="space-y-6">
            <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-sm font-semibold text-ink/60 hover:text-ink"><ArrowRight className="size-4 ltr:rotate-180" />{t('كل الطلبات', 'All claims')}</button>
            <div className="card p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2"><h2 className="text-2xl font-bold">{c.reason}</h2><StatusPill map={claimStatus} value={c.status} /></div>
                  <p className="mt-1 text-sm text-ink/60"><span dir="ltr">{c.code}</span> · {c.booking.property.title} · {t('حجز', 'booking')} <span dir="ltr">{c.booking.code}</span></p>
                  <p className="text-sm text-ink/60">{mine ? t(`مقدَّم ضد ${c.respondent.fullName}`, `Filed against ${c.respondent.fullName}`) : t(`مقدَّم من ${c.claimant.fullName}`, `Filed by ${c.claimant.fullName}`)} · {date(c.submittedAt)} {time(c.submittedAt)}</p>
                </div>
                <div className="text-end">
                  <div className="text-xs text-ink/55">{t('المبلغ المطلوب', 'Requested')}</div><div className="text-2xl font-bold">{money(c.amountRequested)}</div>
                  {c.amountApproved != null && <div className="text-sm font-semibold text-emerald-700">{t('المعتمد:', 'Approved:')} {money(c.amountApproved)}</div>}
                </div>
              </div>
              <div className="mt-6"><Progress c={c} /></div>
              {c.status === 'NeedsInfo' && mine && question && (
                <div className="mt-6 flex gap-3 rounded-2xl bg-gold/15 p-4 text-amber-900">
                  <CircleAlert className="mt-0.5 size-5 shrink-0" />
                  <div><b>{t('فريق ديار يحتاج معلومات إضافية', 'Our team needs more information')}</b><p className="mt-1 whitespace-pre-wrap text-sm">{question.body}</p><p className="mt-1 text-xs">{t('ردّ من الأسفل وأرفق ما يلزم من صور أو فيديو.', 'Reply below and attach any photos or videos.')}</p></div>
                </div>
              )}
              {c.decisionReason && (
                <div className={`mt-6 rounded-2xl p-4 ${c.status === 'Rejected' ? 'bg-coral/10 text-coral' : 'bg-mint/15 text-emerald-800'}`}>
                  <b>{t('قرار الإدارة', 'Decision')}</b><p className="mt-1 whitespace-pre-wrap text-sm">{c.decisionReason}</p>
                  {c.decidedAt && <p className="mt-1 text-xs opacity-80">{date(c.decidedAt)} {time(c.decidedAt)}</p>}
                </div>
              )}
            </div>

            <div className="card p-6">
              <h3 className="text-lg font-bold">{t('ماذا حدث', 'What happened')}</h3>
              <p className="mt-2 whitespace-pre-wrap leading-7 text-ink/75">{c.description}</p>
              <h3 className="mt-6 text-lg font-bold">{t('الإثباتات', 'Evidence')} <span className="text-sm font-normal text-ink/50">({c.evidence.length})</span></h3>
              <div className="mt-3">{c.evidence.length ? <MediaGallery files={c.evidence} /> : <p className="text-sm text-ink/50">{t('لا توجد مرفقات', 'No attachments')}</p>}</div>
            </div>

            <div className="card p-6">
              <h3 className="text-lg font-bold">{t('المتابعة والرد', 'Follow-up')}</h3>
              <div className="mt-4 space-y-4">
                <div className="flex gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-700"><ShieldAlert className="size-4" /></span>
                  <div className="rounded-2xl bg-black/[.04] px-4 py-3 text-sm">{mine
                    ? t('استلمنا طلبك وسيراجعه فريق ديار. يمكنك متابعة كل تحديث والرد من هنا.', 'We received your claim and our team will review it. Follow every update and reply here.')
                    : t(`قدّم ${c.claimant.fullName} طلب التعويض هذا على حجزك. اطّلع على الإثباتات وأرسل ردك وما يدعمه من صور قبل قرار فريق ديار.`, `${c.claimant.fullName} filed this claim on your booking. Review the evidence and send your side, with any photos, before the Diyar team decides.`)}<div className="mt-1 text-[11px] text-ink/45">{date(c.submittedAt)} {time(c.submittedAt)}</div></div>
                </div>
                {c.messages.map((m) => {
                  const me = m.senderId === user?.id
                  return (
                    <div key={m.id} className={`flex gap-3 ${me ? 'flex-row-reverse' : ''}`}>
                      <span className={`grid size-9 shrink-0 place-items-center rounded-full text-xs font-bold ${m.senderRole === 'Admin' ? 'bg-brand-100 text-brand-700' : 'bg-black/[.06]'}`}>{m.senderRole === 'Admin' ? <ShieldAlert className="size-4" /> : who(m).slice(0, 1)}</span>
                      <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${me ? 'bg-ink text-white' : m.requestsInfo ? 'bg-gold/15 text-amber-950' : 'bg-black/[.04]'}`}>
                        <div className={`mb-1 text-xs font-semibold ${me ? 'text-white/75' : 'text-ink/55'}`}>{who(m)}{m.requestsInfo && ` · ${t('طلب معلومات', 'Info request')}`}</div>
                        {m.body && <p className="whitespace-pre-wrap leading-6">{m.body}</p>}
                        {m.files?.length > 0 && <div className="mt-2"><MediaGallery files={m.files} compact /></div>}
                        <div className={`mt-1 text-[11px] ${me ? 'text-white/60' : 'text-ink/45'}`}>{date(m.createdAt)} {time(m.createdAt)}</div>
                      </div>
                    </div>
                  )
                })}
                <div ref={end} />
              </div>
              {open ? (
                <div className="mt-5 rounded-2xl border border-black/20 p-3 focus-within:border-ink">
                  <textarea rows={3} maxLength={4000} className="w-full resize-none bg-transparent px-1 text-[15px] leading-7 outline-none placeholder:text-ink/45" value={text} onChange={(e) => setText(e.target.value)}
                    placeholder={mine ? t('اكتب ردك أو أضف معلومات جديدة…', 'Write your reply or add new information…') : t('اكتب ردك على هذا الطلب…', 'Write your response to this claim…')} aria-label={t('الرد', 'Reply')} />
                  {attach && <div className="mb-2"><EvidenceUploader value={files} onChange={setFiles} max={10} compact /></div>}
                  <div className="flex items-center justify-between">
                    <button type="button" onClick={() => setAttach(!attach)} className="flex items-center gap-1.5 rounded-full bg-black/5 px-3 py-2 text-sm font-semibold transition hover:bg-black/10"><Paperclip className="size-4" />{t('صور أو فيديو', 'Photos or video')}{files.length > 0 && ` (${files.length})`}</button>
                    <button type="button" disabled={busy || (!text.trim() && !files.length)} onClick={send} className="flex items-center gap-2 rounded-xl bg-ink px-5 py-2.5 font-semibold text-white transition hover:bg-black disabled:bg-black/10 disabled:text-ink/35">{busy ? <Spinner className="size-4" /> : <Send className="size-4 rtl:-scale-x-100" />}{t('إرسال', 'Send')}</button>
                  </div>
                </div>
              ) : <p className="mt-5 rounded-2xl bg-black/[.04] p-4 text-center text-sm text-ink/60">{t('تم إغلاق الطلب بعد صدور القرار.', 'This claim is closed after the decision.')}</p>}
            </div>
          </div>
        )
      }}
    </Loadable>
  )
}

const FILTERS = [['all', 'الكل', 'All'], ['open', 'مفتوحة', 'Open'], ['reply', 'بانتظار ردك', 'Needs your reply'], ['closed', 'منتهية', 'Closed']]

/** Compensation claims for hosts (/host/claims) and guests (/claims): file, track and reply. */
export function Claims({ host = false }) {
  const { t, money, date, num, ar } = useLang()
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState('all')
  const st = usePagedTable('/api/claims' + (filter === 'all' ? '' : `?filter=${filter}`), 10)
  const counts = useFetch('/api/claims/counts')
  const reloadAll = () => { st.reload(); counts.reload() }
  const [creating, setCreating] = useState(!!params.get('booking'))
  const openId = params.get('id')
  const setOpen = (id) => { const p = new URLSearchParams(params); if (id) p.set('id', id); else p.delete('id'); p.delete('booking'); setParams(p) }
  const needsReply = (c) => c.status === 'NeedsInfo' && c.mine
  const list = st.data || []
  const count = (k) => counts.data?.[k] ?? 0

  const body = openId ? <ClaimTracker id={openId} onBack={() => setOpen(null)} onChanged={reloadAll} /> : (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">{t('طلبات التعويض', 'Compensation claims')}</h1>
          <p className="mt-1 text-sm text-ink/60">{host ? t('اطلب تعويضًا عن أضرار أو مخالفات في وحداتك، وتابع حالة كل طلب ورد عليه من هنا.', 'Claim for damage in your listings, then track each claim and reply here.') : t('أبلغ عن مشكلة في إقامتك واطلب تعويضًا، وتابع حالة طلبك من هنا.', 'Report a problem with your stay and follow it up here.')}</p>
        </div>
        <button type="button" onClick={() => setCreating(true)} className="btn-primary"><Plus className="size-4" />{t('طلب تعويض جديد', 'New claim')}</button>
      </div>
      {host && <div className="mb-5 flex items-center gap-2 rounded-2xl bg-gold/15 px-4 py-3 text-sm text-amber-900"><Clock className="size-4 shrink-0" />{t('يُقبل الطلب خلال 48 ساعة من نهاية الحجز، مع صور أو فيديو للضرر.', 'Claims are accepted within 48 hours of a stay ending, with photos or video of the damage.')}</div>}
      <div className="mb-5 flex flex-wrap gap-2">
        {FILTERS.map(([k, a, e]) => (
          <button key={k} type="button" onClick={() => setFilter(k)} className={`rounded-full px-4 py-2 text-sm font-semibold transition ${filter === k ? 'bg-ink text-white' : 'border border-black/15 bg-white hover:border-ink/50'}`}>
            {ar ? a : e} <span className={filter === k ? 'text-white/70' : 'text-ink/45'}>{num(count(k))}</span>
          </button>
        ))}
      </div>
      <Loadable state={st} isEmpty={() => (counts.data?.all ?? 0) === 0 && filter === 'all'} empty={(
        <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span className="grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600"><ShieldAlert className="size-7" /></span>
          <b className="text-lg">{t('لا توجد لديك طلبات تعويض', 'No claims yet')}</b>
          <p className="max-w-sm text-sm text-ink/60">{host ? t('إذا تضررت وحدتك خلال إقامة ضيف، قدّم طلبًا خلال 48 ساعة من المغادرة.', 'If a guest damaged your listing, file a claim within 48 hours of check-out.') : t('إذا واجهت مشكلة في إقامتك يمكنك تقديم طلب هنا.', 'If something went wrong with your stay, you can file a claim here.')}</p>
          <button type="button" onClick={() => setCreating(true)} className="btn-primary mt-2"><Plus className="size-4" />{t('طلب تعويض جديد', 'New claim')}</button>
        </div>
      )}>
        {() => (
          <div className="space-y-3">
            {!list.length && <EmptyRow text={t('لا توجد طلبات هنا', 'Nothing here')} />}
            {list.map((c) => (
              <button key={c.id} type="button" onClick={() => setOpen(c.id)} className="card flex w-full items-center gap-4 p-4 text-start transition hover:shadow-float">
                <Img src={c.image} className="size-16 shrink-0 rounded-xl object-cover" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="truncate">{c.reason}</b><StatusPill map={claimStatus} value={c.status} />
                    {needsReply(c) && <span className="rounded-full bg-gold px-2 py-0.5 text-[11px] font-bold text-white">{t('مطلوب ردك', 'Reply needed')}</span>}
                  </div>
                  <div className="mt-0.5 truncate text-sm text-ink/60">{c.property} · <span dir="ltr">{c.code}</span> · {c.mine ? t(`ضد ${c.other}`, `against ${c.other}`) : t(`من ${c.other}`, `from ${c.other}`)}</div>
                  {c.lastMessage && <div className="mt-1 line-clamp-1 text-sm text-ink/55"><MessageSquareText className="me-1 inline size-3.5" />{c.lastMessage.senderRole === 'Admin' ? t('فريق ديار: ', 'Diyar team: ') : ''}{c.lastMessage.body}</div>}
                  <div className="mt-1 flex items-center gap-3 text-xs text-ink/45"><span>{date(c.submittedAt)}</span><span className="flex items-center gap-1"><ImagePlus className="size-3.5" />{num(c.evidence)}</span></div>
                </div>
                <div className="shrink-0 text-end">
                  <div className="font-bold">{money(c.amountRequested)}</div>
                  {c.amountApproved != null && <div className="text-xs font-semibold text-emerald-700">{money(c.amountApproved)}</div>}
                  <ChevronLeft className="ms-auto mt-1 size-5 text-ink/40 ltr:rotate-180" />
                </div>
              </button>
            ))}
            <Pager page={st.page} total={st.total} pageSize={st.pageSize} onChange={st.setPage} />
          </div>
        )}
      </Loadable>
    </>
  )

  return (
    <div className={host ? '' : 'mx-auto max-w-5xl px-4 py-8 md:px-6'}>
      {body}
      {creating && <NewClaim host={host} presetBooking={params.get('booking')} onClose={() => { setCreating(false); if (params.get('booking')) setOpen(null) }} onDone={(id) => { setCreating(false); reloadAll(); setOpen(id) }} />}
    </div>
  )
}
