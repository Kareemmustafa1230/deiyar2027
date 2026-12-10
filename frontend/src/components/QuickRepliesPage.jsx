import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ChevronLeft, ChevronRight, CircleAlert, MessagesSquare, PenLine, Plus, Wifi, X } from 'lucide-react'
import { Img, Spinner } from './ui'
import { errorText } from './kit'
import { api } from '../lib/api'
import { useToast } from '../lib/store'
import { useLang } from '../lib/i18n'
import { MAX_QUICK_REPLIES, MAX_QUICK_REPLY_LENGTH, normalizeReply } from '../lib/inboxPrefs'
import { GUEST_TOKENS, TOKEN_GROUPS, TOKEN_RE, TOKENS, clock, detailKeys, readable, scheduleLabel, tokenInfo } from '../lib/replyTokens'

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const CHIP = 'mx-0.5 inline-block rounded-full bg-sky-100 px-2.5 py-0.5 align-baseline text-[0.9em] font-medium text-sky-800'

function chipHtml(key, label) {
  return `<span contenteditable="false" data-token="${esc(key)}" class="${CHIP}">${esc(label)}</span>`
}
function toHtml(text, ar, guestMode) {
  return esc(text).replace(TOKEN_RE, (m, key) => { const info = tokenInfo(key, guestMode); return info ? chipHtml(key, ar ? info.ar : info.en) : m }).replace(/\n/g, '<br>')
}
function fromDom(root) {
  let out = ''
  const walk = (node) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) out += n.textContent
      else if (n.dataset?.token) out += `{${n.dataset.token}}`
      else if (n.nodeName === 'BR') out += '\n'
      else { if ((n.nodeName === 'DIV' || n.nodeName === 'P') && out && !out.endsWith('\n')) out += '\n'; walk(n) }
    }
  }
  walk(root)
  return out.replace(/\u00a0/g, ' ')
}

/** Message text where placeholders are chips that can't be half-deleted. */
function TokenEditor({ value, onChange, guestMode, editorRef, placeholder }) {
  const { ar } = useLang()
  const el = useRef(null)
  const range = useRef(null)
  useEffect(() => { if (el.current) el.current.innerHTML = toHtml(value, ar, guestMode) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const remember = () => { const s = window.getSelection(); if (s.rangeCount && el.current?.contains(s.anchorNode)) range.current = s.getRangeAt(0).cloneRange() }
  useEffect(() => {
    editorRef.current = {
      insert(keys) {
        const root = el.current
        root.focus()
        const s = window.getSelection()
        let r = range.current && root.contains(range.current.startContainer) ? range.current : null
        if (!r) { r = document.createRange(); r.selectNodeContents(root); r.collapse(false) }
        s.removeAllRanges(); s.addRange(r)
        for (const key of keys) {
          const info = tokenInfo(key, guestMode)
          const tmp = document.createElement('span')
          tmp.innerHTML = chipHtml(key, ar ? info.ar : info.en)
          const chip = tmp.firstChild
          const space = document.createTextNode(' ')
          r.deleteContents()
          r.insertNode(space)
          r.insertNode(chip)
          r.setStartAfter(space); r.collapse(true)
        }
        s.removeAllRanges(); s.addRange(r)
        range.current = r.cloneRange()
        onChange(fromDom(root))
      },
    }
  })
  return (
    <div className="relative">
      {!value && <div className="pointer-events-none absolute inset-0 text-lg text-ink/40">{placeholder}</div>}
      <div ref={el} role="textbox" aria-multiline="true" aria-label={placeholder} contentEditable suppressContentEditableWarning
        className="min-h-48 whitespace-pre-wrap break-words text-lg leading-9 outline-none"
        onInput={(e) => { onChange(fromDom(e.currentTarget)); remember() }}
        onKeyUp={remember} onMouseUp={remember} onBlur={remember}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); document.execCommand('insertLineBreak') } }}
        onPaste={(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')) }} />
    </div>
  )
}

