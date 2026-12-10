import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Archive, Check, ChevronLeft, ChevronRight, MessagesSquare, Send, Sparkles, X } from 'lucide-react'
import { Spinner } from './ui'
import { errorText } from './kit'
import { api } from '../lib/api'
import { useToast } from '../lib/store'
import { useLang } from '../lib/i18n'

const FEEDBACK_SUBJECT_AR = 'ملاحظات على صفحة الرسائل'

function Sheet({ open, onClose, label, className = 'sm:max-w-2xl', children }) {
  useEffect(() => {
    if (!open) return undefined
    const esc = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', esc)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = '' }
  }, [open, onClose])
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[1500] flex items-end justify-center bg-black/45 sm:items-center sm:p-6"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
          <motion.div role="dialog" aria-modal="true" aria-label={label}
            initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className={`relative max-h-[90vh] w-full overflow-y-auto rounded-t-[2rem] bg-white shadow-float sm:rounded-[2rem] ${className}`}>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function CloseButton({ onClick, className = '' }) {
  const { t } = useLang()
  return <button type="button" onClick={onClick} className={`grid size-9 place-items-center rounded-full transition hover:bg-black/5 ${className}`} aria-label={t('إغلاق', 'Close')}><X className="size-5" /></button>
}

/** On/off for reply suggestions under the message box. */
function SuggestedRepliesDialog({ open, enabled, onChange, onClose }) {
  const { t } = useLang()
  return (
    <Sheet open={open} onClose={onClose} label={t('الردود المقترحة', 'Suggested replies')} className="sm:max-w-xl">
      <header className="relative flex h-16 items-center justify-center px-14">
        <h2 className="font-semibold">{t('الردود المقترحة', 'Suggested replies')}</h2>
        <CloseButton onClick={onClose} className="absolute start-4 top-1/2 -translate-y-1/2" />
      </header>
      <div className="px-6 pb-7">
        <div className="flex items-start gap-6">
          <div className="min-w-0 flex-1">
            <div className="text-lg font-semibold">{t('الردود المقترحة', 'Suggested replies')}</div>
            <p className="mt-1 leading-7 text-ink/60">{t('نقترح عليك ردودًا من ردودك السريعة ومعلومات وحدتك حسب آخر رسالة، ولا يُرسل أي رد إلا بعد مراجعته والضغط على إرسال.', 'We suggest replies from your quick replies and listing details based on the latest message. Nothing is sent until you press send.')}</p>
          </div>
          <button type="button" role="switch" aria-checked={enabled} aria-label={t('الردود المقترحة', 'Suggested replies')} onClick={() => onChange(!enabled)}
            className={`relative mt-1 h-8 w-12 shrink-0 rounded-full transition ${enabled ? 'bg-ink' : 'bg-black/20'}`}>
            <span className={`absolute top-1 grid size-6 place-items-center rounded-full bg-white shadow transition-all ${enabled ? 'start-5' : 'start-1'}`}>{enabled && <Check className="size-3.5 text-ink" strokeWidth={3} />}</span>
          </button>
        </div>
        <Link to="/faq" onClick={onClose} className="mt-4 inline-block font-semibold underline">{t('تعرّف على الردود المقترحة', 'Learn about suggested replies')}</Link>
      </div>
    </Sheet>
  )
}

/** Free-text feedback about messaging, sent to the support team as a ticket. */
function FeedbackDialog({ open, onClose }) {
  const { t } = useLang()
  const toast = useToast()
  const [text, setText] = useState('')
  const [bug, setBug] = useState(false)
  const [busy, setBusy] = useState(false)
  const close = () => { setText(''); setBug(false); onClose() }
  const send = async () => {
    setBusy(true)
    try {
      await api.post('/api/tickets', { subject: bug ? `${FEEDBACK_SUBJECT_AR} (خلل)` : FEEDBACK_SUBJECT_AR, message: text.trim(), category: bug ? 'Technical' : 'Other', bookingId: null, fileIds: [] })
      toast(t('وصلتنا ملاحظاتك، شكرًا لك', 'Thanks, we received your feedback'))
      close()
    } catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(false) }
  }
  return (
    <Sheet open={open} onClose={close} label={t('تقديم ملاحظات', 'Share feedback')} className="sm:max-w-3xl">
      <div className="px-6 pb-7 pt-5">
        <CloseButton onClick={close} />
        <h2 className="mt-6 text-3xl font-bold">{t('أخبرنا برأيك', 'Tell us what you think')}</h2>
        <p className="mt-2 text-lg text-ink/65">{t('أخبرنا عن تجربتك مع الرسائل. ما الذي أعجبك؟ وما الذي تراه بحاجة إلى تحسين؟', 'Tell us about your messaging experience. What did you like, and what could be better?')}</p>
        <textarea autoFocus rows={5} maxLength={2000} className="mt-6 w-full resize-y rounded-xl border border-black/40 p-4 text-base outline-none focus:border-ink" aria-label={t('ملاحظاتك', 'Your feedback')} value={text} onChange={(e) => setText(e.target.value)} />
        <label className="mt-3 flex w-fit cursor-pointer items-center gap-2.5">
          <input type="checkbox" className="size-5 accent-ink" checked={bug} onChange={(e) => setBug(e.target.checked)} />
          <span>{t('للإبلاغ عن خلل', 'This is a bug report')}</span>
        </label>
        <button type="button" disabled={!text.trim() || busy} onClick={send} className="mt-8 flex items-center gap-2 rounded-xl bg-ink px-6 py-3.5 font-semibold text-white transition hover:bg-black disabled:bg-black/10 disabled:text-ink/35">
          {busy ? <Spinner className="size-4" /> : null}{t('تقديم', 'Submit')}{!busy && <ChevronLeft className="size-4 ltr:rotate-180" />}
        </button>
      </div>
    </Sheet>
  )
}

