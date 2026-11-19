import { useState } from 'react'
import { ArrowRight, Archive, MessagesSquare, Pencil, Plus, Send, Sparkles, Trash2 } from 'lucide-react'
import { Modal, Spinner } from './ui'
import { errorText } from './kit'
import { api } from '../lib/api'
import { MAX_QUICK_REPLIES, MAX_QUICK_REPLY_LENGTH } from '../lib/inboxPrefs'
import { useToast } from '../lib/store'
import { useLang } from '../lib/i18n'

const FEEDBACK_SUBJECT_AR = 'ملاحظات على صفحة الرسائل'

function BackButton({ onClick }) {
  const { t } = useLang()
  return <button type="button" onClick={onClick} className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-ink/60 hover:text-ink"><ArrowRight className="size-4 ltr:rotate-180" />{t('رجوع', 'Back')}</button>
}

function QuickReplies({ replies, onChange, validate, onBack }) {
  const { t, num } = useLang()
  const [draft, setDraft] = useState(null)
  const blocked = draft && validate(draft.text)
  const save = () => {
    const text = draft.text.trim()
    onChange(draft.index == null ? [...replies, text] : replies.map((r, i) => (i === draft.index ? text : r)))
    setDraft(null)
  }
  if (draft) {
    return (
      <div>
        <BackButton onClick={() => setDraft(null)} />
        <label htmlFor="quick-reply" className="label">{t('نص الرد', 'Reply text')}</label>
        <textarea id="quick-reply" autoFocus rows={4} maxLength={MAX_QUICK_REPLY_LENGTH} className="input min-h-28" value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
        <div className="mt-1 text-end text-xs text-ink/45">{num(draft.text.length)} / {num(MAX_QUICK_REPLY_LENGTH)}</div>
        {blocked && <p className="mt-2 rounded-xl bg-coral/10 px-3 py-2 text-xs text-coral">{t('لا يمكن أن يحتوي الرد على أرقام جوال أو روابط أو حسابات خارجية.', 'Replies cannot include phone numbers, links or outside accounts.')}</p>}
        <button type="button" className="btn-primary mt-4 w-full" disabled={!draft.text.trim() || !!blocked} onClick={save}>{t('احفظ الرد', 'Save reply')}</button>
      </div>
    )
  }
  return (
    <div>
      <BackButton onClick={onBack} />
      <p className="text-sm leading-6 text-ink/60">{t('جهّز ردودك المتكررة واستخدمها من مربع الكتابة بضغطة واحدة.', 'Save the replies you use often and insert them from the message box.')}</p>
      <div className="mt-4 divide-y divide-black/10 border-y border-black/10">
        {replies.length === 0 && <p className="py-6 text-center text-sm text-ink/50">{t('لا توجد لديك ردود سريعة حتى الآن', 'No quick replies yet')}</p>}
        {replies.map((reply, index) => (
          <div key={`${index}-${reply}`} className="flex items-start gap-2 py-3">
            <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm leading-6">{reply}</p>
            <button type="button" onClick={() => setDraft({ index, text: reply })} className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-black/5" aria-label={t('تعديل الرد', 'Edit reply')}><Pencil className="size-4" /></button>
            <button type="button" onClick={() => onChange(replies.filter((_, i) => i !== index))} className="grid size-9 shrink-0 place-items-center rounded-full text-coral hover:bg-coral/10" aria-label={t('حذف الرد', 'Delete reply')}><Trash2 className="size-4" /></button>
          </div>
        ))}
      </div>
      <button type="button" className="btn-soft mt-4 w-full" disabled={replies.length >= MAX_QUICK_REPLIES} onClick={() => setDraft({ index: null, text: '' })}><Plus className="size-4" />{t('رد جديد', 'New reply')}</button>
    </div>
  )
}

