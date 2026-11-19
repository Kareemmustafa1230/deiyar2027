import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { Archive, ArchiveRestore, ArrowRight, ArrowUp, Ban, Check, CheckCheck, Ellipsis, EyeOff, MessageSquare, MessagesSquare, Search, Settings, ShieldAlert, ShieldCheck, Sparkles, X } from 'lucide-react'
import { Img, Spinner } from '../components/ui'
import { EmptyRow, Loadable } from '../components/kit'
import ConversationPanel from '../components/ConversationPanel'
import MessagesIntro from '../components/MessagesIntro'
import MessagingSettings from '../components/MessagingSettings'
import SupportChat, { SupportAvatar } from '../components/SupportChat'
import { api } from '../lib/api'
import { useAuth, useFetch } from '../lib/store'
import { useLang } from '../lib/i18n'
import { guestsLabel } from '../lib/format'
import { defaultQuickReplies, isArchived, suggestReplies, useInboxPrefs } from '../lib/inboxPrefs'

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

function Thread({ conv, booking, isHost, status, panelOpen, quickReplies, showSuggestions, onOpenPanel, onBack, onSent }) {
  const { t, n, date, time, money, num, ar } = useLang()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [pickingReply, setPickingReply] = useState(false)
  const end = useRef(null)
  const when = (d) => `${date(d, { day: 'numeric', month: 'long' })} ${time(d)}`
  const kind = contactKind(text)
  const role = conv.user.role === 'Host' ? t('المضيف', 'Host') : t('ضيف', 'Guest')
  const place = booking?.property || conv.property
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [conv.messages.length, conv.user.id])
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
  const suggestions = showSuggestions && !text && latest && !latest.mine && !latest.masked ? suggestReplies(latest.body, { isHost, booking, t }) : []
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
  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <header className="flex items-center gap-3 border-b border-black/10 px-4 py-3 md:px-6">
        <button type="button" className="grid size-10 shrink-0 place-items-center rounded-full bg-black/5 md:hidden" onClick={onBack} aria-label={t('رجوع', 'Back')}><ArrowRight className="size-5 ltr:rotate-180" /></button>
        <Img src={conv.user.avatarUrl} className="size-11 shrink-0 rounded-full object-cover" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-bold leading-6">{conv.user.fullName}</div>
          <div className="truncate text-xs text-ink/55">{role}{place?.title ? ` · ${place.title}` : ''}</div>
        </div>
        {!panelOpen && <button type="button" onClick={onOpenPanel} className="shrink-0 rounded-full bg-black/5 px-5 py-2.5 text-sm font-semibold transition hover:bg-black/10">{booking ? t('عرض الحجز', 'View booking') : t('عرض التفاصيل', 'View details')}</button>}
      </header>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-6 md:px-8">
        {place && (
          <button type="button" onClick={onOpenPanel} className="mx-auto block w-full max-w-md rounded-[1.75rem] bg-black/[.04] p-3 text-start transition hover:bg-black/[.07]">
            <span className="block overflow-hidden rounded-2xl bg-white shadow-sm">
              <span className="block p-4">
                <span className="block text-sm text-ink/55">{booking ? t('تفاصيل الحجز', 'Booking details') : t('استفسار عن المكان', 'Inquiry about this place')}</span>
                {booking && <span className="mt-1 block font-bold">{money(isHost ? booking.subtotal - (booking.hostCommission || 0) : booking.total)} · {guestsLabel(booking.guests, ar, num)}</span>}
                <span className="mt-1 block text-sm text-ink/60">{booking ? `${date(booking.checkIn, { day: 'numeric', month: 'short' })} – ${date(booking.checkOut, { day: 'numeric', month: 'short', year: 'numeric' })}${booking.property?.city ? ` · ${n(booking.property.city)}` : ''}` : place.title}</span>
              </span>
              {place.image && <Img src={place.image} className="h-36 w-full object-cover" />}
            </span>
          </button>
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
                {suggestions.map((s) => <button key={s} type="button" onClick={() => setText(s)} className="shrink-0 rounded-full border border-black/15 px-3.5 py-1.5 text-sm transition hover:border-ink/50">{s}</button>)}
              </div>
            )}
            <div className="relative rounded-3xl border border-black/25 p-2.5 transition focus-within:border-ink">
              {pickingReply && (
                <>
                  <button type="button" className="fixed inset-0 z-20 cursor-default" onClick={() => setPickingReply(false)} aria-label={t('إغلاق الردود السريعة', 'Close quick replies')} />
                  <div className="absolute inset-x-2 bottom-full z-30 mb-2 max-h-64 overflow-y-auto rounded-2xl border border-black/10 bg-white p-1.5 shadow-float">
                    <div className="px-3 py-2 text-xs font-bold text-ink/55">{t('الردود السريعة', 'Quick replies')}</div>
                    {quickReplies.length === 0 && <p className="px-3 pb-3 text-sm text-ink/55">{t('أضف ردودك من إعدادات المراسلة.', 'Add replies from messaging settings.')}</p>}
                    {quickReplies.map((reply, i) => <button key={`${i}-${reply}`} type="button" onClick={() => { setText(reply); setPickingReply(false) }} className="block w-full rounded-xl px-3 py-2.5 text-start text-sm leading-6 hover:bg-black/[.04]">{reply}</button>)}
                  </div>
                </>
              )}
              <textarea rows={1} className="max-h-32 min-h-10 w-full resize-none bg-transparent px-2 py-1.5 text-[15px] outline-none placeholder:text-ink/45" placeholder={t('اكتب رسالة…', 'Write a message…')} aria-label={t('اكتب رسالة', 'Write a message')} value={text}
                onChange={(e) => { setText(e.target.value); setErr('') }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
              <div className="flex items-center justify-between">
                <button type="button" onClick={() => setPickingReply(!pickingReply)} aria-expanded={pickingReply} aria-label={t('الردود السريعة', 'Quick replies')} className="grid size-9 place-items-center rounded-full bg-black/5 transition hover:bg-black/10"><MessagesSquare className="size-4" /></button>
                <button type="button" className="grid size-9 place-items-center rounded-full bg-brand-700 text-white transition hover:bg-brand-800 disabled:bg-black/10 disabled:text-ink/35" disabled={!text.trim() || busy} onClick={send} aria-label={t('أرسل', 'Send')}>
                  {busy ? <Spinner className="size-4" /> : <ArrowUp className="size-4" />}
                </button>
              </div>
            </div>
          </>
        )}
        <p className="mt-1.5 flex items-center gap-1 text-[11px] text-ink/45"><ShieldCheck className="size-3.5 shrink-0" />{t('حرصًا على حمايتك: يتم الحجز والدفع داخل ديار فقط، ولا يمكن إرسال أرقام أو روابط أو صور.', 'For your safety, bookings and payments stay on Diyar; numbers, links and images are not allowed.')}</p>
      </div>
    </div>
  )
}