/** Messaging settings: quick replies page, suggested replies, past conversations and product feedback. */
export default function MessagingSettings({ open, onClose, suggestions, onSuggestionsChange, onOpenQuickReplies, onOpenArchive }) {
  const { t, ar } = useLang()
  const [dialog, setDialog] = useState(null)
  const go = (next) => { onClose(); next() }
  const items = [
    [MessagesSquare, t('إدارة الردود السريعة', 'Manage quick replies'), () => go(onOpenQuickReplies)],
    [Sparkles, t('الردود المقترحة', 'Suggested replies'), () => go(() => setDialog('suggested'))],
    [Archive, t('المحادثات السابقة', 'Past conversations'), () => go(onOpenArchive)],
    [Send, t('تقديم ملاحظات', 'Share feedback'), () => go(() => setDialog('feedback'))],
  ]
  const Arrow = ar ? ChevronLeft : ChevronRight
  return (
    <>
      <Sheet open={open} onClose={onClose} label={t('إعدادات المراسلة', 'Messaging settings')}>
        <header className="relative flex h-[4.5rem] items-center justify-center px-16">
          <h2 className="text-lg font-semibold">{t('إعدادات المراسلة', 'Messaging settings')}</h2>
          <CloseButton onClick={onClose} className="absolute end-5 top-1/2 -translate-y-1/2" />
        </header>
        <div className="pb-6">
          {items.map(([Icon, label, action]) => (
            <button key={label} type="button" onClick={action} className="group flex w-full items-center gap-5 px-8 py-6 text-start text-lg transition hover:bg-black/[.04] focus-visible:bg-black/[.04] focus-visible:outline-none">
              <Icon className="size-7 shrink-0 stroke-[1.4]" /><span className="flex-1">{label}</span><Arrow className="size-5 text-ink/0 transition group-hover:text-ink/40" />
            </button>
          ))}
        </div>
      </Sheet>
      <SuggestedRepliesDialog open={dialog === 'suggested'} enabled={suggestions} onChange={onSuggestionsChange} onClose={() => setDialog(null)} />
      <FeedbackDialog open={dialog === 'feedback'} onClose={() => setDialog(null)} />
    </>
  )
}