function SuggestedReplies({ enabled, onChange, onBack }) {
  const { t } = useLang()
  return (
    <div>
      <BackButton onClick={onBack} />
      <div className="flex items-center justify-between gap-4 rounded-2xl bg-black/[.04] p-4">
        <div>
          <div className="font-semibold">{t('إظهار الردود المقترحة', 'Show suggested replies')}</div>
          <p className="mt-1 text-sm leading-6 text-ink/60">{t('نقترح ردودًا قصيرة بناءً على آخر رسالة، ولن يُرسل أي رد إلا بعد مراجعته والضغط على إرسال.', 'We suggest short replies based on the latest message. Nothing is sent until you review it and press send.')}</p>
        </div>
        <button type="button" role="switch" aria-checked={enabled} aria-label={t('إظهار الردود المقترحة', 'Show suggested replies')} onClick={() => onChange(!enabled)}
          className={`relative h-7 w-12 shrink-0 rounded-full transition ${enabled ? 'bg-brand-700' : 'bg-black/20'}`}>
          <span className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-all ${enabled ? 'start-[22px]' : 'start-0.5'}`} />
        </button>
      </div>
    </div>
  )
}

function Feedback({ onBack, onDone }) {
  const { t } = useLang()
  const toast = useToast()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    try {
      await api.post('/api/tickets', { subject: FEEDBACK_SUBJECT_AR, message: text.trim(), category: 'Technical', bookingId: null, fileIds: [] })
      toast(t('وصلتنا ملاحظاتك، شكرًا لك', 'Thanks, we received your feedback'))
      onDone()
    } catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(false) }
  }
  return (
    <div>
      <BackButton onClick={onBack} />
      <label htmlFor="inbox-feedback" className="label">{t('ما رأيك في صفحة الرسائل؟', 'What do you think of messaging?')}</label>
      <textarea id="inbox-feedback" autoFocus rows={5} maxLength={2000} className="input min-h-32" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('اكتب اقتراحك أو المشكلة التي واجهتك…', 'Share a suggestion or a problem you ran into…')} />
      <button type="button" className="btn-primary mt-4 w-full" disabled={!text.trim() || busy} onClick={send}>{busy && <Spinner className="size-4" />}{t('إرسال الملاحظات', 'Send feedback')}</button>
    </div>
  )
}

/** Messaging settings: quick replies, suggested replies, past conversations and product feedback. */
export default function MessagingSettings({ open, onClose, replies, onRepliesChange, suggestions, onSuggestionsChange, onOpenArchive, validate }) {
  const { t } = useLang()
  const [view, setView] = useState('menu')
  const close = () => { setView('menu'); onClose() }
  const titles = {
    menu: t('إعدادات المراسلة', 'Messaging settings'), quick: t('إدارة الردود السريعة', 'Manage quick replies'),
    suggested: t('الردود المقترحة', 'Suggested replies'), feedback: t('تقديم ملاحظات', 'Share feedback'),
  }
  const items = [
    [MessagesSquare, titles.quick, () => setView('quick')],
    [Sparkles, titles.suggested, () => setView('suggested')],
    [Archive, t('المحادثات السابقة', 'Past conversations'), () => { close(); onOpenArchive() }],
    [Send, titles.feedback, () => setView('feedback')],
  ]
  return (
    <Modal open={open} onClose={close} title={titles[view]}>
      {view === 'menu' && (
        <div className="-mx-6 -mb-2">
          {items.map(([Icon, label, action]) => (
            <button key={label} type="button" onClick={action} className="flex w-full items-center gap-4 px-6 py-5 text-start text-lg transition hover:bg-black/[.04]">
              <Icon className="size-6 shrink-0 stroke-[1.5]" />{label}
            </button>
          ))}
        </div>
      )}
      {view === 'quick' && <QuickReplies replies={replies} onChange={onRepliesChange} validate={validate} onBack={() => setView('menu')} />}
      {view === 'suggested' && <SuggestedReplies enabled={suggestions} onChange={onSuggestionsChange} onBack={() => setView('menu')} />}
      {view === 'feedback' && <Feedback onBack={() => setView('menu')} onDone={close} />}
    </Modal>
  )
}
