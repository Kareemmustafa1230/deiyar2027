import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUp, Headset, Paperclip, ShieldAlert } from 'lucide-react'
import { Spinner } from './ui'
import { FileGrid, FileUpload, errorText, ticketCategory } from './kit'
import { api } from '../lib/api'
import { useFetch } from '../lib/store'
import { useLang } from '../lib/i18n'

const SUBJECT_LENGTH = 60
const MESSAGE_LENGTH = 2000
const MAX_CONVERSATIONS = 20

export function SupportAvatar({ className = 'size-11' }) {
  return <span className={`grid shrink-0 place-items-center rounded-full bg-brand-700 text-white ${className}`}><Headset className="size-1/2" /></span>
}

/** One continuous chat with the support team. Staff answer it from the admin panel, where each topic is tracked separately. */
export default function SupportChat({ onBack, onChanged, bookingId = null, draft = '' }) {
  const { t, date, time } = useLang()
  const tickets = useFetch('/api/tickets')
  const active = tickets.data?.find((x) => x.status !== 'Closed')
  const [messages, setMessages] = useState(null)
  const [text, setText] = useState('')
  const [category, setCategory] = useState('Other')
  const [files, setFiles] = useState([])
  const [attaching, setAttaching] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const end = useRef(null)

  useEffect(() => { if (draft) setText(draft) }, [draft])
  useEffect(() => {
    if (!tickets.data) return undefined
    let live = true
    Promise.all(tickets.data.slice(0, MAX_CONVERSATIONS).map((x) => api.get(`/api/tickets/${x.id}`)))
      .then((list) => { if (live) setMessages(list.flatMap((x) => x.messages).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))) })
      .catch((e) => { if (live) { setMessages((current) => current || []); setErr(errorText(e, t)) } })
    return () => { live = false }
  }, [tickets.data]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [messages?.length])
  useEffect(() => {
    const refresh = (e) => { if (e.detail?.type === 'support') tickets.reload() }
    window.addEventListener('app-notification', refresh)
    return () => window.removeEventListener('app-notification', refresh)
  }, [tickets.reload]) // eslint-disable-line react-hooks/exhaustive-deps

  const send = async () => {
    const body = text.trim()
    if (!body || busy) return
    setBusy(true); setErr('')
    const fileIds = files.map((f) => f.id)
    try {
      if (active) await api.post(`/api/tickets/${active.id}/messages`, { body, fileIds })
      else await api.post('/api/tickets', { subject: body.slice(0, SUBJECT_LENGTH), message: body, category, bookingId, fileIds })
      setText(''); setFiles([]); setAttaching(false)
      await tickets.reload()
      onChanged?.()
    } catch (e) { setErr(errorText(e, t)) } finally { setBusy(false) }
  }

  const dayOf = (value) => new Date(value).toDateString()

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <header className="flex items-center gap-3 border-b border-black/10 px-4 py-3 md:px-6">
        {onBack && <button type="button" className="grid size-10 shrink-0 place-items-center rounded-full bg-black/5 md:hidden" onClick={onBack} aria-label={t('رجوع', 'Back')}><ArrowRight className="size-5 ltr:rotate-180" /></button>}
        <SupportAvatar />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold leading-6">{t('دعم ديار', 'Diyar support')}</h1>
          <div className="truncate text-xs text-ink/55">{t('فريق الدعم يرد عليك هنا', 'Our team replies to you here')}</div>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-6 md:px-8" aria-live="polite">
        {!messages && <div className="grid h-full place-items-center"><Spinner className="size-6" /></div>}
        {messages?.length === 0 && (
          <div className="flex items-end gap-2">
            <SupportAvatar className="size-9" />
            <div className="max-w-[85%]">
              <div className="rounded-2xl bg-black/[.05] px-4 py-2.5 text-[15px] leading-7">{t('أهلًا بك! اختر الموضوع واكتب سؤالك، وسنرد عليك في هذه المحادثة.', 'Welcome! Pick a topic and write your question. We will reply in this chat.')}</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {Object.entries(ticketCategory).map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={category === key} onClick={() => setCategory(key)}
                    className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold transition ${category === key ? 'border-ink bg-ink text-white' : 'border-black/15 hover:border-ink/50'}`}>{t(...label)}</button>
                ))}
              </div>
            </div>
          </div>
        )}
        {messages?.map((m, i) => {
          const mine = !m.isStaff
          const previous = messages[i - 1]
          const newDay = !previous || dayOf(previous.createdAt) !== dayOf(m.createdAt)
          const first = newDay || previous.isStaff !== m.isStaff
          return (
            <div key={m.id} className={first ? 'pt-2' : ''}>
              {newDay && <div className="mb-3 text-center text-xs font-medium text-ink/45">{date(m.createdAt, { weekday: 'long', day: 'numeric', month: 'long' })}</div>}
              {first && !mine && <div className="mb-1 ms-11 text-xs text-ink/55">{t('فريق دعم ديار', 'Diyar support team')}</div>}
              <div className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}>
                {!mine && (first ? <SupportAvatar className="size-9" /> : <span className="w-9 shrink-0" />)}
                <div className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-[15px] leading-7 ${mine ? 'bg-brand-700 text-white' : 'bg-black/[.05] text-ink'}`}>
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  {m.files?.length > 0 && <div className="mt-2"><FileGrid files={m.files} small /></div>}
                  <div className={`text-end text-[10px] ${mine ? 'text-white/70' : 'text-ink/45'}`}>{time(m.createdAt)}</div>
                </div>
              </div>
            </div>
          )
        })}
        <div ref={end} />
      </div>

      <div className="px-4 pb-4 pt-2 md:px-6">
        {err && <div role="alert" className="mb-2 flex items-start gap-1.5 rounded-xl bg-coral/10 px-3 py-2 text-xs leading-5 text-coral"><ShieldAlert className="mt-0.5 size-3.5 shrink-0" /><span>{err}</span></div>}
        {attaching && <div className="mb-2"><FileUpload purpose="support" value={files} onChange={setFiles} small /></div>}
        <div className="flex items-end gap-2 rounded-3xl border border-black/25 p-2 transition focus-within:border-ink">
          <button type="button" onClick={() => setAttaching(!attaching)} aria-pressed={attaching} aria-label={t('إرفاق ملف', 'Attach a file')} className="grid size-9 shrink-0 place-items-center rounded-full bg-black/5 transition hover:bg-black/10"><Paperclip className="size-4" /></button>
          <textarea rows={1} maxLength={MESSAGE_LENGTH} className="max-h-32 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] outline-none placeholder:text-ink/45"
            placeholder={t('اكتب رسالتك…', 'Write a message…')} aria-label={t('رسالة إلى الدعم', 'Message to support')} value={text}
            onChange={(e) => { setText(e.target.value); setErr('') }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
          <button type="button" className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-700 text-white transition hover:bg-brand-800 disabled:bg-black/10 disabled:text-ink/35" disabled={!text.trim() || busy} onClick={send} aria-label={t('أرسل', 'Send')}>
            {busy ? <Spinner className="size-4" /> : <ArrowUp className="size-4" />}
          </button>
        </div>
      </div>
    </div>
  )
}