function Dialog({ title, subtitle, onClose, onBack, footer, children, wide }) {
  const { t } = useLang()
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[1600] flex items-end justify-center bg-black/45 sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-[2rem] bg-white shadow-float sm:rounded-[2rem] ${wide ? 'sm:max-w-2xl' : 'sm:max-w-xl'}`}>
        <div className="flex shrink-0 items-center justify-between px-6 pt-5">
          {onBack ? <button type="button" onClick={onBack} className="grid size-9 place-items-center rounded-full hover:bg-black/5" aria-label={t('رجوع', 'Back')}><ChevronRight className="size-5 ltr:rotate-180" /></button> : <span />}
          <button type="button" onClick={onClose} className="grid size-9 place-items-center rounded-full hover:bg-black/5" aria-label={t('إغلاق', 'Close')}><X className="size-5" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 sm:px-8">
          <h2 className="text-3xl font-bold">{title}</h2>
          {subtitle && <p className="mt-2 leading-7 text-ink/60">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <div className="flex shrink-0 items-center justify-between border-t border-black/10 px-6 py-4 sm:px-8">{footer}</div>}
      </div>
    </div>
  )
}

function DetailsDialog({ guestMode, onClose, onDone }) {
  const { t, ar } = useLang()
  const [picked, setPicked] = useState([])
  const list = guestMode ? GUEST_TOKENS : TOKENS
  const groups = guestMode ? [['popular', 'التفاصيل', 'Details']] : TOKEN_GROUPS
  const toggle = (k) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]))
  return (
    <Dialog title={t('إضافة التفاصيل', 'Add details')} onClose={onClose}
      subtitle={t('التفاصيل متغيرات يتم تخصيصها وفق بيانات ضيفك أو وحدتك عند استخدامها في أي رسالة.', 'Details are filled in from your guest or listing whenever the reply is used.')}
      footer={<><button type="button" onClick={onClose} className="font-semibold underline">{t('إلغاء', 'Cancel')}</button><button type="button" disabled={!picked.length} onClick={() => onDone(picked)} className="rounded-xl bg-ink px-8 py-3 font-semibold text-white disabled:bg-black/10 disabled:text-ink/35">{t('تم', 'Done')}</button></>}>
      <div className="divide-y divide-black/10">
        {groups.map(([g, gar, gen]) => (
          <section key={g} className="py-5 first:pt-0">
            <h3 className="mb-3 text-lg font-bold">{ar ? gar : gen}</h3>
            <div className="flex flex-wrap gap-2.5">
              {list.filter((x) => x.groups.includes(g)).map((x) => (
                <button key={`${g}-${x.key}`} type="button" onClick={() => toggle(x.key)} aria-pressed={picked.includes(x.key)}
                  className={`rounded-full px-4 py-2 text-sm font-medium transition ${picked.includes(x.key) ? 'bg-sky-700 text-white' : 'bg-sky-100 text-sky-800 hover:bg-sky-200'}`}>{ar ? x.ar : x.en}</button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Dialog>
  )
}

function Box({ on }) {
  return <span className={`grid size-6 shrink-0 place-items-center rounded-md border-2 ${on ? 'border-ink bg-ink text-white' : 'border-black/30'}`}>{on && <svg viewBox="0 0 16 16" className="size-3.5"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.4" /></svg>}</span>
}

function ListingsDialog({ listings, value, onClose, onApply }) {
  const { t } = useLang()
  const [sel, setSel] = useState(value.length ? value : listings.map((l) => l.id))
  const all = sel.length === listings.length
  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  return (
    <Dialog title={t('اختيار الوحدات', 'Choose listings')} subtitle={t('حدد الوحدات التي سيُستخدم لها هذا الرد.', 'Pick the listings this reply is used for.')} onClose={onClose}
      footer={<><button type="button" onClick={() => setSel(all ? [] : listings.map((l) => l.id))} className="font-semibold underline">{all ? t('إلغاء تحديد الكل', 'Deselect all') : t('تحديد الكل', 'Select all')}</button><button type="button" disabled={!sel.length} onClick={() => onApply(sel.length === listings.length ? [] : sel)} className="rounded-xl bg-ink px-8 py-3 font-semibold text-white disabled:bg-black/10 disabled:text-ink/35">{t('تطبيق', 'Apply')}</button></>}>
      <button type="button" onClick={() => setSel(all ? [] : listings.map((l) => l.id))} className="flex w-full items-center gap-4 py-3 text-start">
        <span className="grid size-16 shrink-0 place-items-center rounded-xl bg-black/[.05]"><MessagesSquare className="size-6" /></span>
        <span className="flex-1 font-semibold">{t('تحديد الكل', 'Select all')}</span><Box on={all} />
      </button>
      {listings.map((l) => (
        <button key={l.id} type="button" onClick={() => toggle(l.id)} className="flex w-full items-center gap-4 py-3 text-start">
          <Img src={l.image} className="size-16 shrink-0 rounded-xl object-cover" />
          <span className="min-w-0 flex-1 font-medium">{l.title}</span><Box on={sel.includes(l.id)} />
        </button>
      ))}
    </Dialog>
  )
}

const PRESETS = [
  { id: 'none', trigger: 'Manual', offsetDays: 0, sendTime: null },
  { id: 'booked', trigger: 'BookingConfirmed', offsetDays: 0, sendTime: null },
  { id: 'before-in', trigger: 'CheckInDay', offsetDays: -1, sendTime: '10:00' },
  { id: 'before-out', trigger: 'CheckOutDay', offsetDays: -1, sendTime: '18:00' },
]
const presetOf = (s) => PRESETS.find((p) => p.trigger === s.trigger && (p.trigger === 'Manual' || p.trigger === 'BookingConfirmed' || (p.offsetDays === s.offsetDays && p.sendTime === s.sendTime)))?.id || 'custom'
const HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)

function ScheduleDialog({ value, onClose, onApply }) {
  const { t, ar, num } = useLang()
  const [pick, setPick] = useState(presetOf(value))
  const [custom, setCustom] = useState(pick === 'custom')
  const [c, setC] = useState({ trigger: ['CheckInDay', 'CheckOutDay', 'BookingConfirmed'].includes(value.trigger) ? value.trigger : '', offsetDays: value.offsetDays || 0, sendTime: value.sendTime || '10:00' })
  const selectCls = 'w-full appearance-none rounded-xl border border-black/30 bg-white px-4 pb-2.5 pt-6 text-start outline-none focus:border-ink'
  if (custom) {
    const days = Array.from({ length: 15 }, (_, i) => i - 7)
    return (
      <Dialog title={t('وقت مخصص', 'Custom time')} subtitle={t('اختر موعد إرسال رسالتك.', 'Choose when your message is sent.')} onClose={onClose} onBack={() => setCustom(false)}
        footer={<button type="button" disabled={!c.trigger} onClick={() => onApply(c.trigger === 'BookingConfirmed' ? { trigger: c.trigger, offsetDays: 0, sendTime: null } : c)} className="w-full rounded-xl bg-ink py-3.5 font-semibold text-white disabled:bg-black/10 disabled:text-ink/35">{t('حفظ', 'Save')}</button>}>
        <div className="space-y-3">
          <label className="relative block"><span className="absolute start-4 top-2 text-xs text-ink/60">{t('الحدث', 'Event')}</span>
            <select className={selectCls} value={c.trigger} onChange={(e) => setC({ ...c, trigger: e.target.value })}>
              <option value="" disabled>{t('اختر', 'Choose')}</option>
              <option value="BookingConfirmed">{t('تأكيد الحجز', 'Booking confirmed')}</option>
              <option value="CheckInDay">{t('تسجيل الوصول', 'Check-in')}</option>
              <option value="CheckOutDay">{t('تسجيل المغادرة', 'Check-out')}</option>
            </select></label>
          {c.trigger && c.trigger !== 'BookingConfirmed' && (
            <div className="grid grid-cols-2 gap-3">
              <label className="relative block"><span className="absolute start-4 top-2 text-xs text-ink/60">{t('اليوم', 'Day')}</span>
                <select className={selectCls} value={c.offsetDays} onChange={(e) => setC({ ...c, offsetDays: +e.target.value })}>
                  {days.map((d) => <option key={d} value={d}>{d === 0 ? t('في نفس اليوم', 'Same day') : d < 0 ? t(`قبل ${num(-d)} ${-d === 1 ? 'يوم' : 'أيام'}`, `${-d} day(s) before`) : t(`بعد ${num(d)} ${d === 1 ? 'يوم' : 'أيام'}`, `${d} day(s) after`)}</option>)}
                </select></label>
              <label className="relative block"><span className="absolute start-4 top-2 text-xs text-ink/60">{t('الساعة', 'Time')}</span>
                <select className={selectCls} value={c.sendTime} onChange={(e) => setC({ ...c, sendTime: e.target.value })}>
                  {HOURS.map((h) => <option key={h} value={h}>{clock(h, ar)}</option>)}
                </select></label>
            </div>
          )}
          {c.trigger === 'BookingConfirmed' && <p className="text-sm text-ink/60">{t('تُرسل بعد 5 دقائق من إتمام الضيف للحجز.', 'Sent 5 minutes after the guest books.')}</p>}
        </div>
      </Dialog>
    )
  }
  const options = [
    ['none', t('عدم الجدولة', 'Don’t schedule')],
    ['booked', t('بعد 5 دقائق من إتمام الضيف للحجز', '5 minutes after the guest books')],
    ['before-in', t('الساعة 10:00 ص قبل يوم من تسجيل الوصول', '10:00 AM, 1 day before check-in')],
    ['before-out', t('الساعة 6:00 م قبل يوم من تسجيل المغادرة', '6:00 PM, 1 day before check-out')],
    ['custom', pick === 'custom' && value.trigger !== 'Manual' ? `${t('وقت مخصص', 'Custom time')}: ${scheduleLabel(value, t, ar, num)}` : t('وقت مخصص', 'Custom time')],
  ]
  return (
    <Dialog title={t('جدولة رسالة', 'Schedule a message')} subtitle={t('سيتم إرسال الرسالة حسب توقيت السعودية.', 'Messages are sent on Saudi time.')} onClose={onClose}
      footer={<><button type="button" onClick={onClose} className="font-semibold underline">{t('إلغاء', 'Cancel')}</button><button type="button" onClick={() => onApply(pick === 'custom' ? value : PRESETS.find((p) => p.id === pick))} className="rounded-xl bg-ink px-8 py-3 font-semibold text-white">{t('تطبيق', 'Apply')}</button></>}>
      <div className="space-y-3">
        {options.map(([id, label]) => (
          <button key={id} type="button" onClick={() => (id === 'custom' ? setCustom(true) : setPick(id))} aria-pressed={pick === id}
            className={`block w-full rounded-xl px-5 py-4 text-start font-semibold transition ${pick === id ? 'border-2 border-ink' : 'border border-black/20 hover:border-ink/60'}`}>{label}</button>
        ))}
      </div>
    </Dialog>
  )
}

function MissingDialog({ rows, onClose }) {
  const { t, ar } = useLang()
  return (
    <Dialog title={t('إضافة المعلومات الناقصة', 'Add missing details')} subtitle={t('يمكنك استخدام هذا الرد مع كل الوحدات بعد إضافة المعلومات الناقصة.', 'Add the missing details so this reply works for every listing.')} onClose={onClose}
      footer={<button type="button" onClick={onClose} className="font-semibold underline">{t('إغلاق', 'Close')}</button>}>
      <div className="space-y-6">
        {rows.map(({ listing, keys }) => (
          <section key={listing.id}>
            <div className="mb-3 flex items-center gap-3"><Img src={listing.image} className="size-12 rounded-lg object-cover" /><b className="min-w-0 flex-1 truncate">{listing.title}</b></div>
            <div className="space-y-3">
              {keys.map((k) => { const info = tokenInfo(k); return (
                <Link key={k} to={`/host/properties/${listing.id}/extras`} className="flex items-center gap-3 rounded-2xl border border-black/15 px-5 py-4 font-medium transition hover:border-ink">
                  <Wifi className="size-5 shrink-0 stroke-[1.5]" /><span className="flex-1">{t(`إضافة ${info.ar}`, `Add ${info.en}`)}</span>{ar ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
                </Link>
              ) })}
            </div>
          </section>
        ))}
      </div>
    </Dialog>
  )
}

const blank = { id: null, name: '', body: '', trigger: 'Manual', offsetDays: 0, sendTime: null, propertyIds: [], isActive: true }

/**
 * "Manage quick replies": the replies on one side, the selected one in an editor with its placeholders as chips.
 * Hosts keep them on the server (they can be scheduled per listing); guests keep a short list in this browser.
 */
export default function QuickRepliesPage({ isHost, localReplies, onLocalChange, validate, onBack, onChanged }) {
  const { t, ar, num, date } = useLang()
  const toast = useToast()
  const [templates, setTemplates] = useState(null)
  const [listings, setListings] = useState([])
  const [draft, setDraft] = useState(null)
  const [saved, setSaved] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [busy, setBusy] = useState(false)
  const editor = useRef({})
  const guestMode = !isHost

  useEffect(() => {
    if (!isHost) { setTemplates(localReplies.map(normalizeReply).map((r, i) => ({ ...blank, id: i, name: r.title, body: r.text }))); return }
    Promise.all([api.get('/api/host/templates'), api.get('/api/host/templates/listings')])
      .then(([tpls, ls]) => { setTemplates(tpls); setListings(ls) }).catch((e) => toast(errorText(e, t), 'error'))
  }, [isHost]) // eslint-disable-line react-hooks/exhaustive-deps

  const listingsFor = (tpl) => (tpl.propertyIds?.length ? listings.filter((l) => tpl.propertyIds.includes(l.id)) : listings)
  const missingRows = (tpl) => { const keys = detailKeys(tpl.body); return keys.length ? listingsFor(tpl).map((l) => ({ listing: l, keys: keys.filter((k) => l.missing.includes(k)) })).filter((r) => r.keys.length) : [] }
  const open = (tpl) => { const d = { ...blank, ...tpl, propertyIds: tpl.propertyIds || [] }; setDraft(d); setSaved(d) }
  const dirty = draft && JSON.stringify(draft) !== JSON.stringify(saved)
  const blocked = draft && (validate(draft.body) || validate(draft.name))
  const canSave = draft && draft.body.trim() && draft.name.trim() && !blocked && (dirty || draft.id == null) && draft.body.length <= (isHost ? 2000 : MAX_QUICK_REPLY_LENGTH)

  const save = async () => {
    setBusy(true)
    try {
      if (isHost) {
        const body = { name: draft.name.trim(), body: draft.body.trim(), trigger: draft.trigger, propertyId: null, isActive: true, propertyIds: draft.propertyIds, offsetDays: draft.offsetDays || 0, sendTime: draft.sendTime }
        const out = draft.id == null ? await api.post('/api/host/templates', body) : await api.put(`/api/host/templates/${draft.id}`, body)
        setTemplates((list) => [out, ...list.filter((x) => x.id !== out.id)])
        open(out)
      } else {
        const item = { title: draft.name.trim(), text: draft.body.trim() }
        const list = draft.id == null ? [...localReplies.map(normalizeReply), item] : localReplies.map(normalizeReply).map((r, i) => (i === draft.id ? item : r))
        onLocalChange(list)
        setTemplates(list.map((r, i) => ({ ...blank, id: i, name: r.title, body: r.text })))
        open({ ...blank, id: draft.id ?? list.length - 1, name: item.title, body: item.text })
      }
      toast(t('تم حفظ الرد', 'Reply saved'))
      onChanged?.()
    } catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(false) }
  }
  const remove = async () => {
    if (draft.id == null) { setDraft(null); return }
    setBusy(true)
    try {
      if (isHost) { await api.del(`/api/host/templates/${draft.id}`); setTemplates((list) => list.filter((x) => x.id !== draft.id)) }
      else { const list = localReplies.map(normalizeReply).filter((_, i) => i !== draft.id); onLocalChange(list); setTemplates(list.map((r, i) => ({ ...blank, id: i, name: r.title, body: r.text }))) }
      setDraft(null)
      toast(t('تم حذف الرد', 'Reply deleted'))
      onChanged?.()
    } catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(false) }
  }

  const sorted = useMemo(() => templates || [], [templates])
  if (!templates) return <div className="grid h-full w-full place-items-center"><Spinner /></div>
  const full = !isHost && templates.length >= MAX_QUICK_REPLIES
  const missing = draft && isHost ? missingRows(draft) : []

  const list = (
    <div className={`relative min-h-0 w-full flex-col border-e border-black/10 lg:w-[440px] lg:shrink-0 ${draft ? 'hidden' : 'flex'}`}>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-28 pt-5">
        <button type="button" onClick={onBack} className="grid size-11 place-items-center rounded-full bg-black/5 transition hover:bg-black/10" aria-label={t('رجوع للرسائل', 'Back to messages')}><ArrowRight className="size-5 ltr:rotate-180" /></button>
        <h2 className="mt-5 text-3xl font-bold">{t('إدارة الردود السريعة', 'Manage quick replies')}</h2>
        <p className="mt-3 leading-7 text-ink/60">{isHost ? t('يمكنك إعداد ردود على الأسئلة الشائعة وتحديد موعد إرسالها.', 'Set up replies to common questions and schedule when they’re sent.') : t('جهّز ردودك المتكررة واستخدمها من مربع الكتابة بضغطة واحدة.', 'Save the replies you use often.')}</p>
        <div className="mt-6 space-y-4">
          {sorted.length === 0 && <p className="rounded-2xl border border-dashed border-black/20 p-6 text-center text-sm text-ink/55">{t('لا توجد لديك ردود سريعة حتى الآن', 'No quick replies yet')}</p>}
          {sorted.map((tpl) => {
            const warn = isHost ? missingRows(tpl) : []
            const count = listingsFor(tpl).length
            return (
              <button key={tpl.id} type="button" onClick={() => open(tpl)} className="block w-full rounded-2xl border border-black/15 p-5 text-start transition hover:border-ink/60">
                <span className="block text-lg font-semibold">{tpl.name}</span>
                <span className="mt-1.5 line-clamp-1 text-ink/60">{readable(tpl.body, ar, guestMode)}</span>
                {isHost && <span className="mt-2 block text-sm text-ink/55">{t(`${num(count)} ${count === 1 ? 'وحدة' : 'وحدات'}`, `${count} listing${count === 1 ? '' : 's'}`)} · {scheduleLabel(tpl, t, ar, num)}</span>}
                {warn.length > 0 && <span className="mt-2.5 flex items-center gap-1.5 text-sm font-medium text-coral"><CircleAlert className="size-4 shrink-0" />{t(`أضِف ${tokenInfo(warn[0].keys[0]).ar} لاستخدام النموذج`, `Add ${tokenInfo(warn[0].keys[0]).en} to use this template`)}</span>}
              </button>
            )
          })}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-5 flex justify-center">
        <button type="button" disabled={full} onClick={() => open(blank)} className="pointer-events-auto flex items-center gap-2 rounded-full bg-ink px-7 py-4 font-semibold text-white shadow-float transition hover:bg-black disabled:opacity-50"><PenLine className="size-4" />{t('إنشاء', 'Create')}</button>
      </div>
    </div>
  )

  if (!draft) {
    return (
      <div className="flex h-full min-h-0 w-full">
        {list}
        <div className="hidden min-w-0 flex-1 place-items-center p-8 text-center lg:grid">
          <div>
            <span className="mx-auto grid size-24 place-items-center rounded-[1.75rem] bg-gradient-to-br from-sky-300 to-brand-600 text-white shadow-lg"><MessagesSquare className="size-11" /></span>
            <h3 className="mt-6 text-2xl font-bold">{t('ردودك السريعة', 'Your quick replies')}</h3>
            <p className="mt-2 text-ink/60">{t('تعديل أو إنشاء قالب رسالة جديد.', 'Edit or create a new message template.')}</p>
          </div>
        </div>
      </div>
    )
  }

  const editorPane = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-5 md:px-10">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => setDraft(null)} className="grid size-11 shrink-0 place-items-center rounded-full bg-black/5 transition hover:bg-black/10" aria-label={t('رجوع', 'Back')}><ArrowRight className="size-5 ltr:rotate-180" /></button>
          <h2 className="text-xl font-semibold">{t('تعديل النموذج', 'Edit template')}</h2>
        </div>
        <input value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder={t('اسم النموذج', 'Template name')} aria-label={t('اسم النموذج', 'Template name')}
          className="mt-8 w-full bg-transparent text-4xl font-bold outline-none placeholder:text-ink/30" />
        <div className="mt-6">
          <TokenEditor key={draft.id ?? 'new'} value={draft.body} onChange={(body) => setDraft((d) => ({ ...d, body }))} guestMode={guestMode} editorRef={editor} placeholder={isHost ? t('اكتب رسالة إلى ضيفك.', 'Write a message to your guest.') : t('اكتب نص الرد.', 'Write the reply.')} />
        </div>
        {blocked && <p className="mt-3 rounded-xl bg-coral/10 px-3 py-2 text-sm text-coral">{t('لا يمكن أن يحتوي الرد على أرقام جوال أو روابط أو حسابات خارجية.', 'Replies cannot include phone numbers, links or outside accounts.')}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-black/10 px-6 py-4 md:px-10">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setDialog('details')} className="grid size-10 place-items-center rounded-full bg-black/5 transition hover:bg-black/10" aria-label={t('إضافة التفاصيل', 'Add details')}><Plus className="size-5" /></button>
          <button type="button" onClick={() => setDialog('details')} className="rounded-full bg-sky-100 px-4 py-2 text-sm font-semibold text-sky-800 transition hover:bg-sky-200">{t('إضافة التفاصيل', 'Add details')}</button>
        </div>
        {draft.updatedAt && <span className="text-sm text-ink/55">{t('آخر تعديل بتاريخ', 'Last edited')} {date(draft.updatedAt, { day: 'numeric', month: 'long', year: 'numeric' })}</span>}
        {!isHost && (
          <div className="flex w-full items-center justify-between gap-3 pt-2">
            <button type="button" onClick={remove} disabled={busy} className="font-semibold underline">{draft.id == null ? t('إلغاء', 'Cancel') : t('حذف الرد', 'Delete reply')}</button>
            <button type="button" onClick={save} disabled={!canSave || busy} className="rounded-xl bg-ink px-8 py-3 font-semibold text-white disabled:bg-black/10 disabled:text-ink/35">{busy ? <Spinner className="size-4" /> : t('حفظ', 'Save')}</button>
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div className="flex h-full min-h-0 w-full flex-col lg:flex-row">
      {editorPane}
      {isHost && (
        <aside className="flex shrink-0 flex-col border-black/10 max-lg:border-t lg:w-[400px] lg:border-s">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-4 pt-6 lg:px-8">
            <h3 className="text-xl font-semibold">{t('مراجعة النموذج', 'Review template')}</h3>
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-black/15 p-5">
              <div><div className="text-sm text-ink/60">{t('اختيار الوحدات', 'Listings')}</div><div className="mt-1 font-semibold">{draft.propertyIds.length ? t(`تم اختيار ${num(draft.propertyIds.length)}`, `${draft.propertyIds.length} selected`) : t(`كل الوحدات (${num(listings.length)})`, `All listings (${listings.length})`)}</div></div>
              <button type="button" onClick={() => setDialog('listings')} className="rounded-lg bg-black/5 px-4 py-2 text-sm font-semibold transition hover:bg-black/10">{t('تعديل', 'Edit')}</button>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-black/15 p-5">
              <div><div className="text-sm text-ink/60">{t('سيتم الإرسال', 'Sends')}</div><div className="mt-1 font-semibold">{draft.trigger === 'Manual' ? t('لم يتم تحديد موعد', 'Not scheduled') : scheduleLabel(draft, t, ar, num)}</div></div>
              <button type="button" onClick={() => setDialog('schedule')} className="rounded-lg bg-black/5 px-4 py-2 text-sm font-semibold transition hover:bg-black/10">{t('تعديل', 'Edit')}</button>
            </div>
            {missing.length > 0 && (
              <div className="rounded-2xl bg-coral/10 p-5 text-sm text-coral">
                <div className="flex items-center gap-1.5 font-semibold"><CircleAlert className="size-4" />{draft.trigger === 'Manual' ? t('بعض الوحدات تنقصها معلومات', 'Some listings are missing details') : t('إجراء مطلوب: لن تُرسل الرسالة لهذه الوحدات', 'Action needed: it won’t be sent for these listings')}</div>
                <p className="mt-1 text-coral/90">{t(`${num(missing.length)} من الوحدات تنقصها معلومات يستخدمها هذا الرد.`, `${missing.length} listing(s) lack details this reply uses.`)}</p>
                <button type="button" onClick={() => setDialog('missing')} className="mt-2 font-semibold underline">{t('إضافة المعلومات الناقصة', 'Add missing details')}</button>
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center justify-between border-t border-black/10 px-6 py-4 lg:px-8">
            <button type="button" onClick={remove} disabled={busy} className="font-semibold hover:underline">{draft.id == null ? t('إلغاء', 'Cancel') : t('حذف النموذج', 'Delete template')}</button>
            <button type="button" onClick={save} disabled={!canSave || busy} className="min-w-28 rounded-xl bg-ink px-8 py-3.5 font-semibold text-white transition hover:bg-black disabled:bg-black/10 disabled:text-ink/35">{busy ? <Spinner className="mx-auto size-4" /> : t('حفظ', 'Save')}</button>
          </div>
        </aside>
      )}
      {dialog === 'details' && <DetailsDialog guestMode={guestMode} onClose={() => setDialog(null)} onDone={(keys) => { setDialog(null); requestAnimationFrame(() => editor.current.insert?.(keys)) }} />}
      {dialog === 'listings' && <ListingsDialog listings={listings} value={draft.propertyIds} onClose={() => setDialog(null)} onApply={(ids) => { setDraft({ ...draft, propertyIds: ids }); setDialog(null) }} />}
      {dialog === 'schedule' && <ScheduleDialog value={draft} onClose={() => setDialog(null)} onApply={(s) => { setDraft({ ...draft, trigger: s.trigger, offsetDays: s.offsetDays || 0, sendTime: s.sendTime || null }); setDialog(null) }} />}
      {dialog === 'missing' && <MissingDialog rows={missing} onClose={() => setDialog(null)} />}
    </div>
  )
}