/** Stays between the viewer and the other person, most relevant first: this listing, then active, then newest. */
function staysWith(conv, bookings, isHost) {
  const rank = (b) => (b.property?.id === conv.property?.id ? 2 : 0) + (b.status !== 'Cancelled' ? 1 : 0)
  return (bookings || [])
    .filter((b) => (isHost ? b.guest?.id : b.property?.host?.id) === conv.user.id)
    .sort((a, b) => rank(b) - rank(a) || String(b.checkIn).localeCompare(String(a.checkIn)))
}

/** Inbox used by guests (/messages) and hosts (/host/inbox). */
export function Chat({ height = 'h-[calc(100vh-200px)]' }) {
  const { t, n, date, time } = useLang()
  const { user } = useAuth()
  const isHost = user?.role === 'Host'
  const st = useFetch('/api/messages')
  const chatStatus = useFetch('/api/messages/status')
  const bookings = useFetch(user ? (isHost ? '/api/host/bookings' : '/api/bookings') : null, [isHost])
  const canContactSupport = user?.role !== 'Admin' && !isHost
  const tickets = useFetch(canContactSupport ? '/api/tickets' : null, [canContactSupport])
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [searching, setSearching] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [showArchive, setShowArchive] = useState(false)
  const [menuFor, setMenuFor] = useState(null)
  const [prefs, updatePrefs] = useInboxPrefs(user?.id)
  const quickReplies = prefs.quickReplies ?? defaultQuickReplies(isHost, t)
  const sel = params.get('with')
  const setSel = (id) => { const p = new URLSearchParams(params); if (id) p.set('with', id); else p.delete('with'); setParams(p) }
  const convs = useMemo(() => (st.data || []).filter((c) => isArchived(c, prefs.archived) === showArchive && (!q || c.user.fullName.includes(q) || c.property?.title?.includes(q))), [st.data, q, prefs.archived, showArchive])
  const setArchived = (c, archive) => {
    const archived = { ...prefs.archived }
    if (archive) archived[c.user.id] = c.at; else delete archived[c.user.id]
    updatePrefs({ archived })
    setMenuFor(null)
    if (sel === c.user.id) { setPanelOpen(false); setSel(null) }
  }
  const priority = convs.filter((c) => c.unread > 0)
  const recent = convs.filter((c) => !c.unread)
  const supportOpen = sel === SUPPORT_CHAT
  const conv = supportOpen ? null : st.data?.find((c) => c.user.id === sel)
  const openTicket = tickets.data?.find((x) => x.status !== 'Closed')
  const supportName = t('دعم ديار', 'Diyar support')
  const stays = conv ? staysWith(conv, bookings.data, isHost) : []

  useEffect(() => {
    const h = () => st.reload()
    window.addEventListener('chat-message', h)
    return () => window.removeEventListener('chat-message', h)
  }, [st.reload]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const h = (e) => { if (e.detail?.type === 'support') tickets.reload() }
    window.addEventListener('app-notification', h)
    return () => window.removeEventListener('app-notification', h)
  }, [tickets.reload]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (conv?.unread) api.post(`/api/messages/${conv.user.id}/read`).then(() => st.setData((list) => list.map((c) => (c.user.id === conv.user.id ? { ...c, unread: 0 } : c)))).catch(() => {})
  }, [conv?.user.id, conv?.unread]) // eslint-disable-line react-hooks/exhaustive-deps

  const today = dayKey(new Date())
  const row = (c) => {
    const stay = staysWith(c, bookings.data, isHost)[0]
    const image = stay?.property?.image || c.property?.image
    const context = stay
      ? `${date(stay.checkIn, { day: 'numeric', month: 'short' })} – ${date(stay.checkOut, { day: 'numeric', month: 'short' })}${stay.property?.city ? ` · ${n(stay.property.city)}` : ''}`
      : c.property?.title
    return (
      <div key={c.user.id} className="group relative">
      <button type="button" onClick={() => setSel(c.user.id)} aria-current={sel === c.user.id ? 'true' : undefined}
        className={`relative flex w-full items-start gap-3 rounded-2xl p-3.5 text-start transition max-md:pe-12 ${sel === c.user.id ? 'bg-black/[.05]' : 'hover:bg-black/[.03]'}`}>
        {c.unread > 0 && <span className="absolute start-1 top-1/2 size-2 -translate-y-1/2 rounded-full bg-coral" aria-label={t('بحاجة إلى رد', 'Needs a reply')} />}
        <Img src={image || c.user.avatarUrl} className={`size-14 shrink-0 object-cover ${image ? 'rounded-xl' : 'rounded-full'}`} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2 text-xs text-ink/55">
            <span className="truncate">{context || (c.user.role === 'Host' ? t('المضيف', 'Host') : t('ضيف', 'Guest'))}</span>
            <span className={`shrink-0 transition md:group-hover:invisible md:group-focus-within:invisible ${c.unread ? 'font-semibold text-ink' : ''}`}>{dayKey(c.at) === today ? time(c.at) : date(c.at, { day: 'numeric', month: 'numeric' })}</span>
          </span>
          <b className="mt-0.5 block truncate">{c.user.fullName}</b>
          <span className="mt-0.5 flex items-center justify-between gap-2">
            <span className={`line-clamp-1 text-sm ${c.unread ? 'font-medium text-ink' : 'text-ink/55'}`}>{c.lastMine && `${t('أنت', 'You')}: `}{c.lastMasked ? t('رسالة مخفية', 'Hidden message') : c.last}</span>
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

  return (
    <Loadable state={st}>
      {() => (
        <div className={`card relative flex overflow-hidden bg-white ${height} min-h-[520px]`}>
          <MessagesIntro ready={!!st.data} />
          <MessagingSettings open={settingsOpen} onClose={() => setSettingsOpen(false)} replies={quickReplies} onRepliesChange={(list) => updatePrefs({ quickReplies: list })}
            suggestions={prefs.suggestions} onSuggestionsChange={(value) => updatePrefs({ suggestions: value })} onOpenArchive={() => setShowArchive(true)} validate={contactKind} />
          <div className={`min-h-0 w-full shrink-0 flex-col border-e border-black/10 md:flex md:w-[340px] ${sel ? 'hidden' : 'flex'}`}>
            <header className="flex h-[69px] shrink-0 items-center gap-2 px-5">
              {searching
                ? <input autoFocus className="input !py-2 text-sm" placeholder={t('ابحث في المحادثات', 'Search conversations')} aria-label={t('ابحث في المحادثات', 'Search conversations')} value={q} onChange={(e) => setQ(e.target.value)} />
                : <>
                  {showArchive && <button type="button" onClick={() => setShowArchive(false)} className="grid size-10 shrink-0 place-items-center rounded-full bg-black/5 transition hover:bg-black/10" aria-label={t('رجوع للمحادثات', 'Back to conversations')}><ArrowRight className="size-5 ltr:rotate-180" /></button>}
                  <h2 className="min-w-0 flex-1 truncate text-2xl font-bold">{showArchive ? t('المحادثات السابقة', 'Past conversations') : t('المحادثات', 'Conversations')}</h2>
                </>}
              <button type="button" onClick={() => { setSearching(!searching); setQ('') }} className="grid size-10 shrink-0 place-items-center rounded-full bg-black/5 transition hover:bg-black/10" aria-label={searching ? t('إغلاق البحث', 'Close search') : t('بحث', 'Search')}>
                {searching ? <X className="size-5" /> : <Search className="size-5" />}
              </button>
              {!searching && !showArchive && <button type="button" onClick={() => setSettingsOpen(true)} className="grid size-10 shrink-0 place-items-center rounded-full bg-black/5 transition hover:bg-black/10" aria-label={t('إعدادات المراسلة', 'Messaging settings')}><Settings className="size-5" /></button>}
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-3">
              {canContactSupport && !showArchive && (!q || supportName.includes(q)) && (
                <button type="button" onClick={() => { setPanelOpen(false); setSel(SUPPORT_CHAT) }} aria-current={supportOpen ? 'true' : undefined}
                  className={`mb-1 flex w-full items-center gap-3 rounded-2xl p-3.5 text-start transition ${supportOpen ? 'bg-black/[.05]' : 'hover:bg-black/[.03]'}`}>
                  <SupportAvatar className="size-14" />
                  <span className="min-w-0 flex-1">
                    <b className="block truncate">{supportName}</b>
                    <span className={`mt-0.5 line-clamp-1 text-sm ${openTicket?.lastFromStaff ? 'font-semibold text-brand-700' : 'text-ink/55'}`}>
                      {openTicket?.lastFromStaff ? t('وصلك رد من الدعم', 'New reply from support') : openTicket ? t('محادثتك مع فريق الدعم', 'Your chat with our team') : t('هل تحتاج إلى مساعدة؟ راسلنا من هنا', 'Need help? Message us here')}
                    </span>
                  </span>
                </button>
              )}
              {convs.length === 0 && <div className="p-2"><EmptyRow text={showArchive ? t('لا توجد محادثات سابقة', 'No past conversations') : t('لا توجد محادثات حتى الآن', 'No conversations')} /></div>}
              {priority.length > 0 && <h3 className="px-3.5 pb-1 pt-2 text-xs font-bold text-ink/55">{t('مهمة', 'Priority')}</h3>}
              {priority.map(row)}
              {priority.length > 0 && recent.length > 0 && <h3 className="mx-3.5 mt-2 border-t border-black/10 pb-1 pt-3 text-xs font-bold text-ink/55">{t('الأحدث', 'Recent')}</h3>}
              {recent.map(row)}
            </div>
          </div>
          <div className={`relative min-h-0 min-w-0 flex-1 ${sel ? 'flex' : 'hidden md:flex'}`}>
            <div className="min-h-0 min-w-0 flex-1">
              {supportOpen && canContactSupport ? <SupportChat onBack={() => setSel(null)} onChanged={tickets.reload} /> : conv ? <Thread key={conv.user.id} conv={conv} booking={stays[0]} isHost={isHost} status={chatStatus.data} panelOpen={panelOpen} quickReplies={quickReplies} showSuggestions={prefs.suggestions} onOpenPanel={() => setPanelOpen(true)} onBack={() => { setPanelOpen(false); setSel(null) }} onSent={() => { st.reload(); chatStatus.reload() }} /> : (
                <div className="grid h-full place-items-center text-center">
                  <div><div className="mx-auto mb-3 grid size-16 place-items-center rounded-2xl bg-black/5"><MessageSquare className="size-8" /></div>
                    <div className="font-semibold">{t('اختر محادثة', 'Choose a conversation')}</div><p className="text-sm text-ink/50">{t('تظهر هنا رسائلك مع الضيوف والمضيفين', 'Your messages appear here')}</p></div>
                </div>
              )}
            </div>
            {conv && panelOpen && <ConversationPanel conv={conv} booking={stays[0]} stays={stays} isHost={isHost} onClose={() => setPanelOpen(false)} />}
          </div>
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
