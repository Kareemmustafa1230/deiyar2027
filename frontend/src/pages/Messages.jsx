import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { Archive, ArchiveRestore, ArrowRight, ArrowUp, Ban, CalendarDays, Check, CheckCheck, ChevronDown, CircleHelp, Ellipsis, EyeOff, HandHeart, House, LifeBuoy, MessageSquare, MessagesSquare, Plus, Search, Settings, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import { Img, Spinner } from '../components/ui'
import { EmptyRow, Loadable } from '../components/kit'
import ConversationPanel from '../components/ConversationPanel'
import MessagesIntro from '../components/MessagesIntro'
import MessagingSettings from '../components/MessagingSettings'
import QuickRepliesPage from '../components/QuickRepliesPage'
import { readable } from '../lib/replyTokens'
import SupportChat, { SupportAvatar } from '../components/SupportChat'
import { api, qs } from '../lib/api'
import { useAuth, useFetch } from '../lib/store'
import { useLang } from '../lib/i18n'
import { guestsLabel } from '../lib/format'
import { composeInsert, conversationTitle, defaultQuickReplies, fillReply, normalizeReply, stayLabel, suggestReplies, useInboxPrefs } from '../lib/inboxPrefs'

/** A quick hint while typing. The server's ContactFilter makes the real decision and records violations. */
const toLatin = (s) => s.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
export function contactKind(text) {
  const s = toLatin(text).replace(/\b(BK|DY|CL|TR)\d{4,}\b/gi, ' ')
    .replace(/(?<![\d/.-])\d{1,2}[/.-]\d{1,2}[/.-](20|14)\d{2}(?![\d/.-])/g, ' ').replace(/(?<![\d:])([01]?\d|2[0-3]):[0-5]\d(?![\d:])/g, ' ')
  if (/[a-z0-9._%+-]+\s*(@|\(at\)|\[at\])\s*[a-z0-9.-]+\s*\.\s*[a-z]{2,}/i.test(s)) return 'email'
  if (/(https?:|data:|www\.|wa\.me|t\.me|bit\.ly)/i.test(s) || /\b[a-z0-9-]{2,}\s*(\.|dot|دوت)\s*(com|net|org|sa|me|io|ly|co|app|link|info|xyz|online|store|site)\b/i.test(s)) return 'link'
  if (/\d{9,}/.test(s.replace(/(?<=\d)[^\d\p{L}]+(?=\d)/gu, ''))) return 'phone'
  if (/(واتس|واتساب|whats\s*app|سناب|انستا|instagram|تلجرام|telegram)\s*[:：]?\s*\S{4,}/i.test(s) || /(^|\s)@[a-z0-9_.]{3,}/i.test(s)) return 'social'
  return null
}

const blockedText = {
  phone: ['لا يمكن إرسال أرقام الجوال في المحادثة', 'Phone numbers cannot be shared in chat'],
  link: ['لا يمكن إرسال الروابط أو الصور في المحادثة', 'Links and images cannot be shared in chat'],
  email: ['لا يمكن إرسال عناوين البريد الإلكتروني في المحادثة', 'E-mail addresses cannot be shared in chat'],
  social: ['لا يمكن إرسال حسابات التواصل الاجتماعي في المحادثة', 'Social accounts cannot be shared in chat'],
}

/** The sender's explanation for a message the server refused. */
export function blockedNotice(e, t, when) {
  if (e.code === 'chat_restricted') return e.body?.restricted
    ? t('المحادثة موقوفة لحين مراجعة الإدارة.', 'Chat is off until an admin reviews your account.')
    : t(`المحادثة موقوفة مؤقتًا حتى ${when(e.body?.until)}.`, `Chat is paused until ${when(e.body?.until)}.`)
  if (e.code !== 'contact_info_blocked') return t('لم تُرسل الرسالة، حاول مرة أخرى', 'Could not send')
  const b = e.body || {}
  const what = b.split
    ? t('اكتشفنا رقمًا مقسّمًا على أكثر من رسالة، فحجبنا الرسالة وأخفينا الأجزاء السابقة.', 'We detected a number split across messages, so this message was blocked and the earlier parts were hidden.')
    : t(`${blockedText[b.kind || 'phone'][0]}، ولم تصل الرسالة إلى الطرف الآخر.`, `${blockedText[b.kind || 'phone'][1]}. The message was not delivered.`)
  const penalty = {
    warning: t('هذا تحذير أول.', 'This is your first warning.'),
    final_warning: t('هذا آخر تحذير، وستؤدي المحاولة التالية إلى إيقاف المحادثة مؤقتًا.', 'Final warning: another attempt will pause your chat.'),
    muted: t(`تم إيقاف المحادثة حتى ${when(b.until)}.`, `Your chat is paused until ${when(b.until)}.`),
    restricted: t('تم تقييد المحادثة لحين مراجعة الإدارة.', 'Your chat is restricted until an admin reviews your account.'),
  }[b.action]
  return `${what} ${penalty || ''}`.trim()
}

const SUPPORT_CHAT = 'support'
const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' })

/** The welcome reply, filled with the guest's name and the listing. */
function welcomeTemplate(replies, isHost, t) {
  const all = replies.map(normalizeReply)
  return (all.find((r) => /ترحيب|welcome/i.test(r.title)) || all.find((r) => /تأكيد الحجز|confirm/i.test(r.title)) || normalizeReply(defaultQuickReplies(isHost, t)[0])).text
}

/** Matches the latest message to the user's own quick replies by topic. */
const TOPICS = [
  [/واي ?فاي|wi-?fi|انترنت|إنترنت|internet|شبكة/i, /واي ?فاي|wi-?fi/i],
  [/مبكر|بدري|early/i, /مبكر|early/i],
  [/متأخر|late/i, /متأخر|late/i],
  [/عنوان|موقع|لوكيشن|location|address|وين المكان|الاتجاه/i, /الوصول|الاتجاهات|address|direction|arriv/i],
  [/مغادرة|خروج|check.?out/i, /المغادرة|check.?out/i],
  [/دخول|وصول|check.?in|arriv/i, /قبل تسجيل الوصول|check.?in/i],
]
function matchReplies(message, replies) {
  const text = message || ''
  return replies.map(normalizeReply).filter((r) => TOPICS.some(([q, title]) => q.test(text) && title.test(r.title))).slice(0, 2)
}

function QuickReplyPicker({ open, replies, preview, onPick, onClose, onManage }) {
  const { t } = useLang()
  useEffect(() => {
    if (!open) return undefined
    const esc = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[1500] flex items-end justify-center bg-black/45 sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="quick-picker-title" className="flex max-h-[85vh] w-full flex-col overflow-hidden rounded-t-[2rem] bg-white shadow-float sm:max-w-xl sm:rounded-[2rem]">
        <header className="relative flex h-16 shrink-0 items-center justify-center px-16">
          <button type="button" onClick={onManage} className="absolute start-5 grid size-9 place-items-center rounded-full transition hover:bg-black/5" aria-label={t('إدارة الردود السريعة', 'Manage quick replies')}><SlidersHorizontal className="size-5" /></button>
          <h2 id="quick-picker-title" className="font-semibold">{t('الردود السريعة', 'Quick replies')}</h2>
          <button type="button" onClick={onClose} className="absolute end-5 grid size-9 place-items-center rounded-full transition hover:bg-black/5" aria-label={t('إغلاق', 'Close')}><X className="size-5" /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pb-6 pt-1">
          {replies.length === 0 && (
            <div className="py-10 text-center text-sm text-ink/55">
              {t('لا توجد لديك ردود سريعة حتى الآن.', 'You have no quick replies yet.')}
              <button type="button" onClick={onManage} className="mt-3 block w-full font-semibold underline">{t('أضف ردًا', 'Add a reply')}</button>
            </div>
          )}
          {replies.map(normalizeReply).map((r, i) => (
            <button key={`${i}-${r.title}`} type="button" onClick={() => onPick(r.text)} className="block w-full rounded-2xl border border-black/15 px-5 py-4 text-start transition hover:border-ink hover:bg-black/[.02]">
              <span className="block font-semibold">{r.title}</span>
              <span className="mt-1 line-clamp-1 text-sm text-ink/60">{preview(r.text)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

function Thread({ conv, booking, isHost, status, panelOpen, quickReplies, renderReply, showSuggestions, onOpenPanel, onBack, onSent, onManageReplies }) {
  const { t, date, time, num, ar } = useLang()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [picker, setPicker] = useState(false)
  const [plus, setPlus] = useState(false)
  const end = useRef(null)
  const box = useRef(null)
  const when = (d) => `${date(d, { day: 'numeric', month: 'long' })} ${time(d)}`
  const kind = contactKind(text)
  const role = conv.user.role === 'Host' ? t('المضيف', 'Host') : t('ضيف', 'Guest')
  const place = booking?.property || conv.property
  const fill = { name: conv.user.fullName.split(' ')[0], place: place?.title || '' }
  const title = conversationTitle(conv.user, booking, isHost, t, num)
  const [focusAt, setFocusAt] = useState(0)
  const insert = (value) => { setText(value); setErr(''); setPicker(false); setPlus(false); setFocusAt((n) => n + 1) }
  useEffect(() => {
    const el = box.current
    if (!focusAt || !el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [focusAt])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [conv.messages.length, conv.user.id])
  useEffect(() => {
    const h = (e) => insert(e.detail)
    window.addEventListener('compose-insert', h)
    return () => window.removeEventListener('compose-insert', h)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => {
    const out = []
    for (const m of conv.messages) {
      const k = dayKey(m.createdAt)
      if (out.at(-1)?.key !== k) out.push({ key: k, at: m.createdAt, items: [] })
      out.at(-1).items.push(m)
    }
    return out
  }, [conv.messages])
  const latest = conv.messages.at(-1)
  const canSuggest = showSuggestions && !text && latest && !latest.mine && !latest.masked
  const fromReplies = canSuggest ? matchReplies(latest.body, quickReplies) : []
  const suggestions = canSuggest ? [...fromReplies.map((r) => ({ label: r.title, reply: r.text })), ...suggestReplies(latest.body, { isHost, booking, t }).map((s) => ({ label: s, text: s }))].slice(0, 3) : []
  const applyReply = async (template) => { try { insert(await renderReply(template, conv, booking)) } catch { insert(fillReply(template, fill)) } }
  const range = booking && `${date(booking.checkIn, { day: 'numeric', month: 'short' })}–${date(booking.checkOut, { day: 'numeric', month: 'short' })}`
  const event = booking && (booking.status === 'Cancelled'
    ? t(`تم إلغاء الحجز بتاريخ ${range}`, `The booking for ${range} was cancelled`)
    : booking.status === 'PendingPayment'
      ? t(`حجز بتاريخ ${range} بانتظار إتمام الدفع`, `Booking for ${range} is waiting for payment`)
      : t(`تم تأكيد الحجز لعدد ${guestsLabel(booking.guests, ar, num)}، مع تاريخ تسجيل وصول ${range}`, `Booking confirmed for ${guestsLabel(booking.guests, ar, num)}, ${range}`))
  const send = async () => {
    if (!text.trim() || busy) return
    setBusy(true); setErr('')
    try { await api.post('/api/messages', { to: conv.user.id, propertyId: conv.property?.id || null, body: text.trim() }); setText(''); onSent() }
    catch (e) {
      setErr(blockedNotice(e, t, when))
      if (e.code === 'contact_info_blocked') setText('')
      onSent()
    }
    finally { setBusy(false) }
  }
  const plusItems = [
    [MessagesSquare, t('إرسال رد سريع', 'Send a quick reply'), () => { setPlus(false); setPicker(true) }],
    isHost && booking && booking.status !== 'Cancelled' && [HandHeart, t('إرسال رسالة ترحيب', 'Send a welcome message'), () => { setPlus(false); applyReply(welcomeTemplate(quickReplies, isHost, t)) }],
    [Settings, t('إدارة الردود السريعة', 'Manage quick replies'), () => { setPlus(false); onManageReplies() }],
  ].filter(Boolean)
  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <header className="flex h-[76px] shrink-0 items-center gap-3 border-b border-black/10 px-4 md:px-6">
        <button type="button" className="grid size-10 shrink-0 place-items-center rounded-full bg-black/5 md:hidden" onClick={onBack} aria-label={t('رجوع', 'Back')}><ArrowRight className="size-5 ltr:rotate-180" /></button>
        <Img src={conv.user.avatarUrl} className="size-11 shrink-0 rounded-full object-cover" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-xl font-bold leading-7">{title}</div>
          <div className="truncate text-xs text-ink/55">{role}{place?.title ? ` · ${place.title}` : ''}</div>
        </div>
        {!panelOpen && <button type="button" onClick={onOpenPanel} className="shrink-0 rounded-full bg-black/5 px-5 py-2.5 text-sm font-semibold transition hover:bg-black/10">{booking ? t('عرض الحجز', 'View booking') : t('عرض التفاصيل', 'View details')}</button>}
      </header>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-6 md:px-8">
        {(event || place) && (
          <div className="mx-auto max-w-md text-center text-xs leading-6 text-ink/60">
            {event
              ? <p>{event} <button type="button" onClick={onOpenPanel} className="font-semibold text-ink underline">{t('عرض الحجز', 'View booking')}</button></p>
              : <p>{t(`استفسار عن ${place.title}`, `Inquiry about ${place.title}`)} <Link to={`/property/${place.id}`} className="font-semibold text-ink underline">{t('عرض المكان', 'View listing')}</Link></p>}
          </div>
        )}
        {groups.map((g) => (
          <div key={g.key} className="space-y-2">
            <div className="py-1 text-center text-xs font-semibold text-ink/60">{date(g.at, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
            {g.items.map((m, i) => {
              const prev = g.items[i - 1]
              const first = !prev || prev.mine !== m.mine
              return (
                <div key={m.id} className={first ? 'pt-3' : ''}>
                  {first && !m.mine && <div className="mb-1 ms-11 text-xs text-ink/55">{conv.user.fullName} · {role} · {time(m.createdAt)}</div>}
                  <div className={`flex items-end gap-2 ${m.mine ? 'justify-end' : 'justify-start'}`}>
                    {!m.mine && (first ? <Img src={conv.user.avatarUrl} className="size-9 shrink-0 rounded-full object-cover" /> : <span className="w-9 shrink-0" />)}
                    <div className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-[15px] leading-7 ${m.mine ? 'bg-brand-700 text-white' : 'bg-black/[.05] text-ink'}`}>
                      {m.masked
                        ? <p className={`flex items-center gap-1.5 text-sm italic ${m.mine ? 'text-white/85' : 'text-ink/55'}`}><EyeOff className="size-3.5 shrink-0" />{t('تم إخفاء هذه الرسالة لأنها تحتوي على بيانات تواصل', 'Hidden because it contained contact details')}</p>
                        : <p className="whitespace-pre-wrap break-words">{m.body}</p>}
                      {m.mine && <div className="flex items-center justify-end gap-1 text-[10px] text-white/70">{time(m.createdAt)}{m.isRead ? <CheckCheck className="size-3.5" /> : <Check className="size-3.5" />}</div>}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="px-4 pb-3 pt-2 md:px-6">
        {status?.blocked ? (
          <div className="flex items-start gap-2 rounded-2xl bg-coral/10 p-3 text-sm text-coral">
            <Ban className="mt-0.5 size-4 shrink-0" />
            <div>
              <b>{status.restricted ? t('المحادثة موقوفة لحين مراجعة الإدارة', 'Chat is off until an admin reviews your account') : t(`المحادثة موقوفة حتى ${when(status.until)}`, `Chat is paused until ${when(status.until)}`)}</b>
              <p className="mt-0.5 text-xs">{t('السبب: تكرار محاولة إرسال بيانات تواصل.', 'Reason: repeated attempts to share contact details.')} <Link to={{ search: '?with=support' }} className="font-semibold underline">{t('تواصل مع الدعم', 'Contact support')}</Link></p>
            </div>
          </div>
        ) : (
          <>
            {(kind || err) && <div className="mb-2 flex items-start gap-1.5 rounded-xl bg-coral/10 px-3 py-2 text-xs leading-5 text-coral"><ShieldAlert className="mt-0.5 size-3.5 shrink-0" /><span>{err || t(...blockedText[kind])}</span></div>}
            {suggestions.length > 0 && (
              <div className="mb-2 flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
                <Sparkles className="size-4 shrink-0 text-ink/45" aria-hidden="true" />
                {suggestions.map((s) => <button key={s.label} type="button" onClick={() => (s.reply ? applyReply(s.reply) : insert(s.text))} className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition hover:border-ink/50 ${s.reply ? 'border-sky-300 bg-sky-50 text-sky-900' : 'border-black/15'}`}>{s.label}</button>)}
              </div>
            )}
            <div className="relative rounded-2xl border border-black/30 px-3 pb-2.5 pt-3 transition focus-within:border-ink">
              {plus && (
                <>
                  <button type="button" className="fixed inset-0 z-20 cursor-default" onClick={() => setPlus(false)} aria-label={t('إغلاق القائمة', 'Close menu')} />
                  <div className="absolute start-0 bottom-full z-30 mb-2 w-72 overflow-hidden rounded-2xl bg-white pb-2 shadow-float">
                    <div className="flex justify-start px-3 pt-3"><button type="button" onClick={() => setPlus(false)} className="grid size-8 place-items-center rounded-full hover:bg-black/5" aria-label={t('إغلاق', 'Close')}><X className="size-4" /></button></div>
                    {plusItems.map(([I, label, action]) => (
                      <button key={label} type="button" onClick={action} className="flex w-full items-center gap-3 px-5 py-3.5 text-start text-sm transition hover:bg-black/[.04]"><I className="size-5 shrink-0 stroke-[1.5]" />{label}</button>
                    ))}
                  </div>
                </>
              )}
              <textarea ref={box} rows={2} className="max-h-40 min-h-12 w-full resize-none bg-transparent px-1.5 text-[15px] leading-7 outline-none placeholder:text-ink/45" placeholder={t('اكتب رسالة…', 'Write a message…')} aria-label={t('اكتب رسالة', 'Write a message')} value={text}
                onChange={(e) => { setText(e.target.value); setErr('') }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
              <div className="mt-1 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={() => setPlus(!plus)} aria-expanded={plus} aria-label={t('خيارات إضافية', 'More options')} className="grid size-9 place-items-center rounded-full bg-black/5 transition hover:bg-black/10"><Plus className="size-4" /></button>
                  <button type="button" onClick={() => setPicker(true)} aria-label={t('الردود السريعة', 'Quick replies')} className="grid size-9 place-items-center rounded-full transition hover:bg-black/5"><MessagesSquare className="size-5 stroke-[1.5]" /></button>
                </div>
                <button type="button" className="grid size-9 place-items-center rounded-full bg-ink text-white transition hover:bg-black disabled:bg-black/10 disabled:text-ink/35" disabled={!text.trim() || busy} onClick={send} aria-label={t('أرسل', 'Send')}>
                  {busy ? <Spinner className="size-4" /> : <ArrowUp className="size-4" />}
                </button>
              </div>
            </div>
          </>
        )}
        <p className="mt-1.5 flex items-center gap-1 text-[11px] text-ink/45"><ShieldCheck className="size-3.5 shrink-0" />{t('حرصًا على حمايتك: يتم الحجز والدفع داخل ديار فقط، ولا يمكن إرسال أرقام أو روابط أو صور.', 'For your safety, bookings and payments stay on Diyar; numbers, links and images are not allowed.')}</p>
      </div>
      <QuickReplyPicker open={picker} replies={quickReplies} preview={(x) => (isHost ? readable(x, ar, false) : fillReply(x, fill))} onPick={(x) => { setPicker(false); applyReply(x) }} onClose={() => setPicker(false)} onManage={() => { setPicker(false); onManageReplies() }} />
    </div>
  )
}

const INBOX_PAGE = 20

/** The inbox list, a page at a time. Search, filters and past conversations run on the server. */
function useInbox(path) {
  const [state, setState] = useState({ data: null, total: 0, loading: true, more: false, error: null, ready: false })
  const req = useRef(0)
  const load = useCallback(async (page, keep = 0) => {
    if (!path) { setState((s) => ({ ...s, data: [], total: 0, loading: false, more: false, error: null, ready: true })); return }
    const id = ++req.current
    setState((s) => ({ ...s, loading: page === 1, more: page > 1, error: null }))
    try {
      // A refresh (new message, after sending) reloads as many rows as are shown, so the list does not shrink.
      const size = keep > INBOX_PAGE ? Math.min(100, Math.ceil(keep / INBOX_PAGE) * INBOX_PAGE) : INBOX_PAGE
      const r = await api.page(`${path}${path.includes('?') ? '&' : '?'}page=${page}&pageSize=${size}`)
      if (id !== req.current) return
      setState((s) => {
        const prev = page === 1 ? [] : s.data || []
        const seen = new Set(prev.map((c) => c.user.id))
        const fresh = r.items.filter((c) => !seen.has(c.user.id))
        return { data: [...prev, ...fresh], total: page > 1 && !fresh.length ? prev.length : r.total, loading: false, more: false, error: null, ready: true }
      })
    } catch (error) {
      if (id === req.current) setState((s) => ({ ...s, loading: false, more: false, error }))
    }
  }, [path])
  useEffect(() => {
    setState((s) => ({ ...s, data: null }))
    load(1)
  }, [load])
  const shown = state.data?.length || 0
  return {
    ...state,
    hasMore: shown < state.total,
    reload: () => load(1, shown),
    loadMore: () => { if (!state.more && !state.loading && shown < state.total) load(Math.floor(shown / INBOX_PAGE) + 1) },
    setData: (fn) => setState((s) => ({ ...s, data: fn(s.data || []) })),
  }
}

/** Inbox used by guests (/messages) and hosts (/host/inbox). */
export function Chat({ height = 'h-[calc(100vh-200px)]' }) {
  const { t, date, time, num } = useLang()
  const { user } = useAuth()
  const isHost = user?.role === 'Host'
  const chatStatus = useFetch('/api/messages/status')
  const canContactSupport = user?.role !== 'Admin' && !isHost
  const tickets = useFetch(canContactSupport ? '/api/tickets' : null, [canContactSupport])
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [searching, setSearching] = useState(false)
  const [filter, setFilter] = useState('all')
  const [filterOpen, setFilterOpen] = useState(false)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [showArchive, setShowArchive] = useState(false)
  const [menuFor, setMenuFor] = useState(null)
  const [term, setTerm] = useState('')
  useEffect(() => {
    const h = setTimeout(() => setTerm(q.trim()), 350)
    return () => clearTimeout(h)
  }, [q])
  const listPath = filter === 'support' ? null : '/api/messages' + qs({
    archived: showArchive ? 'true' : 'false',
    unread: unreadOnly,
    filter: ['upcoming', 'current', 'inquiry'].includes(filter) ? filter : '',
    q: term,
  })
  const st = useInbox(listPath)
  const [prefs, updatePrefs] = useInboxPrefs(user?.id)
  const hostTemplates = useFetch(isHost ? '/api/host/templates' : null, [isHost])
  const localReplies = prefs.quickReplies ?? defaultQuickReplies(isHost, t)
  const quickReplies = isHost ? (hostTemplates.data || []).map((x) => ({ title: x.name, text: x.body })) : localReplies.map(normalizeReply)
  const page = params.get('page')
  const setPage = (value) => { const p = new URLSearchParams(params); if (value) p.set('page', value); else p.delete('page'); setParams(p) }
  /** Hosts' replies are filled on the server (listing details, dates…); guests' only need the name and place. */
  const renderReply = async (template, c, b) => (isHost
    ? (await api.post('/api/host/templates/render', { body: template, bookingId: b?.id || null, propertyId: b?.property?.id || c.property?.id || null, guestId: c.user.id })).text
    : fillReply(template, { name: c.user.fullName.split(' ')[0], place: b?.property?.title || c.property?.title || '' }))
  const sel = params.get('with')
  const setSel = (id) => { const p = new URLSearchParams(params); if (id) p.set('with', id); else p.delete('with'); setParams(p) }
  const convs = st.data || []
  const setArchived = async (c, archive) => {
    setMenuFor(null)
    try { await api.post(`/api/messages/${c.user.id}/archive`, { archived: archive }) } catch { return }
    st.setData((list) => list.filter((x) => x.user.id !== c.user.id))
    if (sel === c.user.id) { setPanelOpen(false); setSel(null) }
  }
  // Past conversations used to be kept in this browser: move them to the account once, so every device agrees.
  useEffect(() => {
    const local = Object.entries(prefs.archived || {})
    if (!user || !local.length) return
    Promise.allSettled(local.map(([id, at]) => api.post(`/api/messages/${id}/archive`, { archived: true, at })))
      .then(() => { updatePrefs({ archived: {} }); st.reload() })
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const supportOpen = sel === SUPPORT_CHAT
  // The open conversation with all stays between the two people. A booked guest/host with no messages yet gets an empty thread from the server.
  const one = useFetch(sel && !supportOpen ? `/api/messages/${sel}` : null, [sel])
  const conv = supportOpen || !sel ? null : (one.data?.user?.id === sel ? one.data : convs.find((c) => c.user.id === sel) || null)
  const openTicket = tickets.data?.find((x) => x.status !== 'Closed')
  const supportName = t('دعم ديار', 'Diyar support')
  const stays = conv?.stays || (conv?.stay ? [conv.stay] : [])
  const filters = [
    ['all', MessageSquare, t('الكل', 'All')],
    ['upcoming', CalendarDays, t('الحجوزات القادمة', 'Upcoming stays')],
    ['current', House, isHost ? t('المقيمون حاليًا', 'Staying now') : t('إقامتي الحالية', 'My current stay')],
    ['inquiry', CircleHelp, t('الاستفسارات', 'Inquiries')],
    canContactSupport && ['support', LifeBuoy, t('الدعم', 'Support')],
  ].filter(Boolean)
  const showSupport = canContactSupport && !showArchive && (filter === 'all' || filter === 'support') && (!unreadOnly || openTicket?.lastFromStaff) && (!term || supportName.includes(term))

  useEffect(() => {
    const h = () => { st.reload(); one.reload() }
    window.addEventListener('chat-message', h)
    return () => window.removeEventListener('chat-message', h)
  }, [st.reload, one.reload]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const h = (e) => { if (e.detail?.type === 'support') tickets.reload() }
    window.addEventListener('app-notification', h)
    return () => window.removeEventListener('app-notification', h)
  }, [tickets.reload]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (conv?.unread) api.post(`/api/messages/${conv.user.id}/read`).then(() => st.setData((list) => list.map((c) => (c.user.id === conv.user.id ? { ...c, unread: 0 } : c)))).catch(() => {})
  }, [conv?.user.id, conv?.unread]) // eslint-disable-line react-hooks/exhaustive-deps

  // Like the main inbox, past conversations open on the most recent one when there's room to show it.
  useEffect(() => {
    if (showArchive && !sel && convs[0] && window.innerWidth >= 768) setSel(convs[0].user.id)
  }, [showArchive]) // eslint-disable-line react-hooks/exhaustive-deps

  const today = dayKey(new Date())
  const row = (c) => {
    const stay = c.stay
    const image = stay?.property?.image || c.property?.image
    const placeTitle = stay?.property?.title || c.property?.title
    const context = [stay ? stayLabel(stay, t, date) : placeTitle ? t('استفسار', 'Inquiry') : (c.user.role === 'Host' ? t('المضيف', 'Host') : t('ضيف', 'Guest')), placeTitle].filter(Boolean).join(' • ')
    return (
      <div key={c.user.id} className="group relative">
      <button type="button" onClick={() => setSel(c.user.id)} aria-current={sel === c.user.id ? 'true' : undefined}
        className={`relative flex w-full items-start gap-3.5 rounded-2xl p-3.5 text-start transition max-md:pe-12 ${sel === c.user.id ? 'bg-black/[.05]' : 'hover:bg-black/[.03]'}`}>
        <span className="relative shrink-0">
          <Img src={c.user.avatarUrl} className="size-14 rounded-full object-cover" />
          {image && <Img src={image} className="absolute -bottom-1 -end-1 size-7 rounded-lg border-2 border-white object-cover" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2 text-xs text-ink/55">
            <span className="truncate">{context}</span>
            <span className={`shrink-0 transition md:group-hover:invisible md:group-focus-within:invisible ${c.unread ? 'font-semibold text-ink' : ''}`}>{dayKey(c.at) === today ? time(c.at) : date(c.at, { day: 'numeric', month: 'numeric' })}</span>
          </span>
          <b className="mt-0.5 block truncate">{conversationTitle(c.user, stay, isHost, t, num)}</b>
          <span className="mt-0.5 flex items-center justify-between gap-2">
            <span className={`line-clamp-2 text-sm ${c.unread ? 'font-medium text-ink' : 'text-ink/55'}`}>{c.lastMine && `${t('أنت', 'You')}: `}{c.lastMasked ? t('رسالة مخفية', 'Hidden message') : c.last}</span>
            {c.unread > 0 && <span className="grid min-w-5 shrink-0 place-items-center rounded-full bg-coral px-1.5 text-[11px] font-semibold text-white">{c.unread}</span>}
          </span>
        </span>
      </button>
        <button type="button" onClick={() => setMenuFor(menuFor === c.user.id ? null : c.user.id)} aria-expanded={menuFor === c.user.id} aria-label={t(`خيارات محادثة ${c.user.fullName}`, `Options for ${c.user.fullName}`)}
          className="absolute end-2 top-2 z-10 grid size-9 place-items-center rounded-full border border-black/10 bg-white shadow-sm transition md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"><Ellipsis className="size-4" /></button>
        {menuFor === c.user.id && (
          <>
            <button type="button" className="fixed inset-0 z-20 cursor-default" onClick={() => setMenuFor(null)} aria-label={t('إغلاق القائمة', 'Close menu')} />
            <div className="absolute end-2 top-12 z-30 w-44 overflow-hidden rounded-2xl border border-black/10 bg-white py-1 shadow-float">
              <button type="button" onClick={() => setArchived(c, !showArchive)} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-start text-sm font-medium hover:bg-black/[.04]">
                {showArchive ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}{showArchive ? t('إرجاع للمحادثات', 'Restore') : t('نقل للمحادثات السابقة', 'Archive')}
              </button>
            </div>
          </>
        )}
      </div>
    )
  }

  if (isHost && supportOpen) return <Navigate to="/host/support" replace />
  const filterLabel = filters.find(([k]) => k === filter)?.[2]

  return (
    <Loadable state={{ data: st.ready || null, loading: !st.ready, error: st.ready ? null : st.error, reload: st.reload }}>
      {() => (
        <div className={`card relative flex overflow-hidden bg-white ${height} min-h-[520px]`}>
          <MessagesIntro ready={st.ready} />
          <MessagingSettings open={settingsOpen} onClose={() => setSettingsOpen(false)} onOpenQuickReplies={() => setPage('quick-replies')}
            suggestions={prefs.suggestions} onSuggestionsChange={(value) => updatePrefs({ suggestions: value })} onOpenArchive={() => { setFilter('all'); setUnreadOnly(false); setShowArchive(true) }} />
          {page === 'quick-replies' ? (
            <QuickRepliesPage isHost={isHost} localReplies={localReplies} onLocalChange={(list) => updatePrefs({ quickReplies: list })} validate={contactKind} onBack={() => setPage(null)} onChanged={() => isHost && hostTemplates.reload()} />
          ) : (<>
          <div className={`min-h-0 w-full shrink-0 flex-col border-e border-black/10 md:flex md:w-[360px] ${sel ? 'hidden' : 'flex'}`}>
            <header className="flex h-[76px] shrink-0 items-center gap-2 px-5">
              {searching ? (
                <div className="flex w-full items-center gap-3">
                  <label className="flex min-w-0 flex-1 items-center gap-2 rounded-full border-2 border-ink px-4 py-2.5">
                    <Search className="size-4 shrink-0" />
                    <input autoFocus className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink/50" placeholder={t('البحث في جميع الرسائل', 'Search all messages')} aria-label={t('البحث في جميع الرسائل', 'Search all messages')} value={q} onChange={(e) => setQ(e.target.value)} />
                    {q && <button type="button" onClick={() => setQ('')} aria-label={t('مسح', 'Clear')}><X className="size-4" /></button>}
                  </label>
                  <button type="button" onClick={() => { setSearching(false); setQ('') }} className="shrink-0 text-sm font-semibold hover:underline">{t('إلغاء', 'Cancel')}</button>
                </div>
              ) : (
                <>
                  {showArchive && <button type="button" onClick={() => setShowArchive(false)} className="grid size-10 shrink-0 place-items-center rounded-full bg-black/5 transition hover:bg-black/10" aria-label={t('رجوع للمحادثات', 'Back to conversations')}><ArrowRight className="size-5 ltr:rotate-180" /></button>}
                  <h2 className="min-w-0 flex-1 truncate text-2xl font-bold">{showArchive ? t('المحادثات السابقة', 'Past conversations') : t('الرسائل', 'Messages')}</h2>
                  <button type="button" onClick={() => setSearching(true)} className="grid size-10 shrink-0 place-items-center rounded-full bg-black/5 transition hover:bg-black/10" aria-label={t('بحث', 'Search')}><Search className="size-5" /></button>
                  {!showArchive && <button type="button" onClick={() => setSettingsOpen(true)} className="grid size-10 shrink-0 place-items-center rounded-full bg-black/5 transition hover:bg-black/10" aria-label={t('إعدادات المراسلة', 'Messaging settings')}><Settings className="size-5" /></button>}
                </>
              )}
            </header>
            {!showArchive && (
              <div className="flex shrink-0 items-center gap-2 px-5 pb-3">
                <div className="relative">
                  <button type="button" onClick={() => setFilterOpen(!filterOpen)} aria-expanded={filterOpen} className="flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white">
                    {filterLabel}<ChevronDown className={`size-4 transition ${filterOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {filterOpen && (
                    <>
                      <button type="button" className="fixed inset-0 z-20 cursor-default" onClick={() => setFilterOpen(false)} aria-label={t('إغلاق القائمة', 'Close menu')} />
                      <div className="absolute start-0 top-full z-30 mt-2 w-60 overflow-hidden rounded-2xl bg-white p-1.5 shadow-float">
                        {filters.map(([k, I, label]) => (
                          <button key={k} type="button" onClick={() => { setFilter(k); setFilterOpen(false) }} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-start text-sm transition hover:bg-black/[.04]">
                            <I className="size-5 shrink-0 stroke-[1.5]" /><span className="flex-1">{label}</span>{filter === k && <Check className="size-4" />}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
                <button type="button" onClick={() => setUnreadOnly(!unreadOnly)} aria-pressed={unreadOnly} className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${unreadOnly ? 'border-ink bg-ink text-white' : 'border-black/15 hover:border-ink/50'}`}>{t('غير المقروءة', 'Unread')}</button>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-3" onScroll={(e) => { const el = e.currentTarget; if (el.scrollTop + el.clientHeight > el.scrollHeight - 300) st.loadMore() }}>
              {showSupport && (
                <button type="button" onClick={() => { setPanelOpen(false); setSel(SUPPORT_CHAT) }} aria-current={supportOpen ? 'true' : undefined}
                  className={`mb-1 flex w-full items-center gap-3.5 rounded-2xl p-3.5 text-start transition ${supportOpen ? 'bg-black/[.05]' : 'hover:bg-black/[.03]'}`}>
                  <SupportAvatar className="size-14" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-ink/55">{openTicket ? t('مفتوحة', 'Open') : t('الدعم', 'Support')}</span>
                    <b className="mt-0.5 block truncate">{supportName}</b>
                    <span className={`mt-0.5 line-clamp-1 text-sm ${openTicket?.lastFromStaff ? 'font-semibold text-brand-700' : 'text-ink/55'}`}>
                      {openTicket?.lastFromStaff ? t('وصلك رد من الدعم', 'New reply from support') : openTicket ? t('محادثتك مع فريق الدعم', 'Your chat with our team') : t('هل تحتاج إلى مساعدة؟ راسلنا من هنا', 'Need help? Message us here')}
                    </span>
                  </span>
                </button>
              )}
              {st.data === null && <div className="grid place-items-center py-10"><Spinner /></div>}
              {st.data !== null && convs.length === 0 && !showSupport && <div className="p-2"><EmptyRow text={showArchive ? t('لا توجد محادثات سابقة', 'No past conversations') : term ? t('لا توجد نتائج', 'No results') : t('لا توجد محادثات هنا', 'No conversations here')} /></div>}
              {convs.map(row)}
              {st.more && <div className="grid place-items-center py-4"><Spinner /></div>}
              {st.hasMore && !st.more && <button type="button" onClick={st.loadMore} className="mx-auto mt-2 block rounded-full border border-black/15 px-4 py-2 text-sm font-semibold hover:border-ink">{t('عرض المزيد', 'Show more')}</button>}
            </div>
          </div>
          <div className={`relative min-h-0 min-w-0 flex-1 ${sel ? 'flex' : 'hidden md:flex'}`}>
            <div className="min-h-0 min-w-0 flex-1">
              {supportOpen && canContactSupport ? <SupportChat onBack={() => setSel(null)} onChanged={tickets.reload} /> : conv ? <Thread key={conv.user.id} conv={conv} booking={stays[0]} isHost={isHost} status={chatStatus.data} panelOpen={panelOpen} quickReplies={quickReplies} showSuggestions={prefs.suggestions} onOpenPanel={() => setPanelOpen(true)} onBack={() => { setPanelOpen(false); setSel(null) }} onSent={() => { st.reload(); one.reload(); chatStatus.reload() }} renderReply={renderReply} onManageReplies={() => setPage('quick-replies')} /> : (
                <div className="grid h-full place-items-center text-center">
                  <div><div className="mx-auto mb-3 grid size-16 place-items-center rounded-2xl bg-black/5"><MessageSquare className="size-8" /></div>
                    <div className="font-semibold">{t('اختر محادثة', 'Choose a conversation')}</div><p className="text-sm text-ink/50">{t('تظهر هنا رسائلك مع الضيوف والمضيفين', 'Your messages appear here')}</p></div>
                </div>
              )}
            </div>
            {conv && panelOpen && <ConversationPanel conv={conv} booking={stays[0]} stays={stays} isHost={isHost} onWelcome={async () => { try { composeInsert(await renderReply(welcomeTemplate(quickReplies, isHost, t), conv, stays[0])) } catch { /* the message box keeps what was there */ } }} onClose={() => setPanelOpen(false)} />}
          </div>
          </>)}
        </div>
      )}
    </Loadable>
  )
}

export function Messages() {
  return (
    <div className="mx-auto max-w-[1600px] px-3 py-5 md:px-6">
      <Chat />
    </div>
  )
}
